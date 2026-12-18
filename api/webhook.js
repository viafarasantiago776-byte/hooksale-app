// Cerebro de HookSale - webhook.js
import { createClient } from '@supabase/supabase-js';

const supabase = createClient(
  process.env.SUPABASE_URL,
  process.env.SUPABASE_KEY
);

const GEMINI_API_KEY = process.env.GEMINI_API_KEY;
const WHATSAPP_TOKEN = process.env.WHATSAPP_TOKEN;
const PHONE_ID = process.env.PHONE_ID;
const VERIFY_TOKEN = process.env.VERIFY_TOKEN || 'hooksale123';

export default async function handler(req, res) {
  // 1. Verificación de WhatsApp / Meta
  if (req.method === 'GET') {
    const mode = req.query['hub.mode'];
    const token = req.query['hub.verify_token'];
    const challenge = req.query['hub.challenge'];
    if (mode === 'subscribe' && token === VERIFY_TOKEN) {
      return res.status(200).send(challenge);
    } else {
      return res.status(403).send('No autorizado');
    }
  }

  // 2. Solo aceptamos POST
  if (req.method !== 'POST') {
    return res.status(405).send('Metodo no permitido');
  }

  try {
    const body = req.body;
    const entry = body.entry?.[0];
    const change = entry?.changes?.[0];
    const value = change?.value;
    const message = value?.messages?.[0];

    if (!message) {
      return res.status(200).send('OK - sin mensaje');
    }

    const from = message.from;
    const text = message.text?.body || '';
    const phoneNumber = from;

    console.log('Mensaje de:', phoneNumber, 'Texto:', text);

    // 3. Guardar mensaje en Supabase
    await supabase.from('leads').upsert({
      phone: phoneNumber,
      last_message: text,
      updated_at: new Date().toISOString()
    }, { onConflict: 'phone' });

    // 4. Preguntarle a Gemini
    const prompt = `Eres HookSale, un vendedor experto de WhatsApp en Colombia. Hablas como un amigo, corto, con emojis, vendes con gancho. El cliente dice: "${text}". Responde en maximo 2 frases, con un gancho para que compre, y pregunta algo para seguir la conversacion. No seas robot, se natural.`;

    const geminiRes = await fetch(
      `https://generativelanguage.googleapis.com/v1beta/models/gemini-1.5-flash:generateContent?key=${GEMINI_API_KEY}`,
      {
        method: 'POST',
        headers: { 'Content-Type': 'application/json' },
        body: JSON.stringify({
          contents: [{ parts: [{ text: prompt }] }]
        })
      }
    );

    const geminiData = await geminiRes.json();
    let reply = geminiData.candidates?.[0]?.content?.parts?.[0]?.text || 'Hola! Cuéntame, ¿qué andas buscando hoy? 😎';

    // 5. Responder por WhatsApp
    await fetch(`https://graph.facebook.com/v18.0/${PHONE_ID}/messages`, {
      method: 'POST',
      headers: {
        'Authorization': `Bearer ${WHATSAPP_TOKEN}`,
        'Content-Type': 'application/json'
      },
      body: JSON.stringify({
        messaging_product: 'whatsapp',
        to: phoneNumber,
        type: 'text',
        text: { body: reply }
      })
    });

    // 6. Guardar respuesta también
    await supabase.from('leads').update({
      last_reply: reply,
      updated_at: new Date().toISOString()
    }).eq('phone', phoneNumber);

    return res.status(200).send('OK');
  } catch (error) {
    console.error('Error:', error);
    return res.status(200).send('OK - error controlado');
  }
    }
