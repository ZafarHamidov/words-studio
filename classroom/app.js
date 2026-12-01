/* Live Supabase classroom: account access, teacher management, and private study progress. */

(() => {

  'use strict';

  const $ = id => document.getElementById(id);

  const esc = value => String(value ?? '').replace(/[&<>"']/g,c=>({'&':'&amp;','<':'&lt;','>':'&gt;','"':'&quot;',"'":'&#39;'}[c]));

  const paths={book:'<path d="M12 6c-3-2-6-2-9-1v14c3-1 6-1 9 1 3-2 6-2 9-1V5c-3-1-6-1-9 1ZM12 6v14"/>',grid:'<rect x="3" y="3" width="7" height="7" rx="1"/><rect x="14" y="3" width="7" height="7" rx="1"/><rect x="3" y="14" width="7" height="7" rx="1"/><rect x="14" y="14" width="7" height="7" rx="1"/>',users:'<circle cx="9" cy="8" r="3"/><path d="M3 21v-3a6 6 0 0 1 12 0v3M16 5a3 3 0 0 1 0 6m2 3a5 5 0 0 1 3 5v2"/>',calendar:'<rect x="3" y="5" width="18" height="16" rx="2"/><path d="M7 3v4m10-4v4M3 11h18"/>',chart:'<path d="M4 3v17h17M8 15v-4m5 4V7m5 8v-8"/>',plus:'<path d="M12 5v14M5 12h14"/>',close:'<path d="m6 6 12 12M6 18 18 6"/>',menu:'<path d="M4 6h16M4 12h16M4 18h16"/>',check:'<path d="m5 12 4 4L19 6"/>',search:'<circle cx="10" cy="10" r="6"/><path d="m15 15 5 5"/>',copy:'<rect x="8" y="8" width="12" height="12" rx="2"/><path d="M15 4H5a1 1 0 0 0-1 1v10"/>',download:'<path d="M12 3v11m-4-4 4 4 4-4M4 16v4h16v-4"/>',clock:'<circle cx="12" cy="12" r="9"/><path d="M12 7v5l3 2"/>',flag:'<path d="M5 21V3c5-3 9 3 14 0v11c-5 3-9-3-14 0"/>'};

  const icon = name => `<svg viewBox="0 0 24 24" aria-hidden="true">${paths[name]||paths.book}</svg>`;

  const initials = name => String(name||'Learner').split(/\s+/).slice(0,2).map(p=>p[0]).join('').toUpperCase();

  const avatar = student => `<span class="avatar">${esc(initials(student.name))}</span>`;

  const fmt = date => date ? new Date(date+'T12:00:00').toLocaleDateString('en-GB',{day:'numeric',month:'short'}) : 'No deadline';

  const localDay = date => new Intl.DateTimeFormat('en-CA',{timeZone:'Europe/Berlin',year:'numeric',month:'2-digit',day:'2-digit'}).format(date);

  const nextWeek = () => {const date=new Date();date.setDate(date.getDate()+7);return localDay(date);};

  let client,session=null,data=null,deck=[],view='overview',filter='all',search='',page=1,wordSearch='',wordLimit=18,practice=null,generation=0,authMode='login',pendingEmail='',recoveryReady=false;

  let toastTimer;

  const teacher = () => data?.profile.role==='teacher';

  const ownStudent = () => data?.students.find(s=>s.id===session?.user.id);

  const attention = s => s.attempts>0&&(s.accuracy<75||s.daysAgo>=7);

  const activeAssignment = () => data?.assignments.find(a=>a.type==='Active');

  const errorText = error => {

    const text=error?.message||String(error||'');

    if(/fetch|network|timeout/i.test(text))return 'Could not reach the cloud. Check your connection and try again.';

    if(/Invalid login credentials/i.test(text))return 'The email or password is incorrect.';

    if(/check constraint|value too long|out of range/i.test(text))return 'Check the word range, class name, and goal.';

    return text.length<190?text:'The request could not be completed. Please try again.';

  };

  function toast(text){$('toast').textContent=text;$('toast').classList.add('show');clearTimeout(toastTimer);toastTimer=setTimeout(()=>$('toast').classList.remove('show'),3500);}

  function banner(text){$('cloud-banner').textContent=text;$('cloud-banner').hidden=!text;}

  async function rpc(name,args={}){const {data:result,error}=await client.rpc(name,args);if(error)throw error;return result;}

  async function busy(form,task){if(form.dataset.busy==='true')return;form.dataset.busy='true';const button=form.querySelector('button[type="submit"]')||document.querySelector(`button[form="${form.id}"][type="submit"]`);const error=form.querySelector('[data-error]');if(error)error.hidden=true;if(button)button.disabled=true;try{await task();}catch(e){if(error){error.textContent=errorText(e);error.hidden=false;}else toast(errorText(e));}finally{form.dataset.busy='false';if(button)button.disabled=false;}}

  function closeDialog(){$('dialog').close();practice=null;}

  function dialog(title,body,footer=''){$('dialog').innerHTML=`<div class="dialog-header"><h2 id="dialog-title">${esc(title)}</h2><button class="icon-button" data-action="close" aria-label="Close dialog">${icon('close')}</button></div>${body}${footer?`<div class="dialog-footer">${footer}</div>`:''}`;if(!$('dialog').open)$('dialog').showModal();}

  const authRedirect = mode => new URL(mode==='recovery'?'./?auth=recovery':'./',location.href).href;
  function showAuth(message=''){
    generation++;data=null;session=null;practice=null;$('dialog').close();$('main').innerHTML='';$('workspace').hidden=true;$('auth-screen').hidden=false;
    const joining=new URLSearchParams(location.search).has('join'),signup=authMode==='signup',reset=authMode==='reset',forgot=authMode==='forgot',confirm=authMode==='confirm';
    const title=reset?'Choose a new password.':forgot?'A fresh start.':confirm?'Check your email.':signup?'A shared place to grow.':'Welcome back.';
    const description=reset?'Use at least 10 characters.':forgot?'Enter the email you use for Words Studio.':confirm?'Open the confirmation link to finish creating your account.':'One 570-word deck. A little stronger every day.';
    const emailField=`<label class="dialog-field">Email<input name="email" type="email" autocomplete="email" value="${esc(pendingEmail)}" required></label>`;
    const passwordField=`<label class="dialog-field">${reset?'New password':'Password'}<input name="password" type="password" autocomplete="${signup||reset?'new-password':'current-password'}" minlength="10" required>${signup||reset?'<small>At least 10 characters.</small>':''}</label>`;
    $('auth-screen').innerHTML=`<div class="auth-card"><a class="brand" href="./"><span class="brand-symbol">${icon('book')}</span><span>Words<span class="brand-light">Studio</span><small>CLASSROOM</small></span></a><h1>${title}</h1><p>${description}</p>${!reset&&!forgot&&!confirm?`<div class="auth-tabs"><button data-auth-mode="login" class="${signup?'':'active'}">Sign in</button><button data-auth-mode="signup" class="${signup?'active':''}">Create account</button></div>`:''}<form id="auth-form">${signup?'<label class="dialog-field">Your name<input name="name" autocomplete="name" maxlength="80" required></label>':''}${reset?'':emailField}${forgot||confirm?'':passwordField}${reset?'<label class="dialog-field">Confirm new password<input name="repeat" type="password" autocomplete="new-password" minlength="10" required></label>':''}${signup?`<label class="dialog-field">I am a<select name="role"><option value="teacher" ${joining?'':'selected'}>Teacher</option><option value="student" ${joining?'selected':''}>Student</option></select></label>`:''}<p class="form-error" data-error hidden></p>${message?`<p class="form-message" role="status">${esc(message)}</p>`:''}<button type="submit" class="button primary full-button">${reset?'Save new password':forgot?'Send reset link':confirm?'Resend confirmation':signup?'Create account':'Sign in'}</button></form><p class="auth-note">${!signup&&!reset&&!forgot&&!confirm?'<button class="text-link" data-auth-mode="forgot">Forgot password?</button><br><button class="text-link" data-auth-mode="confirm">Resend confirmation email</button><br>':''}${reset||forgot||confirm?'<button class="text-link" data-auth-mode="login">Back to sign in</button>':'Students join with a class code from their teacher.<br><a href="../teacher-preview/">Explore the design demo</a>'}</p></div>`;
  }
  async function submitAuth(fields){
    if(authMode==='reset'){
      if(!recoveryReady)throw Error('Open a valid password-reset link from your email first.');
      const password=String(fields.get('password'));
      if(password!==fields.get('repeat'))throw Error('The passwords do not match.');
      const result=await client.auth.updateUser({password});if(result.error)throw result.error;
      recoveryReady=false;authMode='login';await client.auth.signOut({scope:'global'});history.replaceState(null,'',new URL('./',location.href));showAuth('Password updated. Sign in with your new password.');return;
    }
    const email=String(fields.get('email')).trim();pendingEmail=email;
    if(authMode==='forgot'||authMode==='confirm'){
      if(!window.WORDS_STUDIO_CONFIG.emailDeliveryReady)throw Error('Email delivery is not connected yet. Please ask your teacher for help.');
      const result=authMode==='forgot'?await client.auth.resetPasswordForEmail(email,{redirectTo:authRedirect('recovery')}):await client.auth.resend({type:'signup',email,options:{emailRedirectTo:authRedirect('confirm')}});
      if(result.error)throw result.error;
      showAuth('If this address is eligible, an email is on its way. Check your inbox and spam folder.');return;
    }
    const password=String(fields.get('password'));
    try{const code=new URLSearchParams(location.search).get('join');if(code)sessionStorage.setItem('ws-pending-join',code);}catch{}
    const result=authMode==='signup'?await client.auth.signUp({email,password,options:{data:{display_name:String(fields.get('name')).trim(),role:String(fields.get('role'))},emailRedirectTo:authRedirect('confirm')}}):await client.auth.signInWithPassword({email,password});
    if(result.error)throw result.error;
    if(!result.data.session){authMode='confirm';showAuth('Check your email to confirm your account, then sign in.');return;}
    await openWorkspace();
  }
  async function openWorkspace(classId){

    const stamp=++generation;

    $('main').inert=true;$('class-select').disabled=true;$('cloud-status').textContent='Loading your classroom…';

    try{

      const current=(await client.auth.getSession()).data.session;

      if(stamp!==generation)return;

      if(!current){showAuth();return;}

      session=current;

      let selected=classId;

      if(!selected){try{selected=localStorage.getItem('ws-active-class-'+current.user.id)||null;}catch{}}

      let result;

      try{result=await rpc('ws_dashboard',{p_class_id:selected});}catch(error){if(selected)result=await rpc('ws_dashboard',{p_class_id:null});else throw error;}

      let join=new URLSearchParams(location.search).get('join');try{join=join||sessionStorage.getItem('ws-pending-join');}catch{}

      if(join&&result.profile.role==='student'){

        const joined=await rpc('ws_join_class',{p_code:join});result=await rpc('ws_dashboard',{p_class_id:joined.id});

        try{sessionStorage.removeItem('ws-pending-join');}catch{}const url=new URL(location.href);url.searchParams.delete('join');history.replaceState(null,'',url);

      }

      if(stamp!==generation||session?.user.id!==current.user.id)return;

      data=result;

      if(result.class){try{localStorage.setItem('ws-active-class-'+current.user.id,result.class.id);}catch{}}

      $('auth-screen').hidden=true;$('workspace').hidden=false;banner('');$('cloud-status').textContent='Saved in the cloud';render();

    }finally{

      if(stamp===generation){$('main').inert=false;$('class-select').disabled=false;}

    }

  }

  async function reloadWorkspace(){if(!session)return;try{await openWorkspace(data?.class?.id);}catch(e){banner(errorText(e));throw e;}}

  function heading(title,subtitle,actions=''){return `<div class="page-heading"><div><h1>${esc(title)}</h1><p>${esc(subtitle)}</p></div><div class="heading-actions">${actions}</div></div>`;}

  function empty(title,text,action=''){return `<section class="panel cloud-empty">${icon('book')}<h2>${esc(title)}</h2><p>${esc(text)}</p>${action}</section>`;}

  function metrics(){

    const students=data.students,n=students.length,learned=students.reduce((sum,s)=>sum+s.learned,0),attempts=students.reduce((sum,s)=>sum+s.attempts,0);

    const accuracy=attempts?Math.round(students.reduce((sum,s)=>sum+s.accuracy*s.attempts,0)/attempts):0;

    const items=teacher()?[['Average deck progress',`${n?Math.round(learned/n/570*100):0}%`,'Of the shared 570-word deck'],['Words learned',learned.toLocaleString(),'Across your class'],['Active this week',`${students.filter(s=>s.weekly>0).length} / ${n}`,'Students who practiced'],['Recall accuracy',`${accuracy}%`,'From saved practice reviews']]:[

      ['Words learned',`${ownStudent()?.learned||0} / 570`,'Remembered in two successful reviews'],['In practice',String(ownStudent()?.learning||0),'Words you are building confidence with'],['This week',`${ownStudent()?.weekly||0} / ${data.class.weekly_goal}`,'Different words practiced'],['Study streak',`${ownStudent()?.streak||0} ${ownStudent()?.streak===1?'day':'days'}`,'A little practice each day']];

    return `<div class="metrics-grid">${items.map(([label,value,note])=>`<article class="metric"><div class="metric-label">${label}</div><div class="metric-number">${value}</div><div class="metric-foot">${note}</div></article>`).join('')}</div>`;

  }

  function chart(){

    const series=Array.from({length:7},(_,i)=>{const date=new Date();date.setUTCDate(date.getUTCDate()-6+i);const day=localDay(date);return {date:day,value:Number(data.activity.find(d=>d.date===day)?.reviews||0)};});

    const max=Math.max(5,...series.map(s=>s.value)),total=series.reduce((sum,s)=>sum+s.value,0);

    return `<section class="panel"><div class="panel-head"><div><h2>Practice activity</h2><p class="panel-subtitle">${total} reviews saved in the last 7 days</p></div><span class="badge">Live class data</span></div><div class="cloud-chart">${series.map(s=>`<div class="cloud-bar"><strong>${s.value}</strong><span style="height:${Math.max(2,s.value/max*110)}px" title="${s.date}: ${s.value} reviews"></span><small>${new Date(s.date+'T12:00:00').toLocaleDateString('en-GB',{weekday:'short'})}</small></div>`).join('')}</div></section>`;

  }

  function assignmentFocus(){const a=activeAssignment();if(!a)return `<section class="panel"><div class="panel-head"><h2>Your class goal</h2></div><div class="next-step"><p>${teacher()?'Choose a small part of the 570-word deck for your class to practice.':'Your teacher has not set an assignment yet. You can explore all 570 words.'}</p><button class="button primary" data-action="${teacher()?'new-assignment':'practice'}">${teacher()?'Create an assignment':'Start practice'}</button></div></section>`;return `<section class="panel"><div class="panel-head"><h2>This week’s focus</h2><span class="badge blue">Active</span></div><div class="focus-content" style="padding-top:20px"><div class="assignment-label"><div class="book-cover">${icon('book')}</div><div><strong>${esc(a.title)}</strong><p>Words ${a.start}–${a.start+a.count-1} · ${a.count} words</p></div></div><div class="assignment-meta"><span>${teacher()?`${a.complete} of ${data.students.length} students completed`:'Two successful recalls move a word to Learned'}</span></div><div class="progress-track"><span style="width:${data.students.length?a.complete/data.students.length*100:0}%"></span></div><div class="assignment-footer"><span>Due ${fmt(a.due)}</span><button class="text-link" data-assignment="${a.id}">View assignment</button></div></div></section>`;}

  function roster(){const count=data.students.filter(attention).length;return `<section class="panel student-panel"><div class="panel-head"><div class="panel-title-group"><h2>Student progress</h2><span class="count-pill">${data.students.length} students</span></div></div><div class="table-toolbar"><div class="tab-group"><button class="filter-tab ${filter==='all'?'selected':''}" data-filter="all">All students<span class="number">${data.students.length}</span></button><button class="filter-tab ${filter==='attention'?'selected':''}" data-filter="attention">Needs attention<span class="number">${count}</span></button></div><label class="search-field">${icon('search')}<input id="student-search" type="search" value="${esc(search)}" placeholder="Search students…" aria-label="Search students"></label></div><div class="table-scroll"><table class="cloud-roster"><thead><tr><th>Student</th><th>Words learned</th><th>Weekly goal</th><th>Accuracy</th><th>Last practice</th><th>Status</th></tr></thead><tbody id="student-rows"></tbody></table></div><div class="table-footer"><span id="table-summary"></span><div class="pagination" id="pagination"></div></div></section>`;}

  function status(s){if(!s.attempts)return '<span class="status inactive">Not started</span>';if(s.daysAgo>=7)return '<span class="status attention">Inactive</span>';return `<span class="status ${attention(s)?'attention':''}">${attention(s)?'Needs practice':'On track'}</span>`;}

  function last(s){if(!s.last_at)return 'Not started';if(s.daysAgo===0)return 'Today';if(s.daysAgo===1)return 'Yesterday';return `${s.daysAgo} days ago`;}

  function rows(){if(!$('student-rows'))return;const all=data.students.filter(s=>(filter!=='attention'||attention(s))&&s.name.toLowerCase().includes(search.toLowerCase())).sort((a,b)=>b.learned-a.learned||a.name.localeCompare(b.name));const pages=Math.max(1,Math.ceil(all.length/8));page=Math.min(page,pages);const visible=all.slice((page-1)*8,page*8);$('student-rows').innerHTML=visible.map(s=>`<tr data-student="${s.id}" tabindex="0" aria-label="View ${esc(s.name)}"><td><div class="student-name">${avatar(s)}<div><strong>${esc(s.name)}</strong><small>${s.learning} words in practice</small></div></div></td><td><div class="table-progress"><div class="nums">${s.learned}<span>/ 570</span></div><div class="progress-track"><span style="width:${s.learned/570*100}%"></span></div></div></td><td>${s.weekly} / ${data.class.weekly_goal}</td><td>${s.attempts?s.accuracy+'%':'—'}</td><td>${last(s)}</td><td>${status(s)}</td></tr>`).join('')||`<tr><td colspan="6" class="empty-table">${data.students.length?'No students match this filter.':'Your students will appear here after joining with your class code.'}</td></tr>`;$('table-summary').textContent=`${all.length} students`;$('pagination').innerHTML=Array.from({length:pages},(_,i)=>`<button data-page="${i+1}" class="${page===i+1?'active':''}">${i+1}</button>`).join('');}

  function trouble(){const words=data.troubleWords||[];return `<section class="panel" style="margin-top:22px"><div class="panel-head"><h2>Words to revisit</h2></div>${words.length?`<div class="trouble-words">${words.map(w=>`<button class="word-chip" data-word="${w.word_index}">${esc(deck[w.word_index-1]?.word)}<span>${w.missed}% missed</span></button>`).join('')}</div>`:'<p class="empty-small">Words that need another look will appear after students start practicing.</p>'}</section>`;}

  function assignments(){return `${heading(teacher()?'Small goals. Steady progress.':'Your class assignments','Every assignment uses the same 570-word Academic Word List.',teacher()?'<button class="button primary" data-action="new-assignment">New assignment</button>':'')}<div class="assignment-list">${data.assignments.map(a=>`<article class="panel assignment-card"><div class="book-cover">${icon('book')}</div><div class="assignment-summary"><span class="badge ${a.type==='Active'?'blue':''}">${a.type}</span><h2>${esc(a.title)}</h2><p>Words ${a.start}–${a.start+a.count-1} · Due ${fmt(a.due)}</p></div>${teacher()?`<div class="assignment-completion"><p>${a.complete} of ${data.students.length} completed</p><div class="progress-track"><span style="width:${data.students.length?a.complete/data.students.length*100:0}%"></span></div></div>`:''}<button class="button" data-assignment="${a.id}">View words</button></article>`).join('')||empty('A shared goal starts here.',teacher()?'Create your first assignment for this class.':'Your teacher’s assignments will appear here.')}</div>`;}

  function deckView(){return `${heading('The words you’ll grow with.','The complete Academic Word List, with dictionary examples.')}<div class="deck-controls"><label class="search-field">${icon('search')}<input id="word-search" type="search" value="${esc(wordSearch)}" placeholder="Find a word or definition…" aria-label="Search word deck"></label><span class="deck-count" id="word-count"></span></div><div class="word-grid" id="word-grid"></div><div class="load-more"><button class="button" data-action="more-words" id="more-words">Show more words</button></div>`;}

  function words(){if(!$('word-grid'))return;const list=deck.map((w,i)=>({...w,index:i+1})).filter(w=>(w.word+' '+w.hint).toLowerCase().includes(wordSearch.toLowerCase()));$('word-count').textContent=`${list.length} words`;$('word-grid').innerHTML=list.slice(0,wordLimit).map(w=>`<button class="word-card" data-word="${w.index}"><div class="word-card-top"><h3>${esc(w.word)}</h3><span class="badge">${w.index} / 570</span></div><p>${esc(w.hint)}</p></button>`).join('')||'<p class="empty-small">No words match your search.</p>';$('more-words').hidden=list.length<=wordLimit;}

  function onboarding(){return `<section class="onboarding"><h1>${teacher()?'Make room for your class.':'Your next chapter starts here.'}</h1><p>${teacher()?'Create a class, then share its joining code with your students.':'Enter the class code your teacher shared with you.'}</p><form class="panel" id="onboarding-form">${teacher()?'<label class="dialog-field">Class name<input name="name" maxlength="60" minlength="2" placeholder="e.g. English B2" required></label><label class="dialog-field">Weekly word goal<input name="goal" type="number" min="5" max="100" value="35" required></label>':'<label class="dialog-field">Class code<input name="code" autocomplete="off" placeholder="Your teacher’s class code" maxlength="20" required></label>'}<p class="form-error" data-error hidden></p><button class="button primary" type="submit">${teacher()?'Create class':'Join class'}</button></form></section>`;}

  function render(){

    if(!data)return;$('brand-symbol').innerHTML=icon('book');$('deck-symbol').innerHTML=icon('book');$('mobile-menu').innerHTML=icon('menu');

    $('class-select').innerHTML=data.classes.map(c=>`<option value="${c.id}" ${c.id===data.class?.id?'selected':''}>${esc(c.name)}</option>`).join('')||'<option>No class yet</option>';

    $('class-add').textContent=teacher()?'Create another class':'Join another class';$('nav-label').textContent=teacher()?'TEACHING':'LEARNING';

    const links=teacher()?[['overview','grid','Overview'],['students','users','Students'],['assignments','calendar','Assignments'],['deck','book','Word deck'],['reports','chart','Reports']]:[['overview','book','My learning'],['assignments','calendar','Assignments'],['deck','book','Word deck']];

    if(!links.some(l=>l[0]===view))view='overview';

    $('navigation').innerHTML=links.map(([key,image,label])=>`<a href="#${key}" data-go="${key}" class="${view===key?'active':''}">${icon(image)}${label}${key==='students'?`<span class="nav-count">${data.students.length}</span>`:key==='deck'?'<span class="nav-count">570</span>':''}</a>`).join('');

    $('account-button').innerHTML=`${avatar(data.profile)}<span><strong>${esc(data.profile.name)}</strong><small>${teacher()?'Teacher':'Student'}</small></span>`;$('breadcrumb-class').textContent=data.class?.name||'Your classroom';$('breadcrumb-page').textContent=links.find(l=>l[0]===view)?.[2]||'Overview';

    if(!data.class){$('main').innerHTML=onboarding();return;}

    let content;

    if(view==='deck')content=deckView();else if(view==='assignments')content=assignments();else if(view==='students')content=`${heading('Every learner, in focus.','Individual progress through the same 570-word deck.','<button class="button primary" data-action="invite">Invite students</button>')}${roster()}`;else if(view==='reports')content=`${heading('Look beyond the numbers.','Practice habits and words that need more attention.','<button class="button" data-action="export">Export report</button>')}${metrics()}${chart()}${trouble()}`;

    else if(teacher())content=`${heading('A clear view of your class.',`${data.class.name} · Academic Word List · 570 words`,'<button class="button" data-action="export">Export report</button><button class="button primary" data-action="invite">Invite students</button>')}${metrics()}<div class="middle-grid">${chart()}${assignmentFocus()}</div>${roster()}${trouble()}`;

    else{const student=ownStudent();content=`${heading(`A few words closer, ${data.profile.name.split(' ')[0]}.`,`${data.class.name} · Your progress is saved across devices.`)}<section class="student-hero"><div><span class="section-label">YOUR WEEKLY GOAL</span><h2>${student.weekly>=data.class.weekly_goal?'Your weekly goal, complete.':`${data.class.weekly_goal-student.weekly} more words. You’ve got this.`}</h2><p>A word moves to Learned after two successful recalls.</p><button class="button primary" data-action="practice">Continue practice</button></div><div class="goal-ring" style="--angle:${Math.min(100,student.weekly/data.class.weekly_goal*100)*3.6}deg"><div><strong>${student.weekly} / ${data.class.weekly_goal}</strong><small>words this week</small></div></div></section>${metrics()}<div class="student-two-cols">${assignmentFocus()}${chart()}</div>${trouble()}`;}

    $('main').innerHTML=content;rows();words();

  }

  function navigate(next){view=next;page=1;$('sidebar').classList.remove('open');$('modal-backdrop').hidden=true;$('mobile-menu').setAttribute('aria-expanded','false');render();window.scrollTo({top:0,behavior:'instant'});}

  function invite(){dialog('Bring your class together',`<div class="dialog-body"><p>Share this code with your students. They create a student account, then join your class.</p><div class="join-code">${esc(data.class.join_code)}</div><p class="info-note">Students see their own progress. You see the results for this class.</p></div>`,'<button class="button" data-action="copy-code">Copy code</button><button class="button primary" data-action="copy-invite">Copy joining link</button>');}

  function classForm(existing=false){dialog(existing?'Class settings':teacher()?'Create a class':'Join a class',`<form class="dialog-body" id="class-form" data-existing="${existing}">${teacher()?`<label class="dialog-field">Class name<input name="name" maxlength="60" minlength="2" value="${existing?esc(data.class.name):''}" required></label><label class="dialog-field">Weekly word goal<input name="goal" type="number" min="5" max="100" value="${existing?data.class.weekly_goal:35}" required></label>`:'<label class="dialog-field">Class code<input name="code" maxlength="20" required></label>'}<p class="form-error" data-error hidden></p></form>`,`<button class="button" data-action="close">Cancel</button><button class="button primary" type="submit" form="class-form">${existing?'Save changes':teacher()?'Create class':'Join class'}</button>`);}

  function assignmentForm(){dialog('Set a small, achievable goal',`<form class="dialog-body" id="assignment-form"><label class="dialog-field">Assignment name<input name="title" maxlength="80" required></label><div class="dialog-row"><label class="dialog-field">Starting word<input name="start" type="number" min="1" max="570" value="1" required></label><label class="dialog-field">Number of words<input name="count" type="number" min="1" max="570" value="35" required></label></div><label class="dialog-field">Due date<input name="due" type="date" value="${nextWeek()}" required></label><p class="form-error" data-error hidden></p></form>`,'<button class="button" data-action="close">Cancel</button><button class="button primary" type="submit" form="assignment-form">Create assignment</button>');}

  function showAssignment(id){const a=data.assignments.find(a=>a.id===id);if(!a)return;dialog(a.title,`<div class="dialog-body"><p>Words ${a.start}–${a.start+a.count-1} · Due ${fmt(a.due)}</p><div class="trouble-words" style="padding:20px 0">${deck.slice(a.start-1,a.start+a.count-1).map((w,i)=>`<button class="word-chip" data-word="${a.start+i}">${esc(w.word)}</button>`).join('')}</div></div>`,teacher()?'<button class="button primary" data-action="close">Done</button>':`<button class="button primary" data-practice-assignment="${a.id}">Practice words</button>`);}

  function showWord(index){const word=deck[index-1];if(!word)return;const example=word.definition_data?.meanings.flatMap(m=>m.definitions||[]).find(d=>d.example)?.example;dialog('Academic Word List',`<div class="dialog-body"><span class="badge blue">Word ${index} of 570</span><h3 class="word-detail-heading">${esc(word.word)}</h3><p class="phonetic">${esc(word.phonetic||'')}</p><p class="word-definition">${esc(word.hint)}</p>${example?`<blockquote class="example-sentence">${esc(example)}</blockquote>`:''}<a class="source-link" href="${esc(word.dictionary_url||'https://dictionaryapi.dev/')}" target="_blank" rel="noopener">Dictionary source</a></div>`,'<button class="button primary" data-action="close">Done</button>');}

  function showStudent(id){const s=data.students.find(s=>s.id===id);if(!s)return;dialog('Student progress',`<div class="dialog-body"><div class="student-detail-top">${avatar(s)}<div><h3>${esc(s.name)}</h3><p>${esc(data.class.name)} · ${last(s)}</p></div></div><div class="detail-metrics"><div><strong>${s.learned} / 570</strong><span>Learned</span></div><div><strong>${s.learning}</strong><span>In practice</span></div><div><strong>${s.attempts?s.accuracy+'%':'—'}</strong><span>Recall accuracy</span></div></div><div class="stacked-track"><span class="learned" style="width:${s.learned/570*100}%"></span><span class="learning" style="width:${s.learning/570*100}%"></span></div><div class="live-summary"><span><strong>${s.weekly}</strong> words practiced this week</span><span><strong>${s.streak}</strong> day streak</span></div><p class="info-note">Learned words have been remembered in two successful reviews. Accuracy is based on the student’s practice responses.</p></div>`,'<button class="button primary" data-action="close">Done</button>');}

  function startPractice(assignmentId){if(teacher())return;const progress=new Map(data.wordProgress.map(p=>[p.word_index,p]));const assignment=data.assignments.find(a=>a.id===assignmentId)||activeAssignment();const start=assignment?.start||1,count=assignment?.count||570;const indices=Array.from({length:count},(_,i)=>start+i);const due=indices.filter(i=>progress.has(i)&&Date.parse(progress.get(i).due_at)<=Date.now()).sort((a,b)=>Date.parse(progress.get(a).due_at)-Date.parse(progress.get(b).due_at));const unseen=indices.filter(i=>!progress.has(i));const future=indices.filter(i=>progress.has(i)&&!due.includes(i));const queue=[...due,...unseen,...future].slice(0,5);practice={queue,position:0,revealed:false,pending:null};renderPractice();}

  function renderPractice(){if(!practice)return;if(practice.position>=practice.queue.length){dialog('A little stronger already',`<div class="practice-card"><h3 style="font-size:1.5rem">A good habit, one session at a time.</h3><p class="info-note">${practice.queue.length} reviews saved to your class.<br>Your teacher can see your updated progress.</p></div>`,'<button class="button primary" data-action="close">Finish session</button>');return;}const index=practice.queue[practice.position],word=deck[index-1],example=word.definition_data?.meanings.flatMap(m=>m.definitions||[]).find(d=>d.example)?.example;dialog('A short practice session',`<div class="practice-card"><span class="practice-counter">Word ${practice.position+1} of ${practice.queue.length}</span><h3 class="word-detail-heading">${esc(word.word)}</h3>${practice.revealed?`<p class="word-definition">${esc(word.hint)}</p>${example?`<blockquote class="example-sentence">${esc(example)}</blockquote>`:''}<p class="form-error" id="practice-error" hidden></p><div class="practice-buttons"><button class="button" data-review="again">Review again</button><button class="button primary" data-review="remembered">Remembered</button></div>`:`<p class="phonetic">${esc(word.phonetic||'')}</p><div class="practice-buttons"><button class="button primary" data-action="reveal">Show meaning</button></div>`}</div>`);}

  async function recordReview(answer){if(!practice?.revealed)return;const current=practice,owner=session?.user.id;const controls=$('dialog').querySelectorAll('[data-review]');controls.forEach(b=>b.disabled=true);try{const index=current.queue[current.position];if(!current.pending)current.pending={id:crypto.randomUUID(),answer};const event=current.pending;await rpc('ws_review',{p_class_id:data.class.id,p_word_index:index,p_answer:event.answer,p_event_id:event.id});await reloadWorkspace();if(session?.user.id!==owner||practice!==current)return;current.position++;current.revealed=false;current.pending=null;renderPractice();}catch(error){const el=$('practice-error');if(el){el.textContent=errorText(error)+' Your answer will be retried without counting it twice.';el.hidden=false;}controls.forEach(b=>b.disabled=false);}}

  function account(){dialog('Your account',`<div class="dialog-body"><h3>${esc(data.profile.name)}</h3><p class="info-note">${esc(session.user.email)} · ${teacher()?'Teacher':'Student'}</p><form id="password-form"><label class="dialog-field">Current password<input name="current" type="password" autocomplete="current-password" required></label><label class="dialog-field">New password<input name="password" type="password" autocomplete="new-password" minlength="10" required></label><p class="form-error" data-error hidden></p><button class="button" type="submit">Change password</button></form></div>`,`${teacher()&&data.class?'<button class="button" data-action="settings">Class settings</button>':''}<button class="button primary" data-action="close">Done</button>`);}

  function exportReport(){const rows=[['Student','Learned / 570','In practice','Weekly words','Weekly goal','Recall accuracy','Last practice'],...data.students.map(s=>[s.name,s.learned,s.learning,s.weekly,data.class.weekly_goal,s.accuracy+'%',last(s)])];const text=rows.map(row=>row.map(value=>{let cell=String(value);if(/^[=+\-@\t\r]/.test(cell))cell="'"+cell;return '"'+cell.replace(/"/g,'""')+'"';}).join(',')).join('\r\n');const url=URL.createObjectURL(new Blob([text],{type:'text/csv;charset=utf-8;'}));const a=document.createElement('a');a.href=url;a.download='words-studio-class-report.csv';a.click();setTimeout(()=>URL.revokeObjectURL(url),1000);}

  document.addEventListener('click',async event=>{

    const target=event.target.closest('button,a,tr[data-student]');if(!target)return;

    if(target.dataset.authMode){pendingEmail=$('auth-form')?.elements.email?.value||pendingEmail;authMode=target.dataset.authMode;showAuth();return;}

    if(target.dataset.go){event.preventDefault();history.replaceState(null,'','#'+target.dataset.go);navigate(target.dataset.go);return;}

    if(target.dataset.student){showStudent(target.dataset.student);return;}

    if(target.dataset.word){showWord(Number(target.dataset.word));return;}

    if(target.dataset.practiceAssignment){startPractice(target.dataset.practiceAssignment);return;}

    if(target.dataset.assignment){showAssignment(target.dataset.assignment);return;}

    if(target.dataset.filter){filter=target.dataset.filter;page=1;render();return;}

    if(target.dataset.page){page=Number(target.dataset.page);rows();return;}

    if(target.dataset.review){await recordReview(target.dataset.review);return;}

    if(target.id==='mobile-menu'){const open=$('sidebar').classList.toggle('open');$('modal-backdrop').hidden=!open;target.setAttribute('aria-expanded',String(open));return;}

    if(target.id==='class-add'){classForm();return;}

    if(target.id==='account-button'){account();return;}

    if(target.id==='refresh-button'){target.disabled=true;try{await reloadWorkspace();}catch{}finally{target.disabled=false;}return;}

    if(target.id==='logout-button'){authMode='login';await client.auth.signOut({scope:'local'});showAuth();return;}

    switch(target.dataset.action){

      case 'close':closeDialog();break;

      case 'invite':invite();break;

      case 'settings':classForm(true);break;

      case 'new-assignment':assignmentForm();break;

      case 'more-words':wordLimit+=18;words();break;

      case 'practice':startPractice();break;

      case 'reveal':if(practice){practice.revealed=true;renderPractice();}break;

      case 'export':exportReport();break;

      case 'copy-code':case 'copy-invite':{const text=target.dataset.action==='copy-code'?data.class.join_code:new URL('./?join='+data.class.join_code,location.href).href;try{await navigator.clipboard.writeText(text);toast('Copied to clipboard');}catch{toast('Select and copy the class code shown above.');}break;}

    }

  });

  document.addEventListener('input',event=>{if(event.target.id==='student-search'){search=event.target.value;page=1;rows();}if(event.target.id==='word-search'){wordSearch=event.target.value;wordLimit=18;words();}});

  document.addEventListener('change',async event=>{if(event.target.id==='class-select'){view='overview';search='';filter='all';try{await openWorkspace(event.target.value);}catch(e){banner(errorText(e));}}});

  document.addEventListener('submit',async event=>{

    const form=event.target;event.preventDefault();const fields=new FormData(form);

    if(form.id==='auth-form')await busy(form,()=>submitAuth(fields));
    if(form.id==='onboarding-form'||form.id==='class-form')await busy(form,async()=>{const existing=form.dataset.existing==='true';const result=teacher()?await rpc(existing?'ws_update_class':'ws_create_class',{...(existing?{p_class_id:data.class.id}:{}),p_name:String(fields.get('name')).trim(),p_goal:Number(fields.get('goal'))}):await rpc('ws_join_class',{p_code:String(fields.get('code'))});closeDialog();view='overview';await openWorkspace(result.id);});

    if(form.id==='assignment-form')await busy(form,async()=>{const start=Number(fields.get('start')),count=Number(fields.get('count'));if(start+count-1>570)throw Error('This range goes beyond word 570.');await rpc('ws_create_assignment',{p_class_id:data.class.id,p_title:String(fields.get('title')).trim(),p_start:start,p_count:count,p_due:fields.get('due')});closeDialog();view='assignments';await reloadWorkspace();});

    if(form.id==='password-form')await busy(form,async()=>{const login=await client.auth.signInWithPassword({email:session.user.email,password:String(fields.get('current'))});if(login.error)throw login.error;const updated=await client.auth.updateUser({password:String(fields.get('password'))});if(updated.error)throw updated.error;closeDialog();toast('Password updated');});

  });

  document.addEventListener('keydown',event=>{const row=event.target.closest('tr[data-student]');if(row&&['Enter',' '].includes(event.key)){event.preventDefault();showStudent(row.dataset.student);}if(event.key==='Escape'){$('sidebar').classList.remove('open');$('modal-backdrop').hidden=true;}});

  $('modal-backdrop').onclick=()=>{$('sidebar').classList.remove('open');$('modal-backdrop').hidden=true;};

  window.addEventListener('hashchange',()=>{if(data)navigate(location.hash.slice(1)||'overview');});

  setInterval(()=>{if(session&&data?.class&&!document.hidden&&!$('dialog').open&&!['INPUT','SELECT','TEXTAREA'].includes(document.activeElement?.tagName))reloadWorkspace().catch(()=>{});},20000);

  (async()=>{

    try{

      const config=window.WORDS_STUDIO_CONFIG;if(!config?.url||!config?.publishableKey||!window.supabase)throw Error('Classroom setup is incomplete. Please try again later.');

      const fragment=new URLSearchParams(location.hash.slice(1));
      const recoveryRequested=fragment.get('type')==='recovery'||new URLSearchParams(location.search).get('auth')==='recovery';
      const linkError=fragment.get('error_description')||new URLSearchParams(location.search).get('error_description');
      let recoveryEvent=false,initialized=false;
      client=window.supabase.createClient(config.url,config.publishableKey,{auth:{storageKey:'words-studio-classroom-auth',persistSession:true,autoRefreshToken:true,detectSessionInUrl:true}});
      client.auth.onAuthStateChange((event,next)=>{
        if(event==='PASSWORD_RECOVERY'){recoveryEvent=true;recoveryReady=!!next;authMode='reset';if(initialized)setTimeout(()=>showAuth(),0);}
        else if(event==='SIGNED_OUT')setTimeout(()=>{if(!$('workspace').hidden)showAuth();},0);
        else if(event==='SIGNED_IN'&&initialized&&!session&&next&&authMode!=='reset')setTimeout(()=>{if(!session&&authMode!=='reset')openWorkspace().catch(e=>{showAuth();const el=$('auth-form [data-error]');el.textContent=errorText(e);el.hidden=false;});},0);
      });
      const response=await fetch('./academic_words.json');if(!response.ok)throw Error('The word deck could not load. Refresh to try again.');deck=await response.json();if(deck.length!==570)throw Error('The word deck is incomplete.');
      const current=(await client.auth.getSession()).data.session;initialized=true;
      if(linkError){history.replaceState(null,'',new URL('./',location.href));authMode='forgot';showAuth();const el=$('auth-form [data-error]');el.textContent='This email link is expired or invalid. Request a new link below.';el.hidden=false;}
      else if(recoveryRequested||recoveryEvent){recoveryReady=!!current;authMode=current?'reset':'forgot';showAuth(current?'':'Open a valid reset link from your email, or request a new one.');}
      else{view=location.hash.slice(1)||'overview';if(current)await openWorkspace();else showAuth();}
    }catch(error){showAuth();const el=$('auth-form [data-error]');el.textContent=errorText(error);el.hidden=false;}

  })();

})();
