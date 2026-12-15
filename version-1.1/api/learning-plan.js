module.exports = async function handler(req, res) {
  res.setHeader('Cache-Control', 'no-store');
  if (req.method !== 'POST') return res.status(405).json({ error: 'Method not allowed' });
  const supabaseUrl = process.env.SUPABASE_URL, anonKey = process.env.SUPABASE_ANON_KEY, key = process.env.GeminiAPIKEY;
  const token = (req.headers.authorization || '').replace(/^Bearer\\s+/i, '');
  if (!supabaseUrl || !anonKey || !token) return res.status(401).json({ error: 'נדרשת התחברות לחשבון.' });
  const auth = await fetch(supabaseUrl + '/auth/v1/user', { headers: { apikey: anonKey, Authorization: 'Bearer ' + token } });
  if (!auth.ok) return res.status(401).json({ error: 'פג תוקף ההתחברות. יש להתחבר מחדש.' });
  if (!key) return res.status(503).json({ error: 'מפתח Gemini לא מוגדר בשרת.' });
  const user = await auth.json(), body = req.body || {};
  const minutes = Math.max(5, Math.min(240, Number(body.daily_minutes) || 30));
  const target = Math.max(50, Math.min(150, Number(body.target_score) || 134));
  const date = /^\\d{4}-\\d{2}-\\d{2}$/.test(String(body.target_date || '')) ? body.target_date : null;
  const diagnostic = body.diagnostic && typeof body.diagnostic === 'object' ? body.diagnostic : {};
  const safe = {
    answered: Math.min(200, Number(diagnostic.answered) || 0),
    correct: Math.min(200, Number(diagnostic.correct) || 0),
    byTopic: diagnostic.byTopic && typeof diagnostic.byTopic === 'object' ? diagnostic.byTopic : {}
  };
  const prompt = 'Create a practical personalized English study plan for a Hebrew-speaking Israeli Amirnet learner. Return ONLY JSON with keys: summary (Hebrew string), priorities (array of 3 Hebrew strings), daily_tasks (array of 3-5 objects with title Hebrew, minutes integer, reason Hebrew, activity one of vocabulary/sentence_completion/grammar/reading/review), weekly_goal (Hebrew string), success_metrics (array of 2-4 Hebrew strings). Use the diagnostic results and daily time budget. Be realistic and actionable. Do not claim an official Amirnet score prediction. Target score: ' + target + '. Daily minutes: ' + minutes + '. Target date: ' + (date || 'not specified') + '. Diagnostic: ' + JSON.stringify(safe);
  try {
    const upstream = await fetch('https://generativelanguage.googleapis.com/v1beta/models/gemini-3.5-flash-lite:generateContent', {
      method: 'POST', headers: { 'Content-Type': 'application/json', 'x-goog-api-key': key },
      body: JSON.stringify({ systemInstruction: { parts: [{ text: 'You are an evidence-based learning designer. Do not fabricate diagnostic results. Match the study load to the available minutes.' }] }, contents: [{ role: 'user', parts: [{ text: prompt }] }], generationConfig: { temperature: 0.25, maxOutputTokens: 900, responseMimeType: 'application/json' } })
    });
    const payload = await upstream.json();
    if (!upstream.ok) return res.status(502).json({ error: 'שירות ה־AI החזיר שגיאה (' + upstream.status + ').' });
    const raw = payload.candidates?.[0]?.content?.parts?.map(p => p.text || '').join('').trim();
    if (!raw) throw new Error('Empty AI response');
    let plan; try { plan = JSON.parse(raw); } catch { const m = raw.match(/\\{[\\s\\S]*\\}/); if (!m) throw new Error('Invalid JSON'); plan = JSON.parse(m[0]); }
    if (typeof plan.summary !== 'string' || !Array.isArray(plan.daily_tasks) || !plan.daily_tasks.length) throw new Error('Invalid plan shape');
    plan.daily_tasks = plan.daily_tasks.slice(0, 5).map(t => ({
      title: String(t.title || 'תרגול ממוקד').slice(0, 100),
      minutes: Math.max(2, Math.min(90, Number(t.minutes) || 10)),
      reason: String(t.reason || '').slice(0, 240),
      activity: ['vocabulary','sentence_completion','grammar','reading','review'].includes(t.activity) ? t.activity : 'review'
    }));
    const row = { user_id: user.id, target_score: target, target_date: date, daily_minutes: minutes, plan, diagnostic: safe, daily_checkins: body.daily_checkins && typeof body.daily_checkins === 'object' ? body.daily_checkins : {}, generated_at: new Date().toISOString(), updated_at: new Date().toISOString() };
    const saved = await fetch(supabaseUrl + '/rest/v1/user_learning_plans?on_conflict=user_id', {
      method: 'POST', headers: { apikey: anonKey, Authorization: 'Bearer ' + token, 'Content-Type': 'application/json', Prefer: 'resolution=merge-duplicates,return=minimal' }, body: JSON.stringify(row)
    });
    if (!saved.ok) { const detail = await saved.text(); console.error('Learning plan save failed', saved.status, detail.slice(0, 300)); return res.status(502).json({ error: 'התוכנית נוצרה אך לא נשמרה. יש לנסות שוב.' }); }
    return res.status(200).json({ plan, settings: { target_score: target, target_date: date, daily_minutes: minutes }, generated_at: row.generated_at });
  } catch (e) {
    console.error('Learning plan generation failed', e.message);
    return res.status(502).json({ error: 'לא ניתן לבנות תוכנית לימוד כרגע. אפשר לנסות שוב.' });
  }
};
