const {randomBytes,createHash}=require('node:crypto');
// Printed stories, choices and clue digits never leave the physical cards.
const titles=['السكري والمحاضرات','التعب والحضور','الدواء والاختبارات','الإحساس بالاختلاف'];
function publicCase(index){return index<4?{number:index+1,title:titles[index],options:['A','B','C'].map(label=>({id:label,label}))}:null;}
function normalizeDigits(value){return String(value??'').replace(/[٠-٩]/g,c=>String('٠١٢٣٤٥٦٧٨٩'.indexOf(c))).replace(/[۰-۹]/g,c=>String('۰۱۲۳۴۵۶۷۸۹'.indexOf(c))).trim();}
const hash=value=>createHash('sha256').update(value).digest('hex');
const validUUID=value=>typeof value==='string'&&/^[0-9a-f]{8}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{12}$/i.test(value);
function cleanName(value){if(typeof value!=='string')return '';return value.normalize('NFKC').replace(/[\u0000-\u001f\u007f\u200b-\u200f\u202a-\u202e\u2066-\u2069]/g,'').trim().replace(/\s+/g,' ');}
module.exports=async function handler(req,res){
 res.setHeader('Cache-Control','no-store');res.setHeader('X-Content-Type-Options','nosniff');
 const send=(code,data)=>res.status(code).json(data);
 if(!['GET','POST'].includes(req.method))return send(405,{error:'طريقة الطلب غير مدعومة.'});
 const base=process.env.SUPABASE_URL,secret=process.env.SUPABASE_SERVICE_ROLE_KEY;
 if(!base||!secret)return send(503,{error:'اللعبة بانتظار ربط قاعدة البيانات. لم تُحفَظ أي نتيجة بعد.'});
 async function db(path,method='GET',body){const response=await fetch(`${base.replace(/\/$/,'')}/rest/v1/${path}`,{method,headers:{apikey:secret,Authorization:`Bearer ${secret}`,'Content-Type':'application/json',Prefer:'return=representation'},...(body?{body:JSON.stringify(body)}:{})});if(!response.ok)throw Error('Database request failed');return response.status===204?null:response.json();}
 try{
  let body={};if(req.method==='POST'){try{body=typeof req.body==='string'?JSON.parse(req.body):req.body||{};}catch{return send(400,{error:'طلب غير صالح.'});}}
  const action=req.method==='GET'?req.query?.action:body.action;
  if(action==='leaderboard'&&req.method==='GET'){
   const rows=await db('maak_code_sessions?select=id,display_name,elapsed_ms,completed_at&completed_at=not.is.null&order=elapsed_ms.asc,completed_at.asc,id.asc&limit=50');
   return send(200,{rows:rows.map((r,i)=>({rank:i+1,id:r.id,name:r.display_name,elapsedMs:Number(r.elapsed_ms)}))});
  }
  if(action==='register'&&req.method==='POST'){
   const name=cleanName(body.name);if([...name].length<2||[...name].length>30||!/[\p{L}]/u.test(name)||!/^[\p{L}\p{M}\p{N} ._'-]+$/u.test(name))return send(400,{error:'اكتبي اسمًا أو لقبًا من حرفين إلى ٣٠ حرفًا.'});
   if(!Number.isInteger(body.character)||body.character<1||body.character>6)return send(400,{error:'اختاري شخصية أولًا.'});
   const token=randomBytes(32).toString('hex');const rows=await db('maak_code_sessions','POST',{display_name:name,character:body.character,token_hash:hash(token)});
   return send(201,{token,id:rows[0].id,name,character:body.character});
  }
  const token=String(req.headers.authorization||'').replace(/^Bearer /,'');
  if(!/^[a-f0-9]{64}$/.test(token))return send(401,{error:'سجّلي اسمك لبدء اللعبة.'});
  const rows=await db(`maak_code_sessions?token_hash=eq.${hash(token)}&select=*&limit=1`);const session=rows[0];
  if(!session)return send(401,{error:'الجلسة غير موجودة. سجّلي اسمك من جديد.'});
  let result;
  if(action==='begin'&&req.method==='POST')result=await db('rpc/maak_code_begin','POST',{p_id:session.id});
  else if(action==='answer'&&req.method==='POST'){
   if(!Number.isInteger(body.caseNumber)||body.caseNumber<1||body.caseNumber>4||!validUUID(body.requestId))return send(400,{error:'طلب غير صالح.'});
   if(!['A','B','C'].includes(body.option))return send(400,{error:'اختاري أحد الحروف.'});
   result=await db('rpc/maak_code_answer','POST',{p_id:session.id,p_case:body.caseNumber,p_option:body.option,p_request:body.requestId});
  }else if(action==='finish'&&req.method==='POST'){
   const code=normalizeDigits(body.code);if(!/^\d{4}$/.test(code))return send(400,{error:'أدخلي رمزًا من أربعة أرقام.'});
   result=await db('rpc/maak_code_finish','POST',{p_id:session.id,p_valid:code==='5173'});
  }else if(action==='state'&&req.method==='GET')result={session};
  else return send(400,{error:'الطلب غير معروف.'});
  const s=result.session;
  if(!s)return send(409,{error:'تعذّر تحديث الجلسة. حاولي مرة أخرى.'});
  let rank=null;if(s.completed_at){const leaders=await db('rpc/maak_code_rank','POST',{p_id:s.id});rank=leaders;}
  return send(200,{id:s.id,name:s.display_name,character:s.character,startedAt:s.started_at,completed:!!s.completed_at,elapsedMs:s.elapsed_ms===null?null:Number(s.elapsed_ms),solved:s.current_case-1,case:s.completed_at?null:publicCase(s.current_case-1),serverNow:new Date().toISOString(),accepted:result.accepted,correct:result.correct,codeCorrect:result.codeCorrect,choices:s.choices,rank});
 }catch{return send(503,{error:'تعذّر الاتصال بقاعدة البيانات. حاولي مجددًا؛ لن نعرض نتيجة على أنها محفوظة قبل تأكيد الحفظ.'});}
};
