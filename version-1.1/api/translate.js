const KEY_NAME = 'GeminiAPIKEY';

module.exports = async function handler(req, res) {
  res.setHeader('Cache-Control', 'no-store');
  if (req.method !== 'POST') return res.status(405).json({ error: 'Method not allowed' });
  const supabaseUrl = process.env.SUPABASE_URL, anonKey = process.env.SUPABASE_ANON_KEY;
  const token = (req.headers.authorization || '').replace(/^Bearer\\s+/i, '');
  if (!supabaseUrl || !anonKey || !token) return res.status(401).json({ error: 'נדרשת התחברות לחשבון.' });
  const auth = await fetch(supabaseUrl + '/auth/v1/user', { headers: { apikey: anonKey, Authorization: 'Bearer ' + token } });
  if (!auth.ok) return res.status(401).json({ error: 'פג תוקף ההתחברות. יש להתחבר מחדש.' });
  const key = process.env[KEY_NAME];
  if (!key) return res.status(503).json({ error: 'מפתח Gemini לא מוגדר בשרת.' });
  const word = String(req.body?.word || '').trim();
  if (!/^[a-z][a-z'-]{0,59}$/i.test(word)) return res.status(400).json({ error: 'המילה אינה תקינה.' });

  try {
    const upstream = await fetch('https://generativelanguage.googleapis.com/v1beta/models/gemini-3.5-flash-lite:generateContent', {
      method: 'POST',
      headers: { 'Content-Type': 'application/json', 'x-goog-api-key': key },
      body: JSON.stringify({
        systemInstruction: { parts: [{ text: 'You are a careful English-Hebrew lexicographer. Return only valid JSON with keys translation, partOfSpeech, exampleEn, exampleHe. Give the most useful Hebrew meaning for an Israeli learner preparing for Amirnet. If the English word has several common senses, give up to 3 concise Hebrew senses separated by ;. Do not invent a rare sense. Give one natural academic or everyday English example and an accurate Hebrew translation. No markdown.' }] },
        contents: [{ role: 'user', parts: [{ text: 'Create a reliable Hebrew vocabulary entry for: ' + word }] }],
        generationConfig: { temperature: 0.15, maxOutputTokens: 220, responseMimeType: 'application/json' }
      })
    });
    const payload = await upstream.json();
    if (!upstream.ok) {
      console.error('Gemini translation error', upstream.status, payload?.error?.status);
      return res.status(502).json({ error: 'שירות התרגום אינו זמין כרגע (' + upstream.status + ').' });
    }
    const raw = payload.candidates?.[0]?.content?.parts?.map(p => p.text || '').join('').trim();
    if (!raw) return res.status(502).json({ error: 'לא התקבל תרגום.' });
    let entry;
    try { entry = JSON.parse(raw); } catch {
      const match = raw.match(/\{[\s\S]*\}/);
      if (!match) throw new Error('Invalid translation response');
      entry = JSON.parse(match[0]);
    }
    if (typeof entry.translation !== 'string' || !entry.translation.trim()) throw new Error('Missing translation');
    return res.status(200).json({
      word,
      translation: entry.translation.trim().slice(0, 240),
      partOfSpeech: String(entry.partOfSpeech || '').slice(0, 50),
      exampleEn: String(entry.exampleEn || '').slice(0, 240),
      exampleHe: String(entry.exampleHe || '').slice(0, 240)
    });
  } catch (error) {
    console.error('Translation endpoint failed', error.message);
    return res.status(502).json({ error: 'לא ניתן ליצור תרגום כרגע. אפשר לנסות שוב.' });
  }
};
