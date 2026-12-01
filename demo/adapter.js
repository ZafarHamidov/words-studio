/* Isolated demo storage. No Supabase SDK, account access, or remote writes. */
(() => {
  'use strict';
  const KEY = 'words-interactive-demo-v1';
  const CLASS = 'demo-class', TEACHER = 'demo-teacher', STUDENT = 'demo-student';
  const names = ['Alex Morgan','Sam Walker','Jordan Lee','Casey Patel','Riley Chen','Avery Thomas','Jamie Wilson','Charlie Singh','Taylor Kim','Morgan Reed'];
  const now = () => new Date().toISOString();
  const day = value => new Intl.DateTimeFormat('en-CA',{timeZone:'Europe/Berlin'}).format(new Date(value));
  const schoolDay = (offset=0) => {const date=new Date(day(Date.now())+'T12:00:00Z');date.setUTCDate(date.getUTCDate()+offset);return date.toISOString().slice(0,10);};
  function seed() {
    const state = {version:1,role:'student',profiles:{[TEACHER]:{id:TEACHER,name:'Sam Taylor',role:'teacher'}},classes:[{id:CLASS,name:'English B2',teacher_id:TEACHER,weekly_goal:35,join_code:'DEMO570',created_at:now()}],members:[],assignments:[],progress:[],reviews:[]};
    names.forEach((name,n) => {
      const id=n===0?STUDENT:'demo-student-'+n, learned=[82,42,0,131,56,94,23,160,63,38][n], learning=n===2?0:8+n;
      state.profiles[id]={id,name,role:'student'};
      state.members.push({class_id:CLASS,student_id:id});
      const offset=n===7?8:0;
      function review(index,answer,age,key){const date=age?schoolDay(-age)+'T12:00:00.000Z':now();state.reviews.push({id:'seed-'+n+'-'+key,class_id:CLASS,student_id:id,word_index:index,answer,reviewed_at:date});return date;}
      for(let index=1;index<=learned+learning;index++){
        const mastered=index<=learned,extra=n===1&&mastered?2:0;
        if(extra){review(index,'again',25,'wrong-a-'+index);review(index,'again',24,'wrong-b-'+index);}
        review(index,mastered?'remembered':'again',mastered?22:3+offset,'first-'+index);
        const last=review(index,'remembered',mastered?21:2+offset,'second-'+index);
        state.progress.push({class_id:CLASS,student_id:id,word_index:index,status:mastered?'learned':'learning',success_streak:mastered?2:1,total_reviews:2+extra,correct_reviews:mastered?2:1,last_reviewed_at:last,due_at:new Date(Date.now()+(mastered?86400000:-3600000)).toISOString()});
      }
      if(n!==2)for(let k=0;k<12+n;k++){
        const w=state.progress.find(w=>w.student_id===id&&w.word_index===k+1);
        w.total_reviews++;w.correct_reviews++;w.success_streak++;w.last_reviewed_at=review(k+1,'remembered',k%6+offset,'recent-'+k);
      }
    });
    const due=new Date();due.setDate(due.getDate()+7);
    state.assignments=[{id:'demo-assignment',class_id:CLASS,title:'Academic essentials',instructions:'Practice these words this week.\nChoose five and write a sentence for each. Bring your examples to class.',start_word:81,word_count:35,due_date:day(due),archived:false,created_at:now()}];
    return state;
  }
  let state;
  try {state=JSON.parse(localStorage.getItem(KEY));} catch {}
  if(!state||state.version!==1||!state.profiles?.[TEACHER]||!state.profiles?.[STUDENT]||!['classes','members','assignments','progress','reviews'].every(key=>Array.isArray(state[key])))state=seed();
  if(!['student','teacher'].includes(state.role))state.role='student';
  const requested=new URLSearchParams(location.search).get('role');
  if(['student','teacher'].includes(requested))state.role=requested;
  if(new URLSearchParams(location.search).has('join'))state.role='student';
  function persist(){try{localStorage.setItem(KEY,JSON.stringify(state));}catch{}}
  persist();
  const viewer=()=>state.role==='teacher'?TEACHER:STUDENT;
  const owns=id=>state.classes.some(c=>c.id===id&&c.teacher_id===viewer());
  const member=(classId,id=viewer())=>state.members.some(m=>m.class_id===classId&&m.student_id===id);
  function check(condition,message){if(!condition)throw Error(message);}
  function words(classId,id){return state.progress.filter(w=>w.class_id===classId&&w.student_id===id);}
  function accessible(c){return c.teacher_id===viewer()||member(c.id);}
  function summary(classId,id){
    const list=words(classId,id),reviews=state.reviews.filter(r=>r.class_id===classId&&r.student_id===id),date=new Date(),today=day(date);
    const monday=new Date(today+'T12:00:00Z');monday.setUTCDate(monday.getUTCDate()-((monday.getUTCDay()+6)%7));const weekStart=monday.toISOString().slice(0,10);
    const dates=[...new Set(reviews.map(r=>day(r.reviewed_at)))].sort().reverse();
    let streak=0,offset=dates[0]===today?0:1;
    for(const d of dates){const target=schoolDay(-offset-streak);if(target!==d)break;streak++;}
    const attempts=list.reduce((s,w)=>s+w.total_reviews,0),correct=list.reduce((s,w)=>s+w.correct_reviews,0),last=reviews.map(r=>r.reviewed_at).sort().at(-1)||null;
    return {id,name:state.profiles[id].name,learned:list.filter(w=>w.status==='learned').length,learning:list.filter(w=>w.status==='learning').length,due:list.filter(w=>Date.parse(w.due_at)<=Date.now()).length,attempts,correct,accuracy:attempts?Math.round(correct/attempts*100):0,weekly:new Set(reviews.filter(r=>day(r.reviewed_at)>=weekStart).map(r=>r.word_index)).size,streak,last_at:last,daysAgo:last?Math.round((Date.parse(today)-Date.parse(day(last)))/86400000):3650};
  }
  function dashboard(classId){
    const classes=state.classes.filter(accessible).sort((a,b)=>Number(!!a.archived)-Number(!!b.archived)),c=classId?state.classes.find(c=>c.id===classId):classes[0];
    if(classId)check(c&&accessible(c),'This class is private.');
    const result={profile:state.profiles[viewer()],classes:classes.map(c=>({id:c.id,name:c.name,archived:!!c.archived})),class:c||null,students:[],assignments:[],activity:[],wordProgress:[],troubleWords:[]};
    if(!c)return result;
    const teacher=owns(c.id),members=state.members.filter(m=>m.class_id===c.id&&(teacher||m.student_id===viewer()));
    result.students=members.map(m=>summary(c.id,m.student_id));
    result.wordProgress=words(c.id,viewer());
    result.assignments=state.assignments.filter(a=>a.class_id===c.id&&(teacher||!a.archived)).map(a=>{
      const complete=members.filter(m=>words(c.id,m.student_id).filter(w=>w.status==='learned'&&w.word_index>=a.start_word&&w.word_index<a.start_word+a.word_count).length===a.word_count).length;
      return {id:a.id,title:a.title,instructions:a.instructions||'',start:a.start_word,count:a.word_count,due:a.due_date,archived:a.archived,complete,type:a.archived?'Archived':members.length&&complete===members.length?'Completed':a.due_date<day(Date.now())?'Closed':'Active'};
    }).reverse();
    const reviews=state.reviews.filter(r=>r.class_id===c.id&&(teacher||r.student_id===viewer())),byDay=new Map(),byWord=new Map();
    for(const review of reviews){const d=day(review.reviewed_at);byDay.set(d,(byDay.get(d)||0)+1);const stats=byWord.get(review.word_index)||{attempts:0,again:0};stats.attempts++;if(review.answer==='again')stats.again++;byWord.set(review.word_index,stats);}
    result.activity=[...byDay].map(([date,reviews])=>({date,reviews}));
    result.troubleWords=[...byWord].filter(([,v])=>v.again).sort((a,b)=>b[1].again-a[1].again).slice(0,8).map(([word_index,v])=>({word_index,attempts:v.attempts,missed:Math.round(v.again/v.attempts*100)}));
    return result;
  }
  function assignment(args){const a=state.assignments.find(a=>a.id===args.p_assignment_id);check(a&&owns(a.class_id),'Only the class teacher can change assignments.');return a;}
  function assignmentFields(args){check(String(args.p_title).trim()&&args.p_start>=1&&args.p_count>=1&&args.p_start+args.p_count-1<=570,'Choose a valid title and word range.');return {title:String(args.p_title).trim(),start_word:args.p_start,word_count:args.p_count,due_date:args.p_due};}
  function run(name,args){
    switch(name){
      case 'ws_dashboard':return dashboard(args.p_class_id);
      case 'ws_assignment_progress':{
        const a=assignment(args);
        const students=state.members.filter(m=>m.class_id===a.class_id).map(m=>{
          const progress=words(a.class_id,m.student_id).filter(w=>w.word_index>=a.start_word&&w.word_index<a.start_word+a.word_count);
          return {id:m.student_id,name:state.profiles[m.student_id].name,learned:progress.filter(w=>w.status==='learned').length,
            learning:progress.filter(w=>w.status==='learning').length,due:progress.filter(w=>Date.parse(w.due_at)<=Date.now()).length,
            last_at:progress.map(w=>w.last_reviewed_at).sort().at(-1)||null};
        }).sort((a,b)=>a.name.localeCompare(b.name));
        return {class_id:a.class_id,assignment:{id:a.id,title:a.title,start:a.start_word,count:a.word_count,due:a.due_date,archived:!!a.archived,instructions:a.instructions||''},students,generated_at:now()};
      }
      case 'ws_review':{
        check(member(args.p_class_id),'Join a class before practicing.');
        if(state.reviews.some(r=>r.id===args.p_event_id))return {saved:true,duplicate:true};
        check(!state.classes.find(c=>c.id===args.p_class_id)?.archived,'This class is archived. Your saved progress is still available.');
        check(args.p_word_index>=1&&args.p_word_index<=570&&['again','remembered'].includes(args.p_answer),'Invalid review.');
        let w=words(args.p_class_id,viewer()).find(w=>w.word_index===args.p_word_index);
        if(!w){w={class_id:args.p_class_id,student_id:viewer(),word_index:args.p_word_index,total_reviews:0,correct_reviews:0,success_streak:0};state.progress.push(w);}
        w.total_reviews++;if(args.p_answer==='remembered')w.correct_reviews++;
        w.success_streak=args.p_answer==='remembered'?w.success_streak+1:0;w.status=w.success_streak>=2?'learned':'learning';w.last_reviewed_at=now();w.due_at=new Date(Date.now()+(w.status==='learned'?86400000:600000)).toISOString();
        state.reviews.push({id:args.p_event_id,class_id:args.p_class_id,student_id:viewer(),word_index:args.p_word_index,answer:args.p_answer,reviewed_at:now()});return {saved:true};
      }
      case 'ws_student_words':check(owns(args.p_class_id)||(args.p_student_id===viewer()&&member(args.p_class_id)),'These practice records are private.');return words(args.p_class_id,args.p_student_id).map(w=>({...w,attempts:w.total_reviews,correct:w.correct_reviews,last_at:w.last_reviewed_at}));
      case 'ws_update_profile':check(String(args.p_name).trim(),'Enter a name.');state.profiles[viewer()].name=String(args.p_name).trim().slice(0,80);return state.profiles[viewer()];
      case 'ws_save_class':{
        check(state.role==='teacher','Choose Teacher to create a demo class.');
        const name=String(args.p_name||'').trim();check(name.length>=2&&name.length<=60&&Number.isInteger(args.p_goal)&&args.p_goal>=5&&args.p_goal<=100,'Check the class name and weekly goal.');
        let c=state.classes.find(c=>c.id===args.p_class_id);check(!c||owns(c.id),'Only the class teacher can change settings.');
        if(!c){c={id:args.p_class_id||crypto.randomUUID(),teacher_id:TEACHER,join_code:crypto.randomUUID().slice(0,8).toUpperCase(),created_at:now()};state.classes.push(c);}
        Object.assign(c,{name,weekly_goal:args.p_goal});return c;
      }
      case 'ws_create_class':{
        check(state.role==='teacher','Choose Teacher to create a demo class.');check(args.p_name.trim().length>=2&&args.p_goal>=5&&args.p_goal<=100,'Check the class name and weekly goal.');
        const c={id:crypto.randomUUID(),name:args.p_name,teacher_id:TEACHER,weekly_goal:args.p_goal,join_code:crypto.randomUUID().slice(0,8).toUpperCase(),created_at:now()};state.classes.push(c);return c;
      }
      case 'ws_update_class':{
        check(owns(args.p_class_id),'Only the class teacher can change settings.');check(args.p_name.trim().length>=2&&args.p_goal>=5&&args.p_goal<=100,'Check the class name and weekly goal.');
        const c=state.classes.find(c=>c.id===args.p_class_id);Object.assign(c,{name:args.p_name.trim(),weekly_goal:args.p_goal});return c;
      }
      case 'ws_join_class':{
        check(state.role==='student','Choose Student to join a class.');const c=state.classes.find(c=>c.join_code===args.p_code.replace(/[^a-z0-9]/gi,'').toUpperCase());check(c,'That class code was not found.');check(!c.archived,'This class is archived. Ask your teacher for an active class code.');if(!member(c.id))state.members.push({class_id:c.id,student_id:viewer()});return {id:c.id,name:c.name};
      }
      case 'ws_archive_class':{check(owns(args.p_class_id),'Only the class teacher can archive this class.');const c=state.classes.find(c=>c.id===args.p_class_id);c.archived=args.p_archived;return c;}
      case 'ws_rotate_join_code':{check(owns(args.p_class_id),'Only the teacher can replace this code.');const c=state.classes.find(c=>c.id===args.p_class_id);c.join_code=crypto.randomUUID().slice(0,8).toUpperCase();return c;}
      case 'ws_create_assignment':{check(owns(args.p_class_id),'Only the class teacher can assign words.');const a={id:crypto.randomUUID(),class_id:args.p_class_id,...assignmentFields(args),archived:false,created_at:now()};state.assignments.push(a);return a;}
      case 'ws_save_assignment':{
        check(owns(args.p_class_id),'Only the class teacher can save assignments.');
        const fields=assignmentFields(args),instructions=String(args.p_instructions||'').trim();
        check(instructions.length<=1200,'Keep assignment instructions within 1,200 characters.');
        let a=state.assignments.find(a=>a.id===args.p_assignment_id);
        check(!a||a.class_id===args.p_class_id,'Assignment not found in this class.');
        if(!a){a={id:args.p_assignment_id||crypto.randomUUID(),class_id:args.p_class_id,archived:false,created_at:now()};state.assignments.push(a);}
        Object.assign(a,fields,{instructions});return a;
      }
      case 'ws_update_assignment':{const a=assignment(args);Object.assign(a,assignmentFields(args));return a;}
      case 'ws_archive_assignment':{const a=assignment(args);a.archived=args.p_archived;return a;}
      default:throw Error('This action is not part of the demo.');
    }
  }
  window.WORDS_STUDIO_CONFIG=Object.freeze({url:'https://demo.invalid',publishableKey:'demo',emailDeliveryReady:false,demo:true});
  window.supabase={createClient:()=>({auth:{getSession:async()=>({data:{session:{user:{id:viewer(),email:state.role+'@demo.example'}}}}),onAuthStateChange:()=>({data:{subscription:{unsubscribe(){}}}}),signOut:async()=>({error:null})},rpc:async(name,args={})=>{try{const data=run(name,args);persist();return {data:structuredClone(data),error:null};}catch(error){return {data:null,error:{message:error.message}};}}})};
  const bar=document.createElement('div');bar.className='demo-bar';bar.setAttribute('role','region');bar.setAttribute('aria-label','Demo controls');
  bar.innerHTML=`<div class="demo-label"><strong>DESIGN DEMO</strong><span>Sample classroom · Saved only in this browser</span></div><div class="demo-controls"><div class="demo-roles" role="group" aria-label="Choose demo role"><button data-demo-role="student" aria-pressed="${state.role==='student'}">Student</button><button data-demo-role="teacher" aria-pressed="${state.role==='teacher'}">Teacher</button></div><button class="demo-reset" data-demo-reset>Reset demo</button><a href="../classroom/">Open real app</a></div>`;
  document.body.prepend(bar);
  const barHeight=()=>document.documentElement.style.setProperty('--demo-bar-height',bar.offsetHeight+'px');barHeight();
  if(typeof ResizeObserver!=='undefined')new ResizeObserver(barHeight).observe(bar);else window.addEventListener('resize',barHeight);
  const reset=document.createElement('dialog');reset.className='demo-reset-dialog';reset.setAttribute('aria-label','Reset the sample classroom');reset.innerHTML='<div class="dialog-header"><h2>Reset the sample classroom?</h2></div><div class="dialog-body"><p>This restores the demo’s fictional students, assignments, and practice. Your real account and learning records are not affected.</p></div><div class="dialog-footer"><button class="button" data-demo-cancel>Keep exploring</button><button class="button primary" data-demo-confirm>Reset sample data</button></div>';document.body.append(reset);
  document.addEventListener('click',event=>{
    const role=event.target.closest('[data-demo-role]');if(role){state.role=role.dataset.demoRole;persist();const url=new URL(location.href);url.searchParams.set('role',state.role);url.hash='overview';location.href=url;}
    if(event.target.closest('[data-demo-reset]'))reset.showModal();
    if(event.target.closest('[data-demo-cancel]'))reset.close();
    if(event.target.closest('[data-demo-confirm]')){for(const id of [TEACHER,STUDENT]){try{localStorage.removeItem('words-session-size-'+id);localStorage.removeItem('words-practice-mode-'+id);localStorage.removeItem('ws-active-class-'+id);}catch{}}state=seed();persist();location.href=new URL('./',location.href);}
  });
})();
