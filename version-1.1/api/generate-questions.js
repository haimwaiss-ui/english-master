const ALLOWED_TYPES = new Set(['vocabulary','sentence_completion','grammar','reading']);
function validQuestion(q) {
  if (!q || !ALLOWED_TYPES.has(q.question_type)) return false;
  if (typeof q.prompt !== 'string' || q.prompt.trim().length < 12 || q.prompt.length > 1200) return false;
  if (!q.options || typeof q.options !== 'object' || Array.isArray(q.options)) return false;
  const keys = ['A','B','C','D'];
  if (!keys.every(k => typeof q.options[k] === 'string' && q.options[k].trim().length > 0 && q.options[k].length <= 300)) return false;
  const normalized = keys.map(k => q.options[k].trim().toLowerCase().replace(/\\s+/g,' '));
  if (new Set(normalized).size !== 4 || !keys.includes(q.correct_option)) return false;
  if (typeof q.explanation !== 'string' || q.explanation.trim().length < 8) return false;
  if (q.question_type === 'reading' && (typeof q.passage_text !== 'string' || q.passage_text.trim().length < 100)) return false;
  return true;
}
module.exports = async function handler(req, res) {
  res.setHeader('Cache-Control', 'no-store');
  if (req.method !== 'POST') return res.status(405).json({error:'Method not allowed'});
  const supabaseUrl=process.env.SUPABASE_URL,anonKey=process.env.SUPABASE_ANON_KEY;
  const token=(req.headers.authorization||'').replace(/^Bearer\\s+/i,'');
  if(!supabaseUrl||!anonKey||!token)return res.status(401).json({error:'נדרשת התחברות לחשבון מנהל.'});
  const authResponse=await fetch(supabaseUrl+'/auth/v1/user',{headers:{apikey:anonKey,Authorization:'Bearer '+token}});
  if(!authResponse.ok)return res.status(401).json({error:'פג תוקף ההתחברות.'});
  const authUser=await authResponse.json();
  const profileResponse=await fetch(supabaseUrl+'/rest/v1/user_profiles?id=eq.'+encodeURIComponent(authUser.id)+'&select=role',{headers:{apikey:anonKey,Authorization:'Bearer '+token}});
  const profiles=await profileResponse.json();
  if(!profileResponse.ok||profiles?.[0]?.role!=='admin')return res.status(403).json({error:'יצירת טיוטות זמינה למנהל מערכת בלבד.'});
  const key = process.env.GeminiAPIKEY;
  if (!key) return res.status(503).json({error:'מפתח Gemini לא מוגדר בשרת.'});
  const type = req.body?.question_type;
  if (!ALLOWED_TYPES.has(type)) return res.status(400).json({error:'סוג שאלה לא תקין.'});
  const count = Math.max(1, Math.min(5, Number(req.body?.count) || 5));
  const guidance = {
    vocabulary:'Academic English vocabulary in context. Each question must have one precise meaning.',
    sentence_completion:'Sentence completion with grammar and academic connectors. Exactly one option must fit.',
    grammar:'English grammar, varied structures and levels. Exactly one grammatically correct option.',
    reading:'Write one original academic passage of 180-260 words, then create 3-5 comprehension questions that rely only on the passage. Repeat the exact same passage_text for all questions in the group.'
  };
  const prompt = 'Create exactly ' + count + ' high-quality multiple-choice questions for Hebrew-speaking Israeli Amirnet learners.\n' +
    'Question type: ' + type + '.\nGuidance: ' + guidance[type] + '\n' +
    'Return ONLY valid JSON: {"questions":[{"question_type":"' + type + '","difficulty":"basic|intermediate|advanced","prompt":"...","passage_text":null,"options":{"A":"...","B":"...","C":"...","D":"..."},"correct_option":"A|B|C|D","explanation":"Concise Hebrew explanation"}]}.\n' +
    'Rules: exactly four distinct options; exactly one defensibly correct answer; no ambiguous synonyms; no trick wording; natural English; distractors plausible but clearly wrong. For reading, passage_text must contain the full original passage and each question must be answerable from it. Do not include answer in prompt. Do not repeat questions. Explanations in Hebrew.';
  try {
    const upstream = await fetch('https://generativelanguage.googleapis.com/v1beta/models/gemini-3.5-flash-lite:generateContent', {
      method:'POST', headers:{'Content-Type':'application/json','x-goog-api-key':key},
      body:JSON.stringify({
        systemInstruction:{parts:[{text:'You are an assessment author and strict item reviewer. Never output an item unless it has exactly one unambiguous correct answer.'}]},
        contents:[{role:'user',parts:[{text:prompt}]}],
        generationConfig:{temperature:0.2,maxOutputTokens:3500,responseMimeType:'application/json'}
      })
    });
    const payload = await upstream.json();
    if (!upstream.ok) return res.status(502).json({error:'Gemini לא הצליח ליצור טיוטות ('+upstream.status+').'});
    const raw = payload.candidates?.[0]?.content?.parts?.map(p=>p.text||'').join('').trim();
    if (!raw) return res.status(502).json({error:'לא התקבלה תשובה מהמודל.'});
    let parsed;
    try { parsed = JSON.parse(raw); } catch {
      const match = raw.match(/\\{[\\s\\S]*\\}/);
      if (!match) throw new Error('Invalid JSON');
      parsed = JSON.parse(match[0]);
    }
    const input = Array.isArray(parsed.questions) ? parsed.questions : [];
    const questions = input.filter(validQuestion).slice(0,count).map(q=>({
      question_type:type,
      difficulty:['basic','intermediate','advanced'].includes(q.difficulty)?q.difficulty:'intermediate',
      prompt:q.prompt.trim(), passage_text:q.passage_text || null, options:q.options,
      correct_option:q.correct_option, explanation:q.explanation.trim(),
      source:'gemini_draft', status:'draft', created_by:'admin',
      validation_notes:'עברו בדיקות מבנה וייחודיות אפשרויות אוטומטיות; נדרש אישור אנושי לתוכן ולתשובה.'
    }));
    if (!questions.length) return res.status(422).json({error:'המודל לא החזיר שאלות שעברו את בדיקות המבנה. נסה שוב.'});
    return res.status(200).json({questions,rejected:input.length-questions.length});
  } catch (e) {
    console.error('Question generation failed',e.message);
    return res.status(502).json({error:'לא ניתן ליצור טיוטות כרגע.'});
  }
};
