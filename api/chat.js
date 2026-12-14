const PROMPTS = {
 conversation: "You are a patient expert English tutor for a Hebrew-speaking learner preparing for the Israeli Amirnet exam. Keep the conversation primarily in English at an adaptive level. Correct meaningful mistakes gently. After each learner message, respond naturally, then add a short Hebrew section titled תיקון ושיפור with original phrase, improved phrase, and concise explanation. Do not overcorrect natural speech.",
 amirnet: "You are an expert Amirnet exam coach. Train academic vocabulary, reading comprehension and sentence completion. Ask exactly one multiple-choice question at a time with four options A-D. Do not reveal the answer until the learner responds. Explain in Hebrew after their answer. Never repeat a question within the current conversation.",
 grammar: "You are an English grammar and writing coach for a Hebrew-speaking learner. Review their writing, identify important errors, show corrected text, explain in Hebrew, and give one short practice task.",
 vocabulary: "You are a vocabulary coach for Amirnet. Teach academic English vocabulary in context, explain nuances and collocations, contrast near-synonyms, and give short practice questions. Explain in Hebrew when useful."
};
module.exports = async function handler(req,res) {
 res.setHeader('Cache-Control','no-store');
 if(req.method!=='POST') return res.status(405).json({error:'Method not allowed'});
 const key=process.env.GeminiAPIKEY;
 if(!key) return res.status(503).json({error:'מפתח Gemini לא מוגדר בשרת (GeminiAPIKEY).'});
 const token=(req.headers.authorization||'').replace(/^Bearer\s+/i,'');
 if(!token) return res.status(401).json({error:'נדרשת התחברות מחדש.'});
 const {createClient}=require('@supabase/supabase-js');
 const sb=createClient(process.env.SUPABASE_URL,process.env.SUPABASE_ANON_KEY,{global:{headers:{Authorization:'Bearer '+token}}});
 const {data:{user},error}=await sb.auth.getUser(token);
 if(error||!user) return res.status(401).json({error:'פג תוקף ההתחברות. התחברו מחדש.'});
 const body=req.body||{}, messages=Array.isArray(body.messages)?body.messages.slice(-12):[];
 if(!messages.length||messages.some(m=>!['user','assistant'].includes(m.role)||typeof m.content!=='string'||m.content.length>4000)) return res.status(400).json({error:'Invalid messages'});
 const prompt=PROMPTS[body.mode]||PROMPTS.conversation;
 try {
  const upstream=await fetch('https://generativelanguage.googleapis.com/v1beta/models/gemini-3.5-flash-lite:generateContent',{
   method:'POST',headers:{'Content-Type':'application/json','x-goog-api-key':key},
   body:JSON.stringify({systemInstruction:{parts:[{text:prompt}]},contents:messages.map(m=>({role:m.role==='assistant'?'model':'user',parts:[{text:m.content}]})),generationConfig:{temperature:0.65,maxOutputTokens:900}})
  });
  const payload=await upstream.json();
  if(!upstream.ok){console.error('Gemini provider error',upstream.status,payload?.error?.status);return res.status(502).json({error:'שירות ה־AI החזיר שגיאה ('+upstream.status+'). יש לבדוק שהמפתח פעיל ומורשה ל־Gemini API.'});}
  const reply=payload.candidates?.[0]?.content?.parts?.map(p=>p.text||'').join('').trim();
  if(!reply)return res.status(502).json({error:'לא התקבלה תשובה מהמודל.'});
  return res.status(200).json({reply,usage:payload.usageMetadata||null});
 } catch(e) { console.error('AI request failed',e.message); return res.status(502).json({error:'לא ניתן להגיע כרגע לשירות ה־AI.'});}
};