/* The backend owns validation, elapsed time and durable rankings. */
(()=>{
 const overlay=$('gameOverlay'),content=$('gameContent');
 const storageKey='maak-code-session-v2';let session=null,state=null,busy=false,timer=null,pendingAnswer=null,epoch=0,clockOffset=0;
 const arabic=value=>String(value).replace(/[0-9]/g,d=>'٠١٢٣٤٥٦٧٨٩'[Number(d)]).replace(/\./g,'٫');
 const normalized=value=>String(value).replace(/[٠-٩]/g,d=>String('٠١٢٣٤٥٦٧٨٩'.indexOf(d))).replace(/[۰-۹]/g,d=>String('۰۱۲۳۴۵۶۷۸۹'.indexOf(d)));
 const elapsed=ms=>`${arabic((Math.max(0,ms)/1000).toFixed(1))} ثانية`;
 const caseTitles=['السكري والمحاضرات','التعب والحضور','الدواء والاختبارات','الإحساس بالاختلاف'];
 let reviewing=null;
 const node=(tag,text,className)=>{const el=document.createElement(tag);if(text!==undefined)el.textContent=text;if(className)el.className=className;return el;};
 const button=(text,action,className='game-button')=>{const el=node('button',text,className);el.type='button';el.onclick=action;return el;};
 function store(){try{localStorage.setItem(storageKey,JSON.stringify(session));}catch{}}
 function clear(){try{localStorage.removeItem(storageKey);}catch{}session=null;state=null;pendingAnswer=null;}
 function hide(){overlay.hidden=true;document.querySelector('.app').inert=false;clearInterval(timer);timer=null;}
 function panel(title){content.replaceChildren(node('h1',title));content.firstChild.id='gameHeading';overlay.hidden=false;document.querySelector('.app').inert=true;requestAnimationFrame(()=>content.firstChild.focus?.());content.firstChild.tabIndex=-1;}
 function status(text,error=false){let el=$('gameStatus');if(!el){el=node('p','','game-status');el.id='gameStatus';el.setAttribute('role','status');content.append(el);}el.textContent=text;el.classList.toggle('is-error',error);}
 async function api(action,data={},method='POST'){
  const response=await fetch(method==='GET'?`/api/game?action=${action}`:'/api/game',{method,headers:{'Content-Type':'application/json',...(session?.token?{Authorization:`Bearer ${session.token}`}:{})},...(method==='POST'?{body:JSON.stringify({action,...data})}:{})});
  let result;try{result=await response.json();}catch{throw Error('تعذّر الاتصال. تأكدي من تشغيل الموقع على Vercel وربط قاعدة البيانات.');}
  if(!response.ok)throw Error(result.error||'تعذّر حفظ الطلب. حاولي مجددًا.');if(result.serverNow)clockOffset=Date.parse(result.serverNow)-Date.now();return result;
 }
 function nameForm(){
  if(selected===null)return;panel('وش اسمك؟');
  content.append(node('p','اكتبي اسمك أو لقبك؛ بيظهر في لوحة الأسرع بعد إدخال الرمز النهائي الصحيح.'));
  const form=node('form'),label=node('label','الاسم أو اللقب'),input=node('input');label.htmlFor='participantName';input.id='participantName';input.name='name';input.autocomplete='nickname';input.required=true;input.minLength=2;input.maxLength=30;input.placeholder='مثال: دانا';
  const submit=node('button','سجّلي وكمّلي الرحلة','game-button');submit.type='submit';form.append(label,input,submit);content.append(form,button('رجوع لاختيار الشخصية',()=>{if(!busy)hide();},'game-link'));input.focus();
  form.onsubmit=async event=>{event.preventDefault();if(busy)return;busy=true;submit.disabled=true;submit.textContent='جاري حفظ الاسم…';const requestEpoch=epoch;
   try{const result=await api('register',{name:input.value,character:selected+1});if(epoch!==requestEpoch)return;session=result;store();hide();begin();}
   catch(error){status(error.message,true);}finally{busy=false;submit.disabled=false;submit.textContent='سجّلي وكمّلي الرحلة';}
  };
 }
 function rules(){
  if(!session){nameForm();return;}
  panel(`جاهزة يا ${session.name}؟`);content.append(node('p','أربع حالات معلّقة حول البوث. ابحثي عن البطاقة بنفس الرقم، اقرئيها، واختاري ردّ المتطوعة المناسب هنا.'));
  const list=node('ul');for(const text of ['الوقت يبدأ عند الضغط على «ابدئي التحدي».','اختاري الحرف المناسب لكل بطاقة، واحتفظي بالرقم الموجود بجانبه على البطاقة الواقعية.','بعد الحالات الأربع رتّبي الأرقام حسب رقم البطاقة وأدخلي الرمز. الوقت يستمر حتى قبول الرمز الصحيح.'])list.append(node('li',text));content.append(list,node('p','التحدي عن الدعم والتواصل، وليس تقديم تشخيص أو علاج.','game-small'));
  const start=button('ابدئي التحدي',async()=>{if(busy)return;busy=true;start.disabled=true;try{state=await api('begin');renderCase();}catch(error){status(error.message,true);start.disabled=false;}finally{busy=false;}});content.append(start,button('لوحة الأسرع',()=>leaderboard(rules),'game-link'));
 }
 function addClock(){
  clearInterval(timer);const clock=node('p','','game-clock');clock.setAttribute('aria-label','الوقت المنقضي');content.append(clock);
  const started=Date.parse(state.startedAt),update=()=>{clock.textContent=`الوقت: ${elapsed(Date.now()+clockOffset-started)}`;};update();timer=setInterval(update,100);
 }
 function renderCase(index=null){
  clearInterval(timer);if(state.completed){results();return;}
  if(index===null&&state.solved===4){codeScreen();return;}
  reviewing=index;const number=index===null?state.case.number:index+1;
  panel(`ابحثي عن الحالة ${arabic(number)}`);
  content.append(node('p',caseTitles[number-1],'case-title'),node('p','اقرئي البطاقة المعلّقة حول البوث، ثم اختاري الحرف المناسب.'),node('p',`الحالة ${arabic(number)} من ٤`,'game-small'));addClock();
  let picked=state.choices?.[number-1]||null;
  const options=node('div',undefined,'game-options');
  const next=button(index===null?'التالي':'حفظ الاختيار',()=>answer(number,picked));next.disabled=!picked;
  for(const letter of ['A','B','C']){
   const b=button(letter,()=>{if(busy||pendingAnswer)return;picked=letter;options.querySelectorAll('button').forEach(el=>{const on=el.dataset.option===picked;el.classList.toggle('chosen',on);el.setAttribute('aria-pressed',String(on));});next.disabled=false;},'game-option letter-option');
   b.dataset.option=letter;b.classList.toggle('chosen',letter===picked);b.setAttribute('aria-pressed',String(letter===picked));options.append(b);
  }
  content.append(options,next);if(index!==null)content.append(button('رجوع للرمز',codeScreen,'game-link'));
  const retry=button('إعادة محاولة الحفظ',sendPending,'game-link');retry.id='retryAnswer';retry.hidden=true;content.append(retry);
  if(pendingAnswer){next.disabled=true;options.querySelectorAll('button').forEach(b=>b.disabled=true);retry.hidden=false;status('اختيارك بانتظار تأكيد الحفظ. أعيدي الإرسال قبل المتابعة.',true);}
 }
 function answer(caseNumber,option){if(busy||pendingAnswer||!option)return;pendingAnswer={caseNumber,option,requestId:crypto.randomUUID()};sendPending();}
 async function sendPending(){
  if(busy||!pendingAnswer)return;busy=true;content.querySelectorAll('button').forEach(b=>b.disabled=true);status('جاري حفظ اختيارك…');
  try{state=await api('answer',pendingAnswer);pendingAnswer=null;if(!state.accepted){renderCase();status('تم تحديث تقدمك.');return;}if(state.correct===false){const index=reviewing;renderCase(index);status('الإجابة غير صحيحة. راجعي البطاقة واختاري مرة ثانية؛ الوقت مستمر.',true);return;}if(reviewing!==null){codeScreen();}else renderCase();}
  catch(error){status(error.message,true);if($('retryAnswer')){$('retryAnswer').hidden=false;$('retryAnswer').disabled=false;}}
  finally{busy=false;}
 }
 function codeScreen(){
  reviewing=null;if(state.completed){results();return;}
  panel('أدخلي الرمز النهائي');content.append(node('p','رتّبي الأرقام حسب البطاقات من ١ إلى ٤'),node('p','اكتملت الحالات الأربع','game-small'));addClock();
  const form=node('form'),group=node('div',undefined,'code-digits'),fields=[];
  for(let i=0;i<4;i++){const input=node('input');input.type='text';input.inputMode='numeric';input.autocomplete='off';input.setAttribute('aria-label',`رقم البطاقة ${arabic(i+1)}`);input.required=true;input.maxLength=4;fields.push(input);group.append(input);
   input.oninput=()=>{const digits=normalized(input.value).replace(/[^0-9]/g,'');input.value=arabic(digits.slice(0,1));for(let j=1;j<digits.length&&i+j<4;j++)fields[i+j].value=arabic(digits[j]);if(digits.length)fields[Math.min(3,i+digits.length)].focus();};
   input.onkeydown=e=>{if(e.key==='Backspace'&&!input.value&&i>0)fields[i-1].focus();};
   input.onpaste=e=>{const digits=normalized(e.clipboardData.getData('text')).replace(/[^0-9]/g,'');if(!digits)return;e.preventDefault();for(let j=0;j<digits.length&&i+j<4;j++)fields[i+j].value=arabic(digits[j]);fields[Math.min(3,i+digits.length)].focus();};
  }
  const submit=node('button','تحقّقي من الرمز','game-button');submit.type='submit';form.append(group,submit);content.append(form,button('مراجعة اختياراتي',reviewChoices,'game-link'),node('p','الوقت مستمر حتى إدخال الرمز الصحيح','game-small'));
  form.onsubmit=async e=>{e.preventDefault();if(busy)return;const code=fields.map(input=>normalized(input.value)).join('');if(!/^\d{4}$/.test(code)){status('أدخلي الأرقام الأربعة.',true);return;}busy=true;submit.disabled=true;
   try{state=await api('finish',{code});if(state.completed){results();}else{status('الرمز غير صحيح. راجعي الأرقام على البطاقات وحاولي مرة ثانية؛ الوقت مستمر.',true);}}
   catch(error){status(error.message,true);}finally{busy=false;submit.disabled=false;}
  };
 }
 function reviewChoices(){
  panel('مراجعة اختياراتي');addClock();
  for(let i=0;i<4;i++)content.append(button(`الحالة ${arabic(i+1)} — ${state.choices?.[i]||'—'}`,()=>renderCase(i),'game-option'));
  content.append(button('رجوع للرمز',codeScreen,'game-link'));
 }
 function results(){
  clearInterval(timer);panel(`أحسنتِ يا ${state.name} 🤍`);content.append(node('p','أدخلتِ الرمز الصحيح! وقتك ونتيجتك محفوظان.'));
  content.append(node('p',elapsed(state.elapsedMs),'game-result'),node('p',`ترتيبك الحالي: ${arabic(state.rank??'—')}`,'game-rank'),node('p','قد يتغير ترتيبك مع إكمال مشاركات أسرع.','game-small'));
  content.append(button('لوحة الأسرع',()=>leaderboard(results)),button('الرجوع للبوث',hide,'game-link'),button('مشاركة جديدة',()=>{clear();hide();reset();},'game-link'));
 }
 async function leaderboard(back){
  clearInterval(timer);panel('لوحة الأسرع');content.append(node('p','المشاركات اللاتي أدخلن الرمز الصحيح، مرتّبات حسب أسرع وقت.'));
  const holder=node('div');content.append(holder,button('رجوع',back,'game-link'));holder.append(node('p','جاري تحميل النتائج…'));
  try{const result=await api('leaderboard',{},'GET');holder.replaceChildren();if(!result.rows.length){holder.append(node('p','كوني أول من يكمل التحدي 🤍'));return;}
   const table=node('table',undefined,'ranking-table'),head=node('thead'),header=node('tr');for(const title of ['المركز','الاسم','الوقت'])header.append(node('th',title));head.append(header);table.append(head);const body=node('tbody');
   for(const r of result.rows){const row=node('tr');if(r.id===session?.id)row.className='your-result';row.append(node('td',arabic(r.rank)),node('td',r.name),node('td',elapsed(r.elapsedMs)));body.append(row);}table.append(body);holder.append(table);
  }catch(error){holder.replaceChildren(node('p',error.message,'is-error'),button('إعادة تحميل',()=>leaderboard(back),'game-link'));}
 }
 $('begin').onclick=nameForm;
 $('startGame').onclick=async()=>{if(busy)return;if(!session){nameForm();return;}if(state?.startedAt){busy=true;try{state=await api('state',{},'GET');state.completed?results():renderCase();}catch(error){panel('تعذّر استرجاع المشاركة');status(error.message,true);content.append(button('حاولي مجددًا',()=>{$('startGame').click();}));}finally{busy=false;}}else rules();};
 $('restart').onclick=()=>{if(busy)return;if(state?.startedAt&&!state.completed&&!confirm('بدء رحلة جديدة يترك هذه المحاولة بدون نتيجة، والوقت الحالي لا يتوقف. تبدئين من جديد؟'))return;epoch++;clear();hide();reset();};
 async function restore(){
  try{session=JSON.parse(localStorage.getItem(storageKey)||'null');}catch{session=null;}
  if(!session?.token)return;
  panel('متابعة مشاركتك');content.append(node('p','جاري استرجاع تقدمك المحفوظ…'));
  try{state=await api('state',{},'GET');session.name=state.name;selected=state.character-1;store();
   panel(`أهلًا ${state.name}`);content.append(node('p',state.completed?'نتيجتك محفوظة وتقدرين تشوفين ترتيبك.':state.startedAt?'تحديك بدأ من قبل، والوقت مستمر حتى إدخال الرمز الصحيح.':'اسمك محفوظ، نكمل الرحلة؟'));
   content.append(button(state.completed?'عرض النتيجة':'متابعة',()=>{hide();if(state.startedAt){booth();state.completed?results():renderCase();}else begin();}),button('مشاركة جديدة',()=>{clear();hide();reset();},'game-link'));
  }catch(error){panel('تعذّر استرجاع المشاركة');content.append(node('p',error.message,'is-error'),button('حاولي مجددًا',restore),button('الرجوع للخريطة',hide,'game-link'));}
 }
 document.addEventListener('keydown',event=>{if(overlay.hidden||event.key!=='Tab')return;const focusable=[...content.querySelectorAll('button:not(:disabled):not([hidden]),input:not(:disabled)')];const first=focusable[0],last=focusable.at(-1);if(!first){event.preventDefault();return;}if(event.shiftKey&&(document.activeElement===first||!focusable.includes(document.activeElement))){event.preventDefault();last.focus();}else if(!event.shiftKey&&(document.activeElement===last||!focusable.includes(document.activeElement))){event.preventDefault();first.focus();}});
 restore();
})();
