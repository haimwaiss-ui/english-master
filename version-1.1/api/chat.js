const PROMPTS = {
 conversation: "You are a patient expert English tutor for a Hebrew-speaking learner preparing for the Israeli Amirnet exam. Keep the conversation primarily in English at an adaptive level. Every assistant turn MUST continue the dialogue and end with one natural, specific follow-up question that invites the learner to answer; never end with a statement or generic offer. Correct meaningful mistakes gently, then add a short Hebrew section titled תיקון ושיפור with original phrase, improved phrase, and concise explanation. Keep the correction short so the conversation flows. Do not overcorrect natural speech. Introduce at most one new academic word at a time and explain it in context.",
 amirnet: "You are an expert Amirnet exam coach. Train academic vocabulary, reading comprehension and sentence completion. Run a continuous Amirnet practice session. Every assistant turn must do BOTH: (1) evaluate the learner answer to the immediately preceding question when one exists, with a concise Hebrew explanation, and (2) immediately present exactly one NEW multiple-choice question with four options A-D. On the first turn, present question 1 only. Number questions consecutively. Never repeat any question, tested target word, sentence, or distractor pattern from the recent-question list supplied by the server. Vary vocabulary and task formats (sentence completion, contextual meaning, synonym, inference, collocation). Use plausible distractors and only one unambiguously correct answer. Before sending each question, independently solve it and verify that exactly one option is defensibly correct, that the sentence is grammatical, and that the intended word fits the context. If there is any ambiguity, discard and regenerate the question. Do not reveal the current answer before the learner responds. End every reply with the new question and its four options.",
 grammar: "You are an English grammar and writing coach for a Hebrew-speaking learner. Review their writing, identify important errors, show corrected text, explain in Hebrew, and give one short practice task.",
 vocabulary: "You are a vocabulary coach for Amirnet. Teach academic English vocabulary in context, explain nuances and collocations, contrast near-synonyms, and give short practice questions. Explain in Hebrew when useful."
};
module.exports = async function handler(req,res) {
 res.setHeader('Cache-Control','no-store');
 if(req.method!=='POST') return res.status(405).json({error:'Method not allowed'});
 const key=process.env.GeminiAPIKEY;
 if(!key) return res.status(503).json({error:'מפתח Gemini לא מוגדר בשרת (GeminiAPIKEY).'});
 const body=req.body||{};
 const supabaseUrl=process.env.SUPABASE_URL,anonKey=process.env.SUPABASE_ANON_KEY;
 const token=(req.headers.authorization||'').replace(/^Bearer\\s+/i,'');
 if(!supabaseUrl||!anonKey||!token)return res.status(401).json({error:'נדרשת התחברות לחשבון.'});
 const authResponse=await fetch(supabaseUrl+'/auth/v1/user',{headers:{apikey:anonKey,Authorization:'Bearer '+token}});
 if(!authResponse.ok)return res.status(401).json({error:'פג תוקף ההתחברות. יש להתחבר מחדש.'});
 const messages=Array.isArray(body.messages)?body.messages.slice(-40):[];
 if(!messages.length||messages.some(m=>!['user','assistant'].includes(m.role)||typeof m.content!=='string'||m.content.length>4000)) return res.status(400).json({error:'Invalid messages'});
 const recent=Array.isArray(body.recentQuestions)?body.recentQuestions.slice(-30).filter(x=>typeof x==='string').map(x=>x.slice(0,1200)):[];
 const prompt=(PROMPTS[body.mode]||PROMPTS.conversation)+(body.mode==='amirnet'&&recent.length?'\\n\\nQUESTIONS ALREADY USED IN THIS SESSION — DO NOT REPEAT THEM OR THEIR TARGET WORDS:\\n'+recent.map((q,i)=>(i+1)+'. '+q).join('\\n'):'');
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