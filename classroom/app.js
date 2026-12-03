/* Live Supabase classroom: account access, teacher management, and private study progress. */

(() => {

  'use strict';

  const $ = id => document.getElementById(id);

  const esc = value => String(value ?? '').replace(/[&<>"']/g,c=>({'&':'&amp;','<':'&lt;','>':'&gt;','"':'&quot;',"'":'&#39;'}[c]));

  const paths={book:'<path d="M12 6c-3-2-6-2-9-1v14c3-1 6-1 9 1 3-2 6-2 9-1V5c-3-1-6-1-9 1ZM12 6v14"/>',grid:'<rect x="3" y="3" width="7" height="7" rx="1"/><rect x="14" y="3" width="7" height="7" rx="1"/><rect x="3" y="14" width="7" height="7" rx="1"/><rect x="14" y="14" width="7" height="7" rx="1"/>',users:'<circle cx="9" cy="8" r="3"/><path d="M3 21v-3a6 6 0 0 1 12 0v3M16 5a3 3 0 0 1 0 6m2 3a5 5 0 0 1 3 5v2"/>',calendar:'<rect x="3" y="5" width="18" height="16" rx="2"/><path d="M7 3v4m10-4v4M3 11h18"/>',chart:'<path d="M4 3v17h17M8 15v-4m5 4V7m5 8v-8"/>',plus:'<path d="M12 5v14M5 12h14"/>',close:'<path d="m6 6 12 12M6 18 18 6"/>',menu:'<path d="M4 6h16M4 12h16M4 18h16"/>',check:'<path d="m5 12 4 4L19 6"/>',search:'<circle cx="10" cy="10" r="6"/><path d="m15 15 5 5"/>',copy:'<rect x="8" y="8" width="12" height="12" rx="2"/><path d="M15 4H5a1 1 0 0 0-1 1v10"/>',download:'<path d="M12 3v11m-4-4 4 4 4-4M4 16v4h16v-4"/>',clock:'<circle cx="12" cy="12" r="9"/><path d="M12 7v5l3 2"/>',flag:'<path d="M5 21V3c5-3 9 3 14 0v11c-5 3-9-3-14 0"/>'};

  const icon = name => `<svg viewBox="0 0 24 24" aria-hidden="true">${paths[name]||paths.book}</svg>`;

  const initials = name => String(name||'Learner').trim().split(/\s+/).slice(0,2).map(part=>Array.from(part)[0]||'').join('').toUpperCase()||'L';

  const avatar = student => `<span class="avatar">${esc(initials(student.name))}</span>`;

  const fmt = date => date ? new Date(date+'T12:00:00').toLocaleDateString('en-GB',{day:'numeric',month:'short',...(String(date).slice(0,4)!==schoolDay().slice(0,4)?{year:'numeric'}:{})}) : 'No deadline';

  const localDay = date => new Intl.DateTimeFormat('en-CA',{timeZone:'Europe/Berlin',year:'numeric',month:'2-digit',day:'2-digit'}).format(date);

  const schoolDay = (offset=0) => {const date=new Date(localDay(new Date())+'T12:00:00Z');date.setUTCDate(date.getUTCDate()+offset);return date.toISOString().slice(0,10);};
  const nextWeek = () => schoolDay(7);

  let client,session=null,data=null,deck=[],view='overview',filter='all',search='',page=1,wordSearch='',wordLimit=18,practice=null,generation=0,authMode='login',pendingEmail='',recoveryReady=false;

  let toastTimer,wordFilter='all',assignmentArchived=false,assignmentFilter='all',preferredSessionSize=null,preferredPracticeMode=null,rosterSort='name',studentWordDetails=null,dialogOpener=null,deletingAccount=false;
  let reloadPending=null,studyNeedsRefresh=false,practiceRefreshPending=null;
  let dialogVersion=0,assignmentProgressDetails=null;
  const reportPreferences=new Map();
  let assignmentSearch='',assignmentSort='due';

  const isDemo = () => window.WORDS_STUDIO_CONFIG?.demo===true;
  const teacher = () => data?.profile.role==='teacher';

  const ownStudent = () => data?.students.find(s=>s.id===session?.user.id);

  const attention = s => s.attempts>0&&(s.accuracy<75||s.daysAgo>=7);

  const activeAssignment = () => window.WordsStudy.currentAssignment(data?.assignments||[]);
  const assignmentLabel = assignment => window.WordsStudy.assignmentStatus(assignment);
  const assignmentBadge = assignment => `<span class="badge ${assignment.type==='Active'?'blue':assignment.type==='Completed'?'green':assignment.type==='Closed'||assignment.type==='Overdue'?'overdue':''}">${esc(assignmentLabel(assignment))}</span>`;
  const assignmentLearned = assignment => data.wordProgress.filter(word=>word.status==='learned'&&word.word_index>=assignment.start&&word.word_index<assignment.start+assignment.count).length;

  const errorText = error => {

    const text=error?.message||String(error||'');

    if(/fetch|network|timeout/i.test(text))return 'Could not reach the cloud. Check your connection and try again.';

    if(/Invalid login credentials/i.test(text))return 'The email or password is incorrect.';

    if(/check constraint|value too long|out of range/i.test(text))return 'Check the word range, class name, and goal.';

    return text.length<190?text:'The request could not be completed. Please try again.';

  };

  function toast(text){$('toast').textContent=text;$('toast').classList.add('show');clearTimeout(toastTimer);toastTimer=setTimeout(()=>$('toast').classList.remove('show'),3500);}

  function banner(text){$('cloud-banner').textContent=text;$('cloud-banner').hidden=!text;}

  function authError(text){
    const form=$('auth-form');if(!form)return;
    let error=form.querySelector('[data-error]');
    if(!error){error=document.createElement('p');error.className='form-error';error.dataset.error='';error.setAttribute('role','alert');form.prepend(error);}
    error.textContent=text;error.hidden=false;
  }

  let pendingClassDraft=null;
  function requestSignIn(message='Your sign-in expired. Please sign in again to continue.'){
    const form=$('onboarding-form')||$('class-form');
    if(session?.user.id&&form?.elements.name){
      pendingClassDraft={owner:session.user.id,id:form.dataset.writeId,name:form.elements.name.value,goal:form.elements.goal.value,existing:form.dataset.existing==='true'};
    }
    pendingEmail=session?.user.email||pendingEmail;authMode='login';showAuth(message);
    return Error(message);
  }
  async function activeSession(owner=session?.user.id){
    const {data:current,error}=await client.auth.getSession();
    if(error){if(error.status===400||error.status===401)throw requestSignIn();throw error;}
    if(!current?.session)throw requestSignIn();
    if(owner&&current.session.user.id!==owner)throw requestSignIn('Your signed-in account changed. Please sign in again to continue.');
    return current.session;
  }
  async function rpc(name,args={}){
    const owner=session?.user.id;
    if(!isDemo())await activeSession(owner);
    let response=await client.rpc(name,args);
    // A rejected request has not run the write, so retry once with renewed access.
    if(!isDemo()&&response.status===401){
      const {data:fresh,error}=await client.auth.refreshSession();
      if(error&&error.status!==400&&error.status!==401)throw error;
      if(error||!fresh?.session||owner&&fresh.session.user.id!==owner)throw requestSignIn();
      response=await client.rpc(name,args);
      if(response.status===401)throw requestSignIn();
    }
    if(response.error)throw response.error;return response.data;
  }
  function restoreClassDraft(){
    const draft=pendingClassDraft;pendingClassDraft=null;
    if(!draft||draft.owner!==session?.user.id||!teacher())return;
    let form=$('onboarding-form');
    if(!form){
      if(draft.existing&&data.class?.id!==draft.id)return;
      classForm(draft.existing);form=$('class-form');
    }
    form.dataset.writeId=draft.id;form.elements.name.value=draft.name;form.elements.goal.value=draft.goal;
    form.elements.name.focus({preventScroll:true});
  }

  async function busy(form,task){if(form.dataset.busy==='true')return;form.dataset.busy='true';const button=form.querySelector('button[type="submit"]')||document.querySelector(`button[form="${form.id}"][type="submit"]`);const error=form.querySelector('[data-error]');if(error)error.hidden=true;if(button)button.disabled=true;try{await task();}catch(e){if(error){error.textContent=errorText(e);error.hidden=false;}else toast(errorText(e));}finally{form.dataset.busy='false';if(button)button.disabled=false;}}

  function closeDialog(){if(practice?.saving)return;window.speechSynthesis?.cancel();$('dialog').close();practice=null;}

  function dialog(title,body,footer=''){
    dialogVersion++;assignmentProgressDetails=null;
    const opening=!$('dialog').open;
    if(opening){
      dialogOpener=document.activeElement;
      if($('sidebar').classList.contains('open')){mobileNavigation(false,false);dialogOpener=$('mobile-menu');}
    }
    studentWordDetails=null;delete $('dialog').dataset.studentId;delete $('dialog').dataset.assignmentId;delete $('dialog').dataset.assignmentReportId;
    $('dialog').innerHTML=`<div class="dialog-header"><h2 id="dialog-title">${esc(title)}</h2><button class="icon-button" data-action="close" aria-label="Close dialog">${icon('close')}</button></div>${body}${footer?`<div class="dialog-footer">${footer}</div>`:''}`;
    if(opening)$('dialog').showModal();
    else ($('dialog').querySelector('[autofocus]')||$('dialog').querySelector('.dialog-header button'))?.focus({preventScroll:true});
  }

  let passwordFieldId=0;
  function passwordControl(name,label,autocomplete,minimum=0){
    const id='password-field-'+(++passwordFieldId);
    return `<div class="dialog-field"><label for="${id}">${esc(label)}</label><span class="password-shell"><input id="${id}" name="${name}" type="password" autocomplete="${autocomplete}" ${minimum?`minlength="${minimum}"`:''} required><button class="password-toggle" type="button" data-password-toggle="${id}" data-password-label="${esc(label.toLowerCase())}" aria-controls="${id}" aria-label="Show ${esc(label.toLowerCase())}" aria-pressed="false">Show</button></span>${minimum?`<small>At least ${minimum} characters.</small>`:''}</div>`;
  }

  const authRedirect = mode => new URL(mode==='recovery'?'./?auth=recovery':'./',location.href).href;
  async function hasRecentEmailAuthentication(current){
    if(!current?.access_token||!client.auth.getClaims)return false;
    try{
      const {data:verified,error}=await client.auth.getClaims(current.access_token),claims=verified?.claims,now=Date.now()/1000;
      return !error&&claims?.sub===current.user.id&&Array.isArray(claims.amr)&&claims.amr.some(entry=>entry.method==='otp'&&Number.isFinite(entry.timestamp)&&entry.timestamp<=now+30&&entry.timestamp>=now-3600);
    }catch{return false;}
  }
  function showAuth(message=''){
    mobileNavigation(false,false);generation++;data=null;session=null;practice=null;studyNeedsRefresh=false;wordFilter='all';wordSearch='';wordLimit=18;assignmentArchived=false;assignmentFilter='all';search='';filter='all';rosterSort='name';page=1;preferredSessionSize=null;preferredPracticeMode=null;reportPreferences.clear();assignmentProgressDetails=null;assignmentSearch='';assignmentSort='due';$('dialog').close();$('main').innerHTML='';$('workspace').hidden=true;$('auth-screen').hidden=false;
    $('main').inert=false;$('main').removeAttribute('aria-busy');$('class-select').disabled=false;
    const joining=new URLSearchParams(location.search).has('join'),signup=authMode==='signup',reset=authMode==='reset',forgot=authMode==='forgot',confirm=authMode==='confirm';
    const canEmail=window.WORDS_STUDIO_CONFIG?.emailDeliveryReady===true;
    const title=reset?'Choose a new password.':forgot?(canEmail?'A fresh start.':'Need a hand signing in?'):confirm?'Check your email.':signup?'A shared place to grow.':'Welcome back.';
    const description=reset?'Use at least 10 characters.':forgot?(canEmail?'Enter the email you use for Words.':'Email recovery is not available yet.'):confirm?'Open the confirmation link to finish creating your account.':'One 570-word deck. A little stronger every day.';
    const emailField=`<label class="dialog-field">Email<input name="email" type="email" autocomplete="email" value="${esc(pendingEmail)}" required></label>`;
    const passwordField=passwordControl('password',reset?'New password':'Password',signup||reset?'new-password':'current-password',signup||reset?10:0);
    $('auth-screen').innerHTML=`<div class="auth-layout"><aside class="auth-story"><a class="brand" href="./"><span class="brand-symbol">${icon('book')}</span><span>Words<span class="brand-period">.</span></span></a><a class="auth-story-demo" href="../demo/">Try the demo</a><div class="auth-story-copy"><span class="eyebrow">A LITTLE EVERY DAY. A LOT OVER TIME.</span><h2>Small words. <br>Big possibilities.</h2><p>Build your vocabulary, one good habit at a time. A shared place for students to learn and teachers to see them grow.</p><div class="auth-word-card"><span class="eyebrow">FROM YOUR ACADEMIC WORD LIST</span><strong>academic</strong><span>adjective</span><p>Relating to school, college, study or theory.</p><span class="auth-card-footer">One of 570 words. A world of possibility. ${icon('book')}</span></div></div><div class="auth-story-footer"><span>Practice. Recall. Progress.</span><span>Made for your classroom ${icon('check')}</span></div></aside><div class="auth-form-panel"><div class="auth-card"><a class="brand" href="./"><span class="brand-symbol">${icon('book')}</span><span>Words<small>CLASSROOM</small></span></a><h1>${title}</h1><p>${description}</p>${!reset&&!forgot&&!confirm?`<div class="auth-tabs"><button data-auth-mode="login" aria-pressed="${!signup}" class="${signup?'':'active'}">Sign in</button><button data-auth-mode="signup" aria-pressed="${signup}" class="${signup?'active':''}">Create account</button></div>`:''}<form id="auth-form">${signup?'<label class="dialog-field">Your name<input name="name" autocomplete="name" maxlength="80" required></label>':''}${reset?'':emailField}${forgot||confirm?'':passwordField}${reset?passwordControl('repeat','Confirm new password','new-password'):''}${signup?`<label class="dialog-field">I am a<select name="role"><option value="student" selected>Student</option><option value="teacher">Teacher</option></select></label>`:''}<p class="form-error" role="alert" data-error hidden></p>${message?`<p class="form-message" role="status">${esc(message)}</p>`:''}<button type="submit" class="button primary full-button">${reset?'Save new password':forgot?'Send reset link':confirm?'Resend confirmation':signup?'Create account':'Sign in'}</button></form><p class="auth-note">${!signup&&!reset&&!forgot&&!confirm?`<button class="text-link" data-auth-mode="forgot">Forgot password?</button>${canEmail?'<br><button class="text-link" data-auth-mode="confirm">Resend confirmation email</button>':''}`:''}${reset||forgot||confirm?'<button class="text-link" data-auth-mode="login">Back to sign in</button>':'Students join with a class code from their teacher.<br>Your learning progress is private and saved across devices.'}</p></div><a class="auth-demo-link" href="../demo/"><span>Try it before you join</span><strong>Explore the interactive demo</strong></a><div class="auth-security">${icon('check')} Your progress belongs to you.</div></div></div>`;
    if(forgot&&!canEmail){$('auth-form').innerHTML='<div class="recovery-support"><p>Check your browser’s saved passwords first. If you still cannot sign in, ask your teacher to contact the person who manages Words.</p><p>Your existing learning records stay with your account.</p><button class="button primary full-button" type="button" data-auth-mode="login">Back to sign in</button></div>';}
    if(isDemo()){$('auth-form').innerHTML='<p class="form-error">The demo could not open. Refresh to try again; no real account is needed.</p><a class="button primary" href="./">Reload demo</a>';}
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
    if(authMode==='signup'&&!String(fields.get('name')||'').trim())throw Error('Enter your name before creating an account.');
    try{const code=new URLSearchParams(location.search).get('join');if(code)sessionStorage.setItem('ws-pending-join',code);}catch{}
    const result=authMode==='signup'?await client.auth.signUp({email,password,options:{data:{display_name:String(fields.get('name')).trim(),role:String(fields.get('role'))},emailRedirectTo:authRedirect('confirm')}}):await client.auth.signInWithPassword({email,password});
    if(result.error)throw result.error;
    if(!result.data.session){authMode='confirm';showAuth('Check your email to confirm your account, then sign in.');return;}
    await openWorkspace();
  }
  async function openWorkspace(classId){

    const stamp=++generation;

    $('main').inert=true;$('main').setAttribute('aria-busy','true');$('class-select').disabled=true;$('cloud-status').dataset.state='loading';$('cloud-status').textContent='Loading your classroom…';

    try{

      const current=await activeSession();

      if(stamp!==generation)return;

      if(!current){showAuth();return;}

      session=current;

      let selected=classId;

      if(!selected){try{selected=localStorage.getItem('ws-active-class-'+current.user.id)||null;}catch{}}

      let result;

      try{result=await rpc('ws_dashboard',{p_class_id:selected});}catch(error){if(selected&&(/Class not found|This class is private/i.test(error?.message||'')||error?.code==='22P02'))result=await rpc('ws_dashboard',{p_class_id:null});else throw error;}

      let join=new URLSearchParams(location.search).get('join');try{join=join||sessionStorage.getItem('ws-pending-join');}catch{}

      let joinError='';
      if(join){
        try{
          if(result.profile.role==='student'){const joined=await rpc('ws_join_class',{p_code:join});result=await rpc('ws_dashboard',{p_class_id:joined.id});}
          else joinError='This invitation is for a student account. You are signed in as a teacher; your classes have not changed.';
        }
        catch(error){joinError='We could not join that class. '+errorText(error);}
        finally{try{sessionStorage.removeItem('ws-pending-join');}catch{}const url=new URL(location.href);url.searchParams.delete('join');history.replaceState(null,'',url);}
      }
      if(stamp!==generation||session?.user.id!==current.user.id)return;

      if(data?.class?.id!==result.class?.id){assignmentSearch='';assignmentFilter='all';assignmentArchived=false;}
      data=result;

      try{if(result.class)localStorage.setItem('ws-active-class-'+current.user.id,result.class.id);else localStorage.removeItem('ws-active-class-'+current.user.id);}catch{}

      $('auth-screen').hidden=true;$('workspace').hidden=false;banner(joinError);$('cloud-status').textContent=isDemo()?'Saved in this demo':'Saved in the cloud';$('cloud-status').dataset.state='saved';render();restoreClassDraft();

    }catch(error){
      if(stamp===generation&&/Account profile missing/i.test(error?.message||'')){
        try{await client.auth.signOut({scope:'local'});}catch{}
        pendingEmail='';authMode='login';showAuth('This account is no longer available. Please contact your teacher if you need help.');return;
      }
      if(stamp===generation){$('cloud-status').textContent='Connection interrupted';$('cloud-status').dataset.state='error';}throw error;
    }finally{

      if(stamp===generation){$('main').inert=false;$('main').setAttribute('aria-busy','false');$('class-select').disabled=false;}

    }

  }

  async function reloadWorkspace(){
    if(!session)return;
    const owner=session.user.id,classId=data?.class?.id;
    if(reloadPending?.owner===owner&&reloadPending.classId===classId)return reloadPending.promise;
    const promise=openWorkspace(classId);reloadPending={owner,classId,promise};
    try{await promise;}catch(error){if(session?.user.id===owner)banner(errorText(error));throw error;}
    finally{if(reloadPending?.promise===promise)reloadPending=null;}
  }
  function refreshPracticeSummary(){
    if(practiceRefreshPending)return practiceRefreshPending;
    if(!studyNeedsRefresh||!session)return Promise.resolve();
    const owner=session.user.id;let refreshed=false;
    studyNeedsRefresh=false;
    practiceRefreshPending=reloadWorkspace().then(()=>{refreshed=true;})
      .catch(()=>{if(session?.user.id===owner){studyNeedsRefresh=true;banner('Your answers are saved. The progress summary could not refresh. Check your connection and press Refresh.');}})
      .finally(()=>{practiceRefreshPending=null;if(refreshed&&studyNeedsRefresh&&!$('dialog').open&&session?.user.id===owner)return refreshPracticeSummary();});
    return practiceRefreshPending;
  }

  function heading(title,subtitle,actions=''){return `<div class="page-heading"><div><span class="eyebrow page-eyebrow">${teacher()?'YOUR CLASSROOM, CONNECTED':'MAKE A LITTLE PROGRESS TODAY'}</span><h1>${esc(title)}</h1><p>${esc(subtitle)}</p></div><div class="heading-actions">${actions}</div></div>`;}

  function empty(title,text,action=''){return `<section class="panel cloud-empty">${icon('book')}<h2>${esc(title)}</h2><p>${esc(text)}</p>${action}</section>`;}

  function metrics(){

    const students=data.students,n=students.length,learned=students.reduce((sum,s)=>sum+s.learned,0),attempts=students.reduce((sum,s)=>sum+s.attempts,0);

    const correct=students.reduce((sum,s)=>sum+(Number.isFinite(s.correct)?s.correct:s.accuracy*s.attempts/100),0);
    const accuracy=attempts?Math.round(correct*100/attempts):0;

    const items=teacher()?[['Average deck progress',`${n?Math.round(learned/n/570*100):0}%`,'Of the shared 570-word deck'],['Words learned',learned.toLocaleString(),'Across your class'],['Active this week',`${students.filter(s=>s.weekly>0).length} / ${n}`,'Students who practiced'],['Recall accuracy',attempts?`${accuracy}%`:'—',attempts?'From saved practice reviews':'No practice reviews yet']]:[

      ['Words learned',`${ownStudent()?.learned||0} / 570`,'Remembered in two successful reviews'],['In practice',String(ownStudent()?.learning||0),'Words you are building confidence with'],['This week',`${ownStudent()?.weekly||0} / ${data.class.weekly_goal}`,'Different words practiced'],['Study streak',`${ownStudent()?.streak||0} ${ownStudent()?.streak===1?'day':'days'}`,'A little practice each day']];

    return `<div class="metrics-grid">${items.map(([label,value,note],i)=>`<article class="metric metric-${i}"><div class="metric-label">${label}<span class="metric-icon">${icon(['book','flag','calendar','chart'][i])}</span></div><div class="metric-number">${value}</div><div class="metric-foot">${note}</div></article>`).join('')}</div>`;

  }

  function chart(){

    const series=Array.from({length:7},(_,i)=>{const day=schoolDay(i-6);return {date:day,value:Number(data.activity.find(d=>d.date===day)?.reviews||0)};});

    const max=Math.max(5,...series.map(s=>s.value)),total=series.reduce((sum,s)=>sum+s.value,0);

    return `<section class="panel"><div class="panel-head"><div><h2>Practice activity</h2><p class="panel-subtitle">${total} reviews saved in the last 7 days</p></div><span class="badge live-badge"><span></span>${teacher()?'Class activity':'Your activity'}</span></div><div class="cloud-chart">${series.map(s=>`<div class="cloud-bar"><strong>${s.value}</strong><span style="height:${Math.max(2,s.value/max*110)}px" title="${s.date}: ${s.value} reviews"></span><small>${new Date(s.date+'T12:00:00').toLocaleDateString('en-GB',{weekday:'short'})}</small></div>`).join('')}</div></section>`;

  }

  function assignmentFocus(){
    const a=activeAssignment()||data.assignments.find(a=>!a.archived);
    if(!a)return `<section class="panel"><div class="panel-head"><h2>Your class goal</h2></div><div class="next-step"><p>${teacher()?'Choose a small part of the 570-word deck for your class to practice.':'Your teacher has not set an assignment yet. You can explore all 570 words.'}</p><button class="button primary" data-action="${teacher()?'new-assignment':'practice'}">${teacher()?'Create an assignment':'Start practice'}</button></div></section>`;
    const learned=data.wordProgress.filter(w=>w.status==='learned'&&w.word_index>=a.start&&w.word_index<a.start+a.count).length;
    const percent=teacher()?(data.students.length?a.complete/data.students.length*100:0):learned/a.count*100;
    return `<section class="panel"><div class="panel-head"><h2>Class assignment</h2>${assignmentBadge(a)}</div><div class="focus-content" style="padding-top:20px"><div class="assignment-label"><div class="book-cover">${icon('book')}</div><div><strong>${esc(a.title)}</strong><p>Words ${a.start}&ndash;${a.start+a.count-1} &middot; ${a.count} words</p></div></div><div class="assignment-meta"><span>${teacher()?`${a.complete} of ${data.students.length} students completed`:`${learned} of ${a.count} words learned`}</span></div><div class="progress-track" role="progressbar" aria-label="${esc(a.title)} completion" aria-valuenow="${Math.round(percent)}" aria-valuemin="0" aria-valuemax="100"><span style="width:${Math.min(100,percent)}%"></span></div><div class="assignment-footer"><span>Due ${fmt(a.due)}</span><button class="text-link" ${teacher()?'data-assignment-progress':'data-assignment'}="${a.id}">${teacher()?'Student progress':'View assignment'}</button></div></div></section>`;
  }

  function roster(){const count=data.students.filter(attention).length;return `<section class="panel student-panel"><div class="panel-head"><div class="panel-title-group"><h2>Student progress</h2><span class="count-pill">${data.students.length} students</span></div></div><div class="table-toolbar"><div class="tab-group"><button class="filter-tab ${filter==='all'?'selected':''}" data-filter="all" aria-pressed="${filter==='all'}">All students<span class="number">${data.students.length}</span></button><button class="filter-tab ${filter==='attention'?'selected':''}" data-filter="attention" aria-pressed="${filter==='attention'}">Needs attention<span class="number">${count}</span></button><button class="filter-tab ${filter==='new'?'selected':''}" data-filter="new" aria-pressed="${filter==='new'}">Not started<span class="number">${data.students.filter(s=>!s.attempts).length}</span></button></div><div class="roster-tools"><label class="search-field">${icon('search')}<input id="student-search" type="search" value="${esc(search)}" placeholder="Search students…" aria-label="Search students"></label><label class="sort-field"><span>Sort by</span><select id="roster-sort">${[['name','Name'],['progress','Most learned'],['weekly','Weekly practice'],['recent','Last practice'],['due','Due reviews']].map(([value,label])=>`<option value="${value}" ${rosterSort===value?'selected':''}>${label}</option>`).join('')}</select></label></div></div><div class="table-scroll"><table class="cloud-roster"><thead><tr><th>Student</th><th>Words learned</th><th>Weekly goal</th><th>Accuracy</th><th>Last practice</th><th>Status</th></tr></thead><tbody id="student-rows"></tbody></table></div><div class="table-footer"><span id="table-summary" role="status"></span><div class="pagination" id="pagination"></div></div></section>`;}

  function status(s){if(!s.attempts)return '<span class="status inactive">Not started</span>';if(s.daysAgo>=7)return '<span class="status attention">Inactive</span>';return `<span class="status ${attention(s)?'attention':''}">${attention(s)?'Needs practice':'On track'}</span>`;}

  function last(s){if(!s.last_at)return 'Not started';if(s.daysAgo===0)return 'Today';if(s.daysAgo===1)return 'Yesterday';return `${s.daysAgo} days ago`;}

  function rows(){
    if(!$('student-rows'))return;
    const query=search.trim().toLowerCase(),focusedPage=document.activeElement?.dataset.page;
    const all=data.students.filter(student=>(filter==='all'||filter==='attention'&&attention(student)||filter==='new'&&!student.attempts)&&student.name.toLowerCase().includes(query));
    const rank=(a,b)=>rosterSort==='progress'?b.learned-a.learned:rosterSort==='weekly'?b.weekly-a.weekly:rosterSort==='due'?(b.due||0)-(a.due||0):rosterSort==='recent'?Date.parse(b.last_at||'1970-01-01')-Date.parse(a.last_at||'1970-01-01'):0;
    all.sort((a,b)=>rank(a,b)||a.name.localeCompare(b.name));
    const pages=Math.max(1,Math.ceil(all.length/8));page=Math.max(1,Math.min(page,pages));
    const visible=all.slice((page-1)*8,page*8);
    $('student-rows').innerHTML=visible.map(student=>`<tr data-student="${student.id}" tabindex="0" aria-label="View ${esc(student.name)}"><td><div class="student-name">${avatar(student)}<div><strong>${esc(student.name)}</strong><small>${student.learning} word${student.learning===1?'':'s'} in practice${student.due?` · ${student.due} due for review`:''}</small></div></div></td><td><div class="table-progress"><div class="nums">${student.learned}<span>/ 570</span></div><div class="progress-track"><span style="width:${student.learned/570*100}%"></span></div></div></td><td>${student.weekly} / ${data.class.weekly_goal}</td><td>${student.attempts?student.accuracy+'%':'—'}</td><td>${last(student)}</td><td>${status(student)}</td></tr>`).join('')||`<tr><td colspan="6" class="empty-table">${data.students.length?'No students match this search and filter. <button class="text-link" data-action="clear-roster">Clear filters</button>':'Your students will appear here after joining with your class code.'}</td></tr>`;
    $('table-summary').textContent=all.length?`Showing ${(page-1)*8+1}–${Math.min(page*8,all.length)} of ${all.length} students`:'No matching students';
    const numbers=pages<=7?Array.from({length:pages},(_,index)=>index+1):[...new Set([1,page-1,page,page+1,pages])].filter(number=>number>=1&&number<=pages).sort((a,b)=>a-b);
    $('pagination').hidden=pages<=1;
    $('pagination').innerHTML=numbers.map((number,index)=>`${index&&number-numbers[index-1]>1?'<span class="page-gap" aria-hidden="true">…</span>':''}<button data-page="${number}" class="${page===number?'active':''}" aria-label="Page ${number}" ${page===number?'aria-current="page"':''}>${number}</button>`).join('');
    if(focusedPage)$('pagination').querySelector(`[data-page="${page}"]`)?.focus({preventScroll:true});
  }

  function trouble(){const words=data.troubleWords||[];return `<section class="panel" style="margin-top:22px"><div class="panel-head"><h2>Words to revisit</h2></div>${words.length?`<div class="trouble-words">${words.map(w=>`<button class="word-chip" data-word="${w.word_index}">${esc(deck[w.word_index-1]?.word)}<span>${w.missed}% missed</span></button>`).join('')}</div>`:'<p class="empty-small">Words that need another look will appear after students start practicing.</p>'}</section>`;}

  function assignments(){
    const current=data.assignments.filter(a=>Boolean(a.archived)===assignmentArchived);
    const tabs=teacher()?`<div class="assignment-tabs tab-group"><button class="filter-tab ${!assignmentArchived?'selected':''}" aria-pressed="${!assignmentArchived}" data-assignment-view="current">Current and completed</button><button class="filter-tab ${assignmentArchived?'selected':''}" aria-pressed="${assignmentArchived}" data-assignment-view="archived">Archived</button></div>`
      :`<div class="assignment-tabs tab-group" aria-label="Filter assignments">${[['all','All assignments'],['pending','To learn'],['completed','Completed']].map(([value,label])=>`<button class="filter-tab ${assignmentFilter===value?'selected':''}" data-assignment-filter="${value}" aria-pressed="${assignmentFilter===value}">${label}<span class="number">${current.filter(a=>value==='all'||(value==='completed')===(a.type==='Completed')).length}</span></button>`).join('')}</div>`;
    const status=teacher()&&!assignmentArchived?`<label class="progress-filter">Show<select id="assignment-status-filter"><option value="all">All assignments</option><option value="pending">Still learning</option><option value="completed">Completed</option><option value="overdue">Overdue</option></select></label>`:'';
    return `${heading(teacher()?'Small goals. Steady progress.':'Your class assignments','Every assignment uses the same 570-word Academic Word List.',teacher()?'<button class="button primary" data-action="new-assignment">New assignment</button>':'')}${tabs}<div class="assignment-list-controls"><label class="search-field">${icon('search')}<input type="search" id="assignment-search" value="${esc(assignmentSearch)}" placeholder="Name, instructions, or word number…" aria-label="Search assignments"></label>${status}<label class="progress-filter">Sort<select id="assignment-sort"><option value="due">Due date</option><option value="newest">Newest first</option></select></label></div><p id="assignment-list-count" class="info-note" role="status"></p><div class="assignment-list" id="assignment-list"></div>`;
  }
  function renderAssignmentList(){
    if(!$('assignment-list'))return;
    const source=data.assignments.filter(a=>Boolean(a.archived)===assignmentArchived);
    const list=window.WordsReports.assignments(data.assignments,{archived:assignmentArchived,query:assignmentSearch,filter:assignmentFilter,sort:assignmentSort});
    $('assignment-sort').value=assignmentSort;
    if($('assignment-status-filter'))$('assignment-status-filter').value=assignmentFilter;
    $('assignment-list-count').textContent=`${list.length} of ${source.length} assignment${source.length===1?'':'s'}`;
    $('assignment-list').innerHTML=list.map(a=>{
      const done=teacher()?a.complete:assignmentLearned(a),total=teacher()?data.students.length:a.count;
      return `<article class="panel assignment-card"><div class="book-cover">${icon('book')}</div><div class="assignment-summary">${assignmentBadge(a)}<h2>${esc(a.title)}</h2><p>Words ${a.start}&ndash;${a.start+a.count-1} &middot; Due ${fmt(a.due)}</p>${a.instructions?`<p class="assignment-note-preview"><span>Teacher’s note</span> ${esc(a.instructions)}</p>`:''}</div><div class="assignment-completion"><p>${done} of ${total} ${teacher()?'completed':'words learned'}</p><div class="progress-track" role="progressbar" aria-label="${esc(a.title)} progress" aria-valuenow="${done}" aria-valuemin="0" aria-valuemax="${Math.max(1,total)}"><span style="width:${total?Math.min(100,done/total*100):0}%"></span></div></div>${teacher()?`<div class="assignment-card-actions"><button class="button primary" data-assignment-progress="${a.id}">Student progress</button><button class="button" data-assignment="${a.id}">View words</button></div>`:`<button class="button" data-assignment="${a.id}">View words</button>`}</article>`;
    }).join('')||(source.length?'<section class="panel cloud-empty"><h2>No assignments match this view.</h2><p>Try a different search or clear the filters.</p><button class="button" data-action="clear-assignment-search">Clear filters</button></section>':empty(assignmentArchived?'No archived assignments.':'A shared goal starts here.',assignmentArchived?'Archived assignments stay available here for reference.':teacher()?'Create an assignment to give your students a clear focus.':'Your teacher’s assignments will appear here.'));
  }

  function deckView(){return `${heading('The words you’ll grow with.','The complete Academic Word List, with dictionary examples.')}<div class="deck-controls"><label class="search-field">${icon('search')}<input id="word-search" type="search" value="${esc(wordSearch)}" placeholder="Find a word, meaning, or number…" aria-label="Search word deck"></label>${!teacher()?`<label class="progress-filter">Progress<select id="word-filter"><option value="all">All words</option><option value="new">Not started</option><option value="learning">In practice</option><option value="learned">Learned</option><option value="due">Due for review</option></select></label>`:''}<span class="deck-count" id="word-count"></span></div><div class="word-grid" id="word-grid"></div><div class="load-more"><button class="button" data-action="more-words" id="more-words">Show more words</button></div>`;}

  function words(){
    if(!$('word-grid'))return;
    const progress=new Map(data.wordProgress.map(w=>[w.word_index,w]));
    const list=deck.map((w,i)=>({...w,index:i+1})).filter(w=>{
      const p=progress.get(w.index),state=p?.status||'new';
      return window.WordsStudy.matchesWord(w,w.index,wordSearch)&&(wordFilter==='all'||wordFilter===state||(wordFilter==='due'&&p&&Date.parse(p.due_at)<=Date.now()));
    });
    if($('word-filter'))$('word-filter').value=wordFilter;
    $('word-count').textContent=`${list.length} word${list.length===1?'':'s'}`;
    $('word-grid').innerHTML=list.slice(0,wordLimit).map(w=>{const state=progress.get(w.index)?.status;return `<button class="word-card" data-word="${w.index}"><div class="word-card-top"><h3>${esc(w.word)}</h3><span class="badge">${w.index} / 570</span></div><p>${esc(w.hint)}</p>${!teacher()?`<span class="word-state ${state||'new'}">${state==='learned'?'Learned':state==='learning'?'In practice':'Not started'}</span>`:''}</button>`;}).join('')||'<p class="empty-small">No words match this search and progress filter.</p>';
    $('more-words').hidden=list.length<=wordLimit;
  }

  function onboarding(){return `<section class="onboarding"><h1>${teacher()?'Make room for your class.':'Your next chapter starts here.'}</h1><p>${teacher()?'Create a class, then share its joining code with your students.':'Enter the class code your teacher shared with you.'}</p><form class="panel" id="onboarding-form" data-write-id="${teacher()?crypto.randomUUID():''}">${teacher()?'<label class="dialog-field">Class name<input name="name" maxlength="60" minlength="2" placeholder="e.g. English B2" required></label><label class="dialog-field">Weekly word goal<input name="goal" type="number" min="5" max="100" value="35" required></label>':'<label class="dialog-field">Class code<input name="code" autocomplete="off" placeholder="Your teacher’s class code" maxlength="20" required></label>'}<p class="form-error" role="alert" data-error hidden></p><button class="button primary" type="submit">${teacher()?'Create class':'Join class'}</button></form></section>`;}

  function render(){

    if(!data)return;$('logout-button').textContent=isDemo()?'Open real app':'Sign out';$('brand-symbol').innerHTML=icon('book');$('mobile-menu').innerHTML=icon('menu');$('sidebar-close').innerHTML=icon('close');

    $('class-select').innerHTML=data.classes.map(c=>`<option value="${c.id}" ${c.id===data.class?.id?'selected':''}>${esc(c.name)}${c.archived?' · Archived':''}</option>`).join('')||'<option>No class yet</option>';

    $('class-add').textContent=teacher()?'Create another class':'Join another class';$('nav-label').textContent=teacher()?'TEACHING':'LEARNING';

    const links=teacher()?[['overview','grid','Overview'],['students','users','Students'],['assignments','calendar','Assignments'],['deck','book','Word deck'],['reports','chart','Reports']]:[['overview','book','My learning'],['assignments','calendar','Assignments'],['deck','book','Word deck']];

    if(!links.some(l=>l[0]===view))view='overview';

    $('navigation').innerHTML=links.map(([key,image,label])=>`<a href="#${key}" data-go="${key}" ${view===key?'aria-current="page"':''} class="${view===key?'active':''}">${icon(image)}${label}${key==='students'?`<span class="nav-count">${data.students.length}</span>`:key==='deck'?'<span class="nav-count">570</span>':''}</a>`).join('');

    $('account-button').innerHTML=`${avatar(data.profile)}<span><strong>${esc(data.profile.name)}</strong><small>${teacher()?'Teacher':'Student'}</small></span>`;$('breadcrumb-class').textContent=data.class?.name||'Your classroom';$('breadcrumb-page').textContent=links.find(l=>l[0]===view)?.[2]||'Overview';

    if(!data.class){$('main').innerHTML=onboarding();return;}

    let content;

    if(view==='deck')content=deckView();else if(view==='assignments')content=assignments();else if(view==='students')content=`${heading('Every learner, in focus.','Individual progress through the same 570-word deck.','<button class="button" data-action="settings">Class settings</button><button class="button primary" data-action="invite">Invite students</button>')}${roster()}`;else if(view==='reports')content=reports();

    else if(teacher())content=`${heading('Your class, at a glance.',`${data.class.name} · Academic Word List · 570 words`,'<button class="button" data-action="settings">Class settings</button><button class="button primary" data-action="invite">Invite students</button>')}${metrics()}<div class="teacher-layout"><div class="teacher-primary">${roster()}${chart()}</div><aside class="teacher-aside">${assignmentFocus()}${trouble()}</aside></div>`;

    else{const student=ownStudent();content=`${heading(`Good to see you, ${data.profile.name.split(' ')[0]}.`,`${data.class.name} · A little stronger, every day.`)}${studentHero(student)}${metrics()}<div class="student-two-cols">${assignmentFocus()}${chart()}</div>${practiceCalendar()}${trouble()}`;}

    const archived=data.class.archived?`<section class="archive-notice" role="status"><div><strong>This class is archived</strong><p>Learning records are preserved. New joins and practice are paused.${teacher()?' Restore the class to continue.':' Your teacher can restore it.'}</p></div>${teacher()?'<button class="button" data-action="archive-class">Restore class</button>':''}</section>`:'';
    $('main').innerHTML=archived+content;rows();words();renderAssignmentList();

  }

  function mobileNavigation(open,restoreFocus=true){
    $('sidebar').classList.toggle('open',open);$('modal-backdrop').hidden=!open;
    document.querySelector('.page-shell').inert=open;
    $('mobile-menu').setAttribute('aria-expanded',String(open));$('mobile-menu').setAttribute('aria-label',open?'Close navigation':'Open navigation');
    if(open)$('sidebar-close').focus();else if(restoreFocus)$('mobile-menu').focus({preventScroll:true});
  }
  function navigate(next){view=next;page=1;mobileNavigation(false,false);render();window.scrollTo({top:0,behavior:'instant'});$('main').focus({preventScroll:true});}

  function invite(){if(data.class.archived){toast('Restore this class before inviting students.');return;}dialog('Bring your class together',`<div class="dialog-body"><p>Share this code with your students. They create a student account, then join your class.</p><div class="join-code">${esc(data.class.join_code)}</div><p class="info-note">Students see their own progress. You see the results for this class.</p></div>`,'<button class="text-link" data-action="rotate-code">Replace code</button><button class="button" data-action="copy-code">Copy code</button><button class="button primary" data-action="copy-invite">Copy joining link</button>');}
  function rotateCode(){dialog('Replace the joining code?',`<form class="dialog-body" id="rotate-code-form"><p>Students already in your class will keep their access and progress. Previous joining codes and links will stop working.</p><p class="form-error" role="alert" data-error hidden></p></form>`,'<button class="button" data-action="invite">Keep current code</button><button class="button primary" type="submit" form="rotate-code-form">Create new code</button>');}

  function classForm(existing=false){dialog(existing?'Class settings':teacher()?'Create a class':'Join a class',`<form class="dialog-body" id="class-form" data-existing="${existing}" data-write-id="${existing?data.class.id:crypto.randomUUID()}">${teacher()?`<label class="dialog-field">Class name<input name="name" maxlength="60" minlength="2" value="${existing?esc(data.class.name):''}" required></label><label class="dialog-field">Weekly word goal<input name="goal" type="number" min="5" max="100" value="${existing?data.class.weekly_goal:35}" required></label>`:'<label class="dialog-field">Class code<input name="code" maxlength="20" required></label>'}<p class="form-error" role="alert" data-error hidden></p></form>`,`${existing?`<button class="text-link" data-action="archive-class">${data.class.archived?'Restore class':'Archive class'}</button>`:''}<button class="button" data-action="close">Cancel</button><button class="button primary" type="submit" form="class-form">${existing?'Save changes':teacher()?'Create class':'Join class'}</button>`);}

  function assignmentForm(id){
    const a=data.assignments.find(a=>a.id===id);
    dialog(a?'Edit assignment':'Set a small, achievable goal',`<form class="dialog-body" id="assignment-form" data-assignment-id="${a?.id||''}" data-write-id="${a?.id||crypto.randomUUID()}" data-class-id="${data.class.id}"><label class="dialog-field">Assignment name<input name="title" maxlength="80" value="${esc(a?.title||'')}" required></label><div class="dialog-row"><label class="dialog-field">Starting word<input name="start" type="number" min="1" max="570" value="${a?.start||1}" required></label><label class="dialog-field">Number of words<input name="count" type="number" min="1" max="570" value="${a?.count||35}" required></label></div><label class="dialog-field">Due date<input name="due" type="date" value="${a?.due||nextWeek()}" required></label><label class="dialog-field">Instructions (optional)<textarea name="instructions" rows="3" maxlength="1200" placeholder="For example: Use five of these words in sentences about your reading.">${esc(a?.instructions||'')}</textarea><small>Give students a clear task or focus. Up to 1,200 characters.</small></label><div class="assignment-preview" id="assignment-preview" role="status"></div><p class="info-note">Editing an assignment keeps students’ existing word progress.</p><p class="form-error" role="alert" data-error hidden></p></form>`,`<button class="button" data-action="close">Cancel</button><button class="button primary" type="submit" form="assignment-form">${a?'Save assignment':'Create assignment'}</button>`);assignmentPreview();
  }

  function showAssignment(id){
    const a=data.assignments.find(a=>a.id===id);if(!a)return;
    const instructions=a.instructions?`<section class="assignment-instructions"><h3>${teacher()?'Instructions':'From your teacher'}</h3><p>${esc(a.instructions)}</p></section>`:'';
    const paused=!teacher()&&data.class.archived;
    const controls=teacher()?`<button class="button primary" data-assignment-progress="${a.id}">Student progress</button><button class="button" data-edit-assignment="${a.id}">Edit assignment</button><button class="button" data-archive-assignment="${a.id}" data-archived="${!a.archived}">${a.archived?'Restore assignment':'Archive assignment'}</button><button class="button primary" data-action="close">Done</button>`:paused?'<button class="button primary" data-action="close">Done</button>':`<button class="button primary" data-practice-assignment="${a.id}">Practice words</button>`;
    dialog(a.title,`<div class="dialog-body"><p>Words ${a.start}&ndash;${a.start+a.count-1} &middot; Due ${fmt(a.due)}</p>${instructions}${paused?'<p class="info-note">This class is archived. You can read the words and your saved progress; practice is paused.</p>':''}<div class="trouble-words" style="padding:20px 0">${deck.slice(a.start-1,a.start+a.count-1).map((w,i)=>`<button class="word-chip" data-word="${a.start+i}">${esc(w.word)}</button>`).join('')}</div>${teacher()?'<p class="info-note">Archive an assignment to remove it from students’ lists. You can restore it later; practice records stay saved.</p>':''}</div>`,controls);$('dialog').dataset.assignmentId=id;
  }


  const sourceURL = value => {try{const url=new URL(value);return url.protocol==='https:'?url.href:'https://dictionaryapi.dev/';}catch{return 'https://dictionaryapi.dev/';}};
  function dictionaryUses(word){
    const uses=(word.definition_data?.meanings||[]).flatMap(m=>(m.definitions||[]).filter(d=>d.definition&&d.example?.trim()).map(d=>({...d,pos:m.partOfSpeech||''})));
    const stop=new Set(['a','an','the','to','of','and','or','in','on','for','with','that','is','as','be','by','from','something','someone','make','do','used','it','at']);
    const tokens=text=>new Set(String(text).toLowerCase().match(/[a-z]{3,}/g)?.filter(w=>!stop.has(w))||[]),hint=tokens(word.hint);
    const score=use=>[...tokens(use.definition)].filter(w=>hint.has(w)).length*3+(use.pos===word.pos?1:0)+(/[.!?]["”’')]*$/.test(use.example.trim())?.1:0);
    return uses.map((use,i)=>({...use,order:i})).sort((a,b)=>score(b)-score(a)||a.order-b.order);
  }
  function exampleBlock(word){
    const use=dictionaryUses(word)[0];if(!use)return '';
    return `<section class="dictionary-use"><span class="eyebrow">${word.pos&&use.pos&&word.pos!==use.pos?'ANOTHER USE':'DICTIONARY USE'}${use.pos?' · '+esc(use.pos):''}</span><p class="example-meaning">${esc(use.definition)}</p><blockquote class="example-sentence">${esc(use.example)}</blockquote></section>`;
  }
  function dictionarySources(word){
    const source=word.definition_data?.source_urls?.[0]||word.dictionary_url||'https://dictionaryapi.dev/',license=word.definition_data?.licenses?.[0];
    return `<div class="dictionary-sources"><a class="source-link" href="${esc(sourceURL(source))}" target="_blank" rel="noopener">Read dictionary source</a>${license?`<a class="source-link" href="${esc(sourceURL(license.url))}" target="_blank" rel="noopener">${esc(license.name)}</a>`:''}</div>`;
  }

  function listenButton(index){return `<button class="button listen-button" data-speak-word="${index}" aria-label="Listen to ${esc(deck[index-1]?.word)}"><svg viewBox="0 0 24 24" aria-hidden="true"><path d="M4 9v6h4l5 4V5L8 9H4ZM17 8a6 6 0 0 1 0 8m3-11a10 10 0 0 1 0 14"/></svg>Listen</button>`;}
  function speakWord(index){
    if(!('speechSynthesis' in window)||typeof SpeechSynthesisUtterance==='undefined'){toast('Pronunciation is not available in this browser.');return;}
    const word=deck[index-1];if(!word)return;
    speechSynthesis.cancel();const speech=new SpeechSynthesisUtterance(word.word);speech.lang='en-GB';speech.rate=.85;speech.onerror=event=>{if(!['interrupted','canceled'].includes(event.error))toast('Audio could not play. Please try again.');};speechSynthesis.speak(speech);
  }
  function showWord(index){const assignmentId=$('dialog').dataset.assignmentId;const assignmentReportId=$('dialog').dataset.assignmentReportId;const learnerId=$('dialog').dataset.studentId;const learner=data.students.find(s=>s.id===learnerId);const word=deck[index-1];if(!word)return;dialog('Academic Word List',`<div class="dialog-body word-detail"><span class="badge blue">Word ${index} of 570</span><h3 class="word-detail-heading">${esc(word.word)}</h3><div class="word-pronunciation"><p class="phonetic">${esc(word.phonetic||'')}</p>${listenButton(index)}</div><p class="word-definition">${esc(word.hint)}</p>${exampleBlock(word)}${dictionarySources(word)}</div>`,`${learner&&teacher()?`<button class="button" data-student="${learner.id}" data-assignment-report="${esc(assignmentReportId||'')}">Back to ${esc(learner.name.split(' ')[0])}</button>`:''}${assignmentId?`<button class="button" data-assignment="${assignmentId}">Back to assignment</button>`:''}${!teacher()&&!data.class?.archived?`<button class="button primary" data-practice-word="${index}">Practice this word</button>`:''}<button class="button" data-action="close">Done</button>`);}

  async function showStudent(id,assignmentReportId=null){
    if(!teacher())return;
    let s=data.students.find(s=>s.id===id);
    if(!s&&assignmentReportId){
      const currentClass=data.class.id;
      try{await reloadWorkspace();}catch(error){toast(errorText(error));return;}
      if(!teacher()||data?.class?.id!==currentClass)return;
      s=data.students.find(s=>s.id===id);
    }
    if(!s){toast('This student is no longer in the class. Refresh the assignment report.');return;}
    const classId=data.class.id;
    dialog('Student progress',`<div class="dialog-body"><div class="student-detail-top">${avatar(s)}<div><h3>${esc(s.name)}</h3><p>${esc(data.class.name)} &middot; ${last(s)}</p></div></div><div class="detail-metrics" id="student-detail-metrics">${studentMetricMarkup(s)}</div><div class="live-summary"><span><strong>${s.weekly}</strong> words practiced this week</span><span><strong>${s.streak}</strong> day streak</span></div><p class="info-note">Practice is self-reported. A word becomes Learned after two successful recalls.</p><div id="student-assignment-progress"></div><h4 class="word-list-title">Words practiced</h4><div class="student-word-tools"><label class="search-field">${icon('search')}<input type="search" id="student-word-search" placeholder="Find a practiced word…" aria-label="Find a practiced word"></label><label class="progress-filter">Show<select id="student-word-filter"><option value="all">All practiced words</option><option value="learning">In practice</option><option value="learned">Learned</option><option value="due">Due for review</option></select></label></div><p id="student-word-count" class="info-note" role="status"></p><div id="student-word-list" class="student-word-list" aria-live="polite">Loading saved words…</div></div>`,'<button class="button primary" data-action="close">Done</button>');
    $('dialog').dataset.studentId=id;
    const version=dialogVersion;
    if(assignmentReportId){$('dialog').dataset.assignmentReportId=assignmentReportId;const back=document.createElement('button');back.className='button';back.dataset.assignmentProgress=assignmentReportId;back.textContent='Back to assignment progress';$('dialog').querySelector('.dialog-footer').prepend(back);}
    try{
      const saved=await rpc('ws_student_words',{p_class_id:classId,p_student_id:id});
      if(!$('dialog').open||dialogVersion!==version||$('dialog').dataset.studentId!==id||data?.class?.id!==classId)return;
      studentWordDetails={id,classId,words:saved};studentWords();
      $('student-detail-metrics').innerHTML=studentMetricMarkup(window.WordsReports.studentSummary(saved));
      const current=data.assignments.filter(a=>!a.archived);
      $('student-assignment-progress').innerHTML=current.length?`<h4 class="word-list-title">Assignment progress</h4><div class="learner-assignments">${current.map(a=>{const learned=saved.filter(w=>w.status==='learned'&&w.word_index>=a.start&&w.word_index<a.start+a.count).length;return `<div><div><strong>${esc(a.title)}</strong><span>${learned} / ${a.count} learned</span></div><div class="progress-track" role="progressbar" aria-label="${esc(a.title)} progress" aria-valuenow="${learned}" aria-valuemin="0" aria-valuemax="${a.count}"><span style="width:${learned/a.count*100}%"></span></div></div>`;}).join('')}</div>`:'';
    }catch(error){if(dialogVersion===version&&$('dialog').dataset.studentId===id&&$('student-word-list'))$('student-word-list').textContent=errorText(error);}
  }

  function studentMetricMarkup(s){return `<div><strong>${s.learned} / 570</strong><span>Learned</span></div><div><strong>${s.learning}</strong><span>In practice</span></div><div><strong>${s.attempts?s.accuracy+'%':'—'}</strong><span>Recall accuracy</span></div>`;}

  function assignmentReportHeader(a,id){return `<div class="assignment-report-heading"><div><span class="eyebrow">ASSIGNMENT PROGRESS</span><p>Words ${a.start}&ndash;${a.start+a.count-1} · Due ${fmt(a.due)}${a.archived?' · Archived':''}</p></div><button class="button" data-assignment-progress="${id}" aria-label="Refresh assignment progress">Refresh</button></div>`;}
  async function showAssignmentProgress(id){
    const assignment=data?.assignments.find(a=>a.id===id);if(!teacher()||!assignment)return;
    const classId=data.class.id;
    dialog(assignment.title,'<div class="dialog-body assignment-report"><p class="info-note" role="status">Loading assignment progress…</p></div>',`<button class="button" data-assignment="${id}">View words</button><button class="button primary" data-action="close">Done</button>`);
    const version=dialogVersion;
    try{
      const report=await rpc('ws_assignment_progress',{p_assignment_id:id});
      if(!$('dialog').open||dialogVersion!==version||data?.class?.id!==classId||!teacher())return;
      if(report?.class_id!==classId||report?.assignment?.id!==id||!Array.isArray(report.students))throw Error('The assignment report could not load. Please try again.');
      assignmentProgressDetails={...report,options:{filter:'all',query:'',sort:'progress',...reportPreferences.get(id)}};
      const a=report.assignment,stats=window.WordsReports.summarize(report.students,a.count);
      $('dialog-title').textContent=a.title;
      if(!report.students.length){
        const archived=data.class.archived;
        $('dialog').querySelector('.assignment-report').innerHTML=`${assignmentReportHeader(a,id)}<div class="report-empty"><h3>${archived?'No students in this archived class.':'No students have joined yet.'}</h3><p role="status">${archived?'Restore the class if you want students to join and start practicing.':'Invite your students to the class. Their word progress will appear here after they start practicing.'}</p><button class="button primary" data-action="${archived?'archive-class':'invite'}">${archived?'Restore class':'Invite students'}</button></div>`;
        return;
      }
      const refreshed=new Date(report.generated_at).toLocaleString('en-GB',{timeZone:'Europe/Berlin',day:'numeric',month:'short',hour:'2-digit',minute:'2-digit'});
      $('dialog').querySelector('.assignment-report').innerHTML=`${assignmentReportHeader(a,id)}<div class="assignment-report-metrics"><div><strong>${stats.completed}<small> / ${stats.total}</small></strong><span>students finished</span></div><div><strong>${stats.notStarted}</strong><span>not started</span></div><div><strong>${stats.due}</strong><span>need a review</span></div></div><div class="assignment-overall"><div><strong>${stats.percent}% of assigned words learned</strong><span>${stats.learned} / ${stats.total*a.count}</span></div><div class="progress-track" role="progressbar" aria-label="Class assignment progress" aria-valuenow="${stats.percent}" aria-valuemin="0" aria-valuemax="100"><span style="width:${stats.percent}%"></span></div></div><details class="assignment-report-help"><summary>How to read this report</summary><p>These totals cover this assignment’s words. Learned means two successful recalls; this is practice, not an exam. The full download includes every student in the class, even when a filter is active.</p></details><div class="assignment-report-tools"><label class="search-field">${icon('search')}<input type="search" id="assignment-student-search" aria-label="Search assignment students" placeholder="Find a student…" value="${esc(assignmentProgressDetails.options.query)}"></label><label class="progress-filter">Show<select id="assignment-student-filter"><option value="all">All students</option><option value="pending">Still learning</option><option value="new">Not started</option><option value="completed">Completed</option><option value="due">Reviews due</option></select></label><label class="progress-filter">Sort<select id="assignment-student-sort"><option value="progress">Least learned</option><option value="most">Most learned</option><option value="name">Name</option><option value="due">Due reviews</option></select></label></div><p class="info-note assignment-report-count" id="assignment-student-count" role="status"></p><div class="assignment-students" id="assignment-students"></div><div class="assignment-report-download"><span>Updated ${esc(refreshed)} · Berlin time</span><button class="button" data-action="export-assignment">Download full report</button></div>`;
      $('assignment-student-filter').value=assignmentProgressDetails.options.filter;
      $('assignment-student-sort').value=assignmentProgressDetails.options.sort;
      renderAssignmentStudents();
    }catch(error){
      if(!$('dialog').open||dialogVersion!==version||data?.class?.id!==classId)return;
      $('dialog').querySelector('.assignment-report').innerHTML=`<div class="report-load-error"><p class="form-error" role="alert">${esc(errorText(error))}</p><button class="button primary" data-assignment-progress="${id}">Try loading progress again</button></div>`;
    }
  }
  function renderAssignmentStudents(resetLimit=true){
    const report=assignmentProgressDetails;if(!report||!$('assignment-students'))return;
    if(resetLimit)report.limit=30;
    const a=report.assignment;
    report.options={query:$('assignment-student-search').value,filter:$('assignment-student-filter').value,sort:$('assignment-student-sort').value};
    reportPreferences.set(a.id,{...report.options});
    const rows=window.WordsReports.select(report.students,a.count,report.options);
    const visible=rows.slice(0,report.limit||30);
    $('assignment-student-count').textContent=visible.length===rows.length?`${rows.length} of ${report.students.length} student${report.students.length===1?'':'s'}`:`${visible.length} shown · ${rows.length} matching · ${report.students.length} in class`;
    $('assignment-students').innerHTML=visible.map(s=>{
      const state=window.WordsReports.state(s,a.count),remaining=Math.max(0,a.count-s.learned-s.learning);
      return `<button class="assignment-student" data-student="${s.id}" data-assignment-report="${a.id}"><span class="assignment-student-person">${avatar(s)}<span><strong>${esc(s.name)}</strong><small>${state==='completed'?'Completed':state==='new'?'Not started':'In practice'}${s.due?` · ${s.due} due for review`:''}</small></span></span><span class="assignment-student-progress"><span><strong>${s.learned} / ${a.count}</strong> learned</span><span class="progress-track" role="progressbar" aria-label="${esc(s.name)} assignment progress" aria-valuenow="${s.learned}" aria-valuemin="0" aria-valuemax="${a.count}"><span style="width:${s.learned/a.count*100}%"></span></span><small>${s.learning} in practice · ${remaining} to start</small></span></button>`;
    }).join('')||`<div class="report-empty"><h3>${report.students.length?'No students match this view.':'No students in this class yet.'}</h3><p>${report.students.length?'Try another name or clear the filters.':'Invite students to start following their progress here.'}</p>${report.students.length?'<button class="button" data-action="clear-assignment-filters">Clear filters</button>':''}</div>`;
    if(visible.length<rows.length)$('assignment-students').insertAdjacentHTML('beforeend','<div class="report-more"><button class="button" data-action="more-assignment-students">Show more students</button></div>');
  }
  function exportAssignmentProgress(){
    const report=assignmentProgressDetails;if(!teacher()||!report||report.class_id!==data.class?.id)return;
    const a=report.assignment;
    const rows=[['Class','Assignment','Word range','Due date','Report date','Student','Learned','In practice','Not started','Reviews due','Status','Last practice in these words (Berlin time)'],
      ...report.students.map(s=>[data.class.name,a.title,`${a.start}-${a.start+a.count-1}`,a.due,schoolDay(),s.name,s.learned,s.learning,Math.max(0,a.count-s.learned-s.learning),s.due,
        ({completed:'Completed',learning:'In practice',new:'Not started'})[window.WordsReports.state(s,a.count)],
        s.last_at?new Date(s.last_at).toLocaleString('en-GB',{timeZone:'Europe/Berlin',dateStyle:'short',timeStyle:'short'}):'Not started'])];
    const name=a.title.toLowerCase().replace(/[^a-z0-9]+/g,'-').replace(/^-|-$/g,'')||'assignment';
    downloadCSV(rows,`words-assignment-${name}-${schoolDay()}.csv`);
  }

  function practiceQueue(assignmentId,focus){
    return window.WordsStudy.plan({progress:data.wordProgress,assignments:data.assignments,assignmentId,mode:focus||(assignmentId?'mixed':practiceMode()),size:sessionSize()});
  }
  function studentHero(student){
    const queue=practiceQueue(),word=deck[queue[0]-1],goal=data.class.weekly_goal;
    const ready=window.WordsStudy.summary({progress:data.wordProgress,assignments:data.assignments});
    if(!queue.length||data.class.archived){
      const next=ready.nextDue?new Date(ready.nextDue).toLocaleString('en-GB',{timeZone:'Europe/Berlin',weekday:'short',day:'numeric',month:'short',hour:'2-digit',minute:'2-digit'}):null;
      return `<section class="student-hero caught-up"><div class="hero-copy"><span class="eyebrow hero-label">A GOOD PLACE TO PAUSE</span><h2>${data.class.archived?'Your progress<br>is safe here.':'A little rest.<br>Room to remember.'}</h2><p>${data.class.archived?'This class is archived. You can still explore its words and read your saved progress.':practiceMode()==='due'?'No reviews are due right now. Choose mixed practice to start new words, or return when your reviews are ready.':practiceMode()==='new'?'You have started every word in your current focus. Switch to mixed practice to revisit words that are due.':'No words are ready in your current focus. Let them settle, or explore the deck to choose a word yourself.'}</p><div class="hero-actions">${!data.class.archived?'<button class="button hero-button" data-action="study-options">Change practice options</button>':''}<button class="hero-quiz-link" data-go="deck">Explore word deck</button></div></div><div class="review-return"><span class="completion-mark">${icon('check')}</span><span class="eyebrow">${data.class.archived?'SAVED LEARNING':next?'NEXT REVIEW':'KEEP YOUR CURIOSITY'}</span><strong>${data.class.archived?'Ready when your class returns':next?esc(next):'All 570 words are yours to explore'}</strong><p>${next&&!data.class.archived?'School time · Berlin':'Every small step still counts.'}</p></div></section>`;
    }
    const percent=Math.min(100,student.weekly/goal*100);
    return `<section class="student-hero"><div class="hero-copy"><span class="eyebrow hero-label">YOUR NEXT SMALL WIN</span><h2>A few words.<br>A little stronger.</h2><p>${queue.length} ${queue.length===1?'word':'words'} in this session. ${practiceMode()==='due'?'A focused review of words that are ready to revisit.':practiceMode()==='new'?'A small set of new words from your current focus.':'Due reviews first, then room for something new.'}</p><div class="practice-readiness"><button data-action="review-due" ${ready.due?'':'disabled'}>${ready.due} due for review</button><button data-action="practice-new" ${ready.newWords?'':'disabled'}>${ready.newWords} ${ready.assignment?'new in your assignment':'new words'}</button></div><div class="hero-actions"><button class="button hero-button" data-action="practice">${practiceMode()==='due'?'Review due words':practiceMode()==='new'?'Learn new words':student.attempts?'Continue practice':'Start your first session'}</button><button class="hero-quiz-link" data-action="quiz">Try a meaning quiz</button><button class="session-settings" data-action="study-options" aria-label="Change practice options">${sessionSize()}-word sessions · ${practiceMode()==='mixed'?'Mixed practice':practiceMode()==='due'?'Due reviews':'New words'} · Change</button></div><div class="hero-weekly"><div><span>This week’s goal</span><strong>${student.weekly}<span> / ${goal} words</span></strong></div><div class="progress-track" role="progressbar" aria-label="Weekly word goal" aria-valuenow="${Math.min(student.weekly,goal)}" aria-valuemin="0" aria-valuemax="${goal}"><span style="width:${percent}%"></span></div><small>${student.weekly>=goal?'Goal reached. Keep the good habit going.':`${goal-student.weekly} more different words to reach your goal.`}</small></div></div><div class="hero-card-wrap" role="group" aria-label="Next word in your practice"><div class="hero-vocab-card"><div class="hero-card-top"><span>UP NEXT</span><span>${queue[0]} <span>/ 570</span></span></div><h3>${esc(word.word)}</h3><span class="hero-phonetic">${esc(word.phonetic||'Academic Word List')}</span><div class="recall-placeholder"><span></span><span></span><span></span></div><div class="hero-card-bottom"><span>Remember the meaning?</span><span class="hero-mini-icon">${icon('book')}</span></div></div><span class="hero-card-caption">A little curiosity goes a long way.</span></div></section>`;
  }
  function sessionSize(){
    if(preferredSessionSize)return preferredSessionSize;
    try{const saved=Number(localStorage.getItem('words-session-size-'+session?.user.id));if([5,10,20].includes(saved))return saved;}catch{}
    return 5;
  }
  function practiceMode(){
    if(preferredPracticeMode)return preferredPracticeMode;
    try{const saved=localStorage.getItem('words-practice-mode-'+session?.user.id);if(['mixed','due','new'].includes(saved))return saved;}catch{}
    return 'mixed';
  }
  function studyOptions(){dialog('Make a little time for words',`<form class="dialog-body" id="study-options-form"><p>Due reviews come from your whole class deck. New words come from your earliest unfinished assignment, including overdue work.</p><label class="dialog-field">Practice focus<select name="focus">${[['mixed','Mixed · Due reviews, then new words'],['due','Due reviews only'],['new','New words only']].map(([value,label])=>`<option value="${value}" ${value===practiceMode()?'selected':''}>${label}</option>`).join('')}</select></label><label class="dialog-field">Words per session<select name="size">${[5,10,20].map(n=>`<option value="${n}" ${n===sessionSize()?'selected':''}>${n} words${n===5?' · A small daily habit':n===10?' · A little more focus':' · A longer session'}</option>`).join('')}</select></label><p class="info-note">Short sessions finish sooner when fewer words are ready. You can choose any word or assignment to revise it early. Each answer is saved as you go.</p><p class="form-error" role="alert" data-error hidden></p></form>`,'<button class="button" data-action="close">Cancel</button><button class="button primary" type="submit" form="study-options-form">Save practice options</button>');}
  function startPractice(assignmentId,indices,mode='recall',focus){
    if(teacher())return;if(data.class.archived){toast('This class is archived. Your saved progress is still available.');return;}window.speechSynthesis?.cancel();
    const queue=indices?[...new Set(indices)].filter(i=>i>=1&&i<=570).slice(0,20):practiceQueue(assignmentId,focus);
    if(!queue.length){toast('There are no words in this session. Choose another word or assignment.');return;}
    practice={queue,mode,position:0,revealed:false,pending:null,answers:[],choice:null,options:null};renderPractice();
  }

  function renderPractice(){
    if(!practice)return;
    if(practice.position>=practice.queue.length){
      refreshPracticeSummary();
      const again=practice.answers.filter(a=>a.answer==='again'),remembered=practice.answers.length-again.length;
      dialog('Session complete',`<div class="practice-card practice-complete"><span class="completion-mark">${icon('check')}</span><span class="eyebrow">ANOTHER SMALL WIN</span><h3>Progress that adds up.</h3><p>${practice.queue.length} review${practice.queue.length===1?'':'s'} saved ${isDemo()?'in this demo':'to your class'}.<br>Every honest answer is a step forward.</p><div class="session-results"><div><strong>${remembered}</strong><span>${practice.mode==='quiz'?'Matched correctly':'Remembered'}</span></div><div><strong>${again.length}</strong><span>To revisit</span></div></div><div class="session-word-list">${practice.answers.map(a=>`<button data-word="${a.index}"><span>${esc(deck[a.index-1].word)}</span><small>${a.answer==='remembered'?'Remembered':'Review again'}</small></button>`).join('')}</div><div class="completion-note">${icon('check')} ${isDemo()?'Demo progress stays in this browser.':'Your progress is saved.'}</div></div>`,`${again.length?'<button class="button" data-action="repeat-missed">Practice words to revisit</button>':''}<button class="button primary" data-action="close">Finish session</button>`);
      return;
    }
    const index=practice.queue[practice.position],word=deck[index-1];
    if(practice.mode==='quiz'){renderQuiz(index,word);return;}
    const dots=practice.queue.map((_,i)=>`<span class="${i<practice.position?'done':i===practice.position?'current':''}"></span>`).join('');
    const controls=practice.revealed
      ? `<button class="button" data-review="again" aria-keyshortcuts="1">Review again <kbd>1</kbd></button><button class="button primary" data-review="remembered" aria-keyshortcuts="2">Remembered ${icon('check')}<kbd>2</kbd></button>`
      : '<button class="button primary" data-action="reveal" aria-keyshortcuts="Space">Show meaning <kbd>Space</kbd></button>';
    dialog('A moment to focus',`<div class="practice-card ${practice.revealed?'is-revealed':''}">
      <div class="practice-meta"><span class="eyebrow">RECALL PRACTICE</span><span class="practice-counter">${practice.position+1} / ${practice.queue.length}</span></div>
      <div class="practice-dots" aria-hidden="true">${dots}</div>
      <h3 class="word-detail-heading">${esc(word.word)}</h3>
      <div class="word-pronunciation"><p class="phonetic">${esc(word.phonetic||'Academic Word List')}</p>${listenButton(index)}</div>
      ${practice.revealed?`<div class="practice-answer"><span class="eyebrow">WORD-LIST MEANING${word.pos?' · '+esc(word.pos):''}</span><p class="word-definition">${esc(word.hint)}</p>${exampleBlock(word)}</div><p class="form-error" role="alert" id="practice-error" hidden></p>`:'<p class="practice-prompt">Take a moment. Can you recall the meaning?</p>'}
      <p class="study-shortcuts">${practice.revealed?'Choose honestly. Progress comes with practice.':'Tip: press Space to reveal the meaning.'}</p>
      </div>`,`<div class="practice-buttons">${controls}</div>`);
    $('dialog').querySelector(practice.revealed?'[data-review=remembered]':'[data-action=reveal]')?.focus({preventScroll:true});
  }

  async function recordReview(answer){
    if(!practice?.revealed||practice.saving||practice.blocked)return;
    if(practice.pending&&practice.pending.answer!==answer){toast('Retry saving the answer you already chose.');return;}
    const current=practice,owner=session?.user.id;
    current.saving=true;
    const controls=$('dialog').querySelectorAll('[data-review],[data-action=quiz-next]');
    const close=$('dialog').querySelector('[data-action=close]');if(close)close.disabled=true;
    controls.forEach(button=>button.disabled=true);
    $('cloud-status').dataset.state='loading';$('cloud-status').textContent='Saving your answer…';
    try{
      const index=current.queue[current.position];
      if(!current.pending)current.pending={id:crypto.randomUUID(),answer};
      const event=current.pending;
      await rpc('ws_review',{p_class_id:data.class.id,p_word_index:index,p_answer:event.answer,p_event_id:event.id});
      if(session?.user.id!==owner)return;
      studyNeedsRefresh=true;$('cloud-status').dataset.state='saved';$('cloud-status').textContent=isDemo()?'Answer saved in this demo':'Answer saved';
      if(session?.user.id!==owner||practice!==current)return;
      current.answers.push({index,answer:event.answer});
      current.position++;current.revealed=false;current.pending=null;current.choice=null;current.options=null;
      renderPractice();
    }catch(error){
      if(session?.user.id!==owner||practice!==current)return;
      current.blocked=/archived|Join this class|Sign in to continue/i.test(errorText(error));
      $('cloud-status').dataset.state='error';$('cloud-status').textContent='Save interrupted';
      const message=$('practice-error');
      if(message){message.textContent=errorText(error)+(current.blocked?' Close this session to return to your class.':' Your answer will be retried without counting it twice.');message.hidden=false;}
      controls.forEach(button=>{
        button.disabled=current.blocked||(current.mode==='quiz'?false:button.dataset.review!==current.pending?.answer);
        if(!button.disabled)button.textContent='Retry saving answer';
      });
    }finally{current.saving=false;if(close)close.disabled=false;}
  }

  function archiveClassDialog(){
    const archived=data.class.archived;
    dialog(archived?'Restore this class?':'Archive this class?',`<form class="dialog-body" id="archive-class-form"><p>${archived?'Students can practice and join again with the existing code.':'New joins and practice will pause. You and your students can still read saved progress. Restore the class whenever you need it.'}</p><p class="info-note">No students, assignments, or learning records will be deleted.</p><p class="form-error" role="alert" data-error hidden></p></form>`,`<button class="button" data-action="close">Cancel</button><button class="button primary" type="submit" form="archive-class-form">${archived?'Restore class':'Archive class'}</button>`);
  }
  function renderQuiz(index,word){
    if(!practice.options){
      const pool=deck.map((w,i)=>({index:i+1,hint:w.hint})).filter(w=>w.index!==index&&w.hint&&w.hint!==word.hint);
      const distractors=[];
      while(distractors.length<3&&pool.length){const selected=pool.splice(Math.floor(Math.random()*pool.length),1)[0];if(!distractors.some(i=>deck[i-1].hint===selected.hint))distractors.push(selected.index);}
      practice.options=[index,...distractors];for(let i=practice.options.length-1;i>0;i--){const j=Math.floor(Math.random()*(i+1));[practice.options[i],practice.options[j]]=[practice.options[j],practice.options[i]];}
    }
    const chosen=practice.choice!==null,correct=practice.choice===index;
    dialog('A meaning to remember',`<div class="practice-card quiz-card"><div class="practice-meta"><span class="eyebrow">MEANING QUIZ</span><span class="practice-counter">${practice.position+1} / ${practice.queue.length}</span></div><h3 class="word-detail-heading">${esc(word.word)}</h3><div class="word-pronunciation"><p class="phonetic">${esc(word.phonetic||'Academic Word List')}</p>${listenButton(index)}</div><p class="quiz-prompt">Which meaning fits this word?</p><div class="quiz-options">${practice.options.map((i,n)=>`<button class="quiz-option ${chosen?(i===index?'correct':i===practice.choice?'incorrect':''):''}" data-quiz-choice="${i}" ${chosen?'disabled':''}><span class="choice-letter">${String.fromCharCode(65+n)}</span><span>${esc(deck[i-1].hint)}</span>${chosen&&i===index?'<span class="choice-result">Correct</span>':chosen&&i===practice.choice?'<span class="choice-result">Your choice</span>':''}</button>`).join('')}</div>${chosen?`<div class="quiz-feedback" role="status"><strong>${correct?'That’s right.':'A word to revisit.'}</strong><p>${esc(word.hint)}</p>${exampleBlock(word)}</div><p class="form-error" role="alert" id="practice-error" hidden></p>`:''}<p class="study-shortcuts">${chosen?'Press Enter to save and continue.':'Choose A–D, or press 1–4.'} Practice results are saved to your class, not an exam score.</p></div>`,`<button class="button primary" data-action="quiz-next" ${chosen?'':'disabled'}>Save & ${practice.position+1===practice.queue.length?'finish':'next word'}</button>`);
    $('dialog').querySelector('.quiz-card').scrollTop=0;
    $('dialog').querySelector(chosen?'[data-action=quiz-next]':'[data-quiz-choice]')?.focus({preventScroll:true});
  }
  function chooseQuiz(index){
    if(practice?.mode!=='quiz'||practice.choice!==null||!practice.options?.includes(index))return;
    practice.choice=index;practice.revealed=true;renderPractice();
  }


  function assignmentPreview(){
    const form=$('assignment-form'),preview=$('assignment-preview');if(!form||!preview)return;
    const start=Number(form.elements.start.value),count=Number(form.elements.count.value);
    if(!Number.isInteger(start)||!Number.isInteger(count)||start<1||count<1||start+count-1>570){preview.innerHTML='<strong>Choose a range within words 1–570.</strong>';return;}
    const selected=deck.slice(start-1,start+count-1);
    preview.innerHTML=`<strong>${count} words · ${esc(selected[0].word)} to ${esc(selected.at(-1).word)}</strong><div class="preview-word-list" tabindex="0" role="region" aria-label="Selected word preview">${selected.map(w=>`<span>${esc(w.word)}</span>`).join('')}</div>`;
  }
  function studentWords(){
    if(!studentWordDetails||$('dialog').dataset.studentId!==studentWordDetails.id)return;
    const query=($('student-word-search')?.value||'').trim().toLowerCase(),filter=$('student-word-filter')?.value||'all';
    const words=studentWordDetails.words.filter(w=>(filter==='all'||w.status===filter||filter==='due'&&Date.parse(w.due_at)<=Date.now())&&window.WordsStudy.matchesWord(deck[w.word_index-1],w.word_index,query)).sort((a,b)=>a.word_index-b.word_index);
    $('student-word-count').textContent=`${words.length} of ${studentWordDetails.words.length} practiced words`;
    $('student-word-list').innerHTML=words.map(w=>`<button class="student-word" data-word="${w.word_index}"><strong>${esc(deck[w.word_index-1]?.word)}</strong><span class="badge ${w.status==='learned'?'green':''}">${w.status==='learned'?'Learned':'In practice'}</span><small>${w.correct} / ${w.attempts} remembered</small></button>`).join('')||`<p class="info-note">${studentWordDetails.words.length?'No practiced words match this search and filter.':'No words have been practiced in this class yet. Saved words will appear after their first practice session.'}</p>`;
  }
  function practiceCalendar(){
    const days=Array.from({length:28},(_,i)=>{const key=schoolDay(i-27);return {date:key,reviews:Number(data.activity.find(d=>d.date===key)?.reviews||0)};});
    const active=days.filter(d=>d.reviews>0).length,max=Math.max(1,...days.map(d=>d.reviews));
    return `<section class="panel habit-panel"><div class="panel-head"><div><h2>${teacher()?'A month of practice':'The habit you’re building'}</h2><p class="panel-subtitle">${active} active ${active===1?'day':'days'} in the last four weeks</p></div><span class="badge">Last 28 days</span></div><div class="habit-content"><ul class="habit-calendar" aria-label="Practice history for the last 28 days">${days.map(d=>{const label=new Date(d.date+'T12:00:00').toLocaleDateString('en-GB',{weekday:'short',day:'numeric',month:'short'}),level=d.reviews===0?0:d.reviews/max>.66?3:d.reviews/max>.33?2:1;return `<li class="habit-day level-${level}" data-study-day="${d.date}" title="${label}: ${d.reviews} reviews"><span aria-hidden="true">${Number(d.date.slice(-2))}</span><span class="sr-only">${label}: ${d.reviews} reviews</span></li>`;}).join('')}</ul><div class="habit-legend"><span>${fmt(days[0].date)} – ${fmt(days.at(-1).date)}</span><span>Less <i class="level-0"></i><i class="level-1"></i><i class="level-2"></i><i class="level-3"></i> More</span></div><p>Every practice day counts. Small, regular sessions make room for lasting learning.</p></div></section>`;
  }

  function account(){
    const passwordForm=isDemo()?'<p class="demo-account-note">This is a fictional demo account. No real email address or password is needed.</p>'
      : `<details class="account-password"><summary>Change password</summary><form id="password-form">${passwordControl('current','Current password','current-password')}${passwordControl('password','New password','new-password',10)}${passwordControl('repeat','Confirm new password','new-password')}<p class="form-error" role="alert" data-error hidden></p><button class="button" type="submit">Change password</button></form></details>`;
    const deletion=isDemo()?'':`<section class="account-deletion" aria-labelledby="account-delete-title"><h3 id="account-delete-title">Delete account</h3><p>Permanently remove your account and saved learning data.</p><button class="button danger-outline" data-action="delete-account">Delete account</button></section>`;
    const download=!teacher()&&data.class?`<section class="account-data"><h3>Your learning record</h3><p>Keep a copy of your progress in ${esc(data.class.name)}. The CSV includes all 570 words and your saved review counts. It is a report, not a restorable account backup.</p><button class="button" data-action="export-personal">Download my progress</button></section>`:'';
    dialog('Your account',`<div class="dialog-body"><p class="info-note">${esc(session.user.email)} &middot; ${teacher()?'Teacher':'Student'}</p><form id="profile-form"><label class="dialog-field">Your name<input name="name" autocomplete="name" maxlength="80" value="${esc(data.profile.name)}" required></label><p class="form-error" role="alert" data-error hidden></p><button class="button" type="submit">Save name</button></form>${passwordForm}${download}${deletion}</div>`,`${teacher()&&data.class?'<button class="button" data-action="settings">Class settings</button>':''}<button class="button" data-action="help">How Words works</button><button class="button primary" data-action="close">Done</button>`);
  }
  function deleteAccount(){
    if(isDemo())return;
    dialog('Delete your account?',`<div class="dialog-body"><p>This permanently deletes <strong>${esc(session.user.email)}</strong>, your profile, class memberships, and all your practice history.</p>${teacher()?'<p class="deletion-warning">Every class you own will also be deleted, including its assignments and all students’ progress in those classes. Your students’ accounts and their other classes will remain.</p>':''}<p id="delete-account-warning">This cannot be undone. ${teacher()?'You can keep your account and download class reports first.':'Your teacher will no longer see your learning records.'}</p><form id="delete-account-form" aria-describedby="delete-account-warning">${passwordControl('current','Current password','current-password')}<label class="dialog-field">Type DELETE to confirm<input name="confirmation" autocomplete="off" autocapitalize="characters" spellcheck="false" required></label><p class="form-error" role="alert" data-error hidden></p></form></div>`,`<button class="button" data-action="account" autofocus>Keep my account</button><button class="button danger" type="submit" form="delete-account-form">Delete my account</button>`);
    $('dialog').querySelector('[data-action="account"]').focus();
  }
  async function submitAccountDeletion(fields){
    if(isDemo())throw Error('Real accounts cannot be deleted from the demo.');
    if(fields.get('confirmation')!=='DELETE')throw Error('Type DELETE exactly to confirm.');
    const user=session.user,form=$('delete-account-form'),config=window.WORDS_STUDIO_CONFIG,button=$('dialog').querySelector('[form="delete-account-form"]');
    // Keep this password check bound to the displayed account even if another
    // tab changes the main browser session while the request is in flight.
    const check=window.supabase.createClient(config.url,config.publishableKey,{auth:{storageKey:'words-account-deletion-check',persistSession:false,autoRefreshToken:false,detectSessionInUrl:false}});
    deletingAccount=true;button.textContent='Deleting…';$('dialog').querySelectorAll('button,input').forEach(control=>control.disabled=true);
    try{
      const login=await check.auth.signInWithPassword({email:user.email,password:String(fields.get('current'))});
      if(login.error)throw login.error;
      if(login.data.user?.id!==user.id)throw Error('Your account changed. Sign in again before deleting it.');
      const result=await check.rpc('ws_delete_account',{p_confirmation:'DELETE'});if(result.error)throw result.error;
      // The account is gone even if the network drops during sign-out.
      try{await client.auth.signOut({scope:'local'});}catch{}
      try{localStorage.removeItem('words-studio-classroom-auth');localStorage.removeItem('words-studio-classroom-auth-code-verifier');localStorage.removeItem('ws-active-class-'+user.id);localStorage.removeItem('words-session-size-'+user.id);localStorage.removeItem('words-practice-mode-'+user.id);sessionStorage.removeItem('ws-pending-join');}catch{}
      closeDialog();pendingEmail='';recoveryReady=false;authMode='login';
      history.replaceState(null,'',new URL('./',location.href));
      showAuth('Your account and saved learning data have been deleted.');
    }finally{
      deletingAccount=false;button.textContent='Delete my account';form.elements.current.value='';$('dialog').querySelectorAll('button,input').forEach(control=>control.disabled=false);
    }
  }
  function help(){dialog('A little stronger every day',`<div class="dialog-body help-copy">${teacher()?'<h3>Bring your class together</h3><p>Create a class and share its joining link or code. Students sign up as Student and join your class.</p><h3>Set a manageable goal</h3><p>Choose an assignment from words 1–570. You can edit or archive it later without removing practice records.</p><h3>Follow real progress</h3><p>Open a student’s row to see their practiced words, or export a class report. Filter for students who have not started, or sort by name, weekly practice, and progress. Archive a finished class in Class settings to pause joining and practice without deleting records. The dashboard refreshes every 20 seconds.</p>':'<h3>Join your class</h3><p>Use your teacher’s joining link or code. If you have more than one class, choose the class in the menu.</p><h3>Practice a few words</h3><p>Try to remember the meaning, reveal it, then choose Remembered or Review again. Two successful recalls move a word to Learned.</p><h3>Try a meaning quiz</h3><p>Choose the matching definition from four choices. Read the feedback, then save and continue. Correct choices count as remembered; other choices become words to revisit.</p><h3>Keep your habit</h3><p>Use the Word deck filters to find words in practice or due for review. Your weekly goal counts different words practiced, including words you revisit.</p>'}<p class="info-note">Your account and progress are saved in the cloud. Students see their own progress; the class teacher can see their students’ records. Practice is self-reported, not an exam score.</p></div>`,'<button class="button primary" data-action="close">Got it</button>');}

  function privacy(){dialog('Your data, in plain words',`<div class="dialog-body help-copy"><h3>What is saved</h3><p>${isDemo()?'This demo contains fictional names, assignments, and practice records. Changes are saved only in this browser. Resetting the demo does not affect a real account.':'Your account name, email address, class memberships, assignments, and word-practice records are stored in the cloud so you can use Words on different devices.'}</p><h3>Who can see it</h3><p>Students see their own practice records. A class teacher sees the names and practice results of students who joined their class. Other teachers cannot open that class’s records.</p><h3>You stay in control</h3><p>You can change your display name in Your account. ${isDemo()?'Reset demo restores the fictional records in this browser.':'Your account → Delete account permanently removes your account and learning records. For teachers, it also removes their classes, assignments, and student progress in those classes.'} Practice answers are self-reported learning records, not exam results.</p></div>`,'<button class="button primary" data-action="close">Done</button>');}
  function reports(){
    const students=data.students,goal=data.class.weekly_goal,met=students.filter(s=>s.weekly>=goal).length,notStarted=students.filter(s=>!s.attempts).length,needs=students.filter(attention).length;
    return `${heading('See the habits behind the progress.','A practical view of how your class is learning.','<button class="button primary" data-action="export">Download class report</button>')}${metrics()}<div class="insight-grid"><section class="panel insight"><span class="eyebrow">WEEKLY GOAL</span><strong>${met}<small> / ${students.length}</small></strong><p>students reached ${goal} different words this week</p></section><section class="panel insight"><span class="eyebrow">A LITTLE SUPPORT</span><strong>${needs}</strong><p>students who may need another look or a nudge</p></section><section class="panel insight"><span class="eyebrow">GETTING STARTED</span><strong>${notStarted}</strong><p>students who have not practiced yet</p></section></div>${chart()}${practiceCalendar()}<section class="panel report-panel"><div class="panel-head"><h2>Progress toward this week’s goal</h2><span class="badge">${goal} words</span></div><div class="report-students">${students.map(s=>`<button data-student="${s.id}"><span class="report-person">${avatar(s)}<strong>${esc(s.name)}</strong></span><span class="report-goal"><span class="progress-track"><span style="width:${Math.min(100,s.weekly/goal*100)}%"></span></span><small>${s.weekly} / ${goal}</small></span><span class="badge ${s.weekly>=goal?'green':''}">${s.weekly>=goal?'Goal reached':s.attempts?'In progress':'Not started'}</span></button>`).join('')||'<p class="empty-small">Your students’ goals will appear after they join.</p>'}</div><p class="report-note">Practice is self-reported. Use these patterns to guide support, alongside your classroom observations.</p></section>${trouble()}`;
  }
  function exportReport(){
    if(!teacher()||!data.class)return;
    const rows=[['Student','Class','Report date','Learned / 570','In practice','Due reviews','Weekly words','Weekly goal','Practice accuracy (self-reported)','Last practice date'],
      ...data.students.map(student=>[student.name,data.class.name,schoolDay(),student.learned,student.learning,student.due||0,student.weekly,data.class.weekly_goal,
        student.attempts?student.accuracy+'%':'Not started',student.last_at?localDay(new Date(student.last_at)):'Not started'])];
    downloadCSV(rows,'words-'+reportClassName()+'-'+schoolDay()+'.csv');
  }
  const reportClassName=()=>data.class.name.toLowerCase().replace(/[^a-z0-9]+/g,'-').replace(/^-|-$/g,'')||'class';
  async function exportMyProgress(){
    if(teacher()||!data.class)return;
    const owner=session.user.id,classId=data.class.id;
    await refreshPracticeSummary();
    if(session?.user.id!==owner||data?.class?.id!==classId)return;
    if(studyNeedsRefresh)throw Error('Your latest progress could not refresh. Reconnect, then try downloading again.');
    const progress=new Map(data.wordProgress.map(word=>[word.word_index,word]));
    const rows=[['Class','Report date','Word number','Word','Progress','Saved reviews','Remembered reviews','Next review (Berlin time)'],
      ...deck.map((word,index)=>{const saved=progress.get(index+1);return [data.class.name,schoolDay(),index+1,word.word,
        saved?.status==='learned'?'Learned':saved?'In practice':'Not started',saved?.total_reviews||0,saved?.correct_reviews||0,
        saved?.due_at?new Date(saved.due_at).toLocaleString('en-GB',{timeZone:'Europe/Berlin',dateStyle:'short',timeStyle:'short'}):'Not scheduled'];})];
    downloadCSV(rows,'words-my-progress-'+reportClassName()+'-'+schoolDay()+'.csv');
  }
  function downloadCSV(rows,filename){
    const csv=window.WordsReports.csv(rows);
    const url=URL.createObjectURL(new Blob(['\uFEFF',csv],{type:'text/csv;charset=utf-8;'})),link=document.createElement('a');
    link.href=url;link.download=filename;
    link.click();setTimeout(()=>URL.revokeObjectURL(url),1000);
  }

  document.addEventListener('click',async event=>{

    const target=event.target.closest('button,a,tr[data-student]');if(!target)return;

    if(target.dataset.passwordToggle){
      const input=$(target.dataset.passwordToggle);if(!input)return;
      const visible=input.type==='password';input.type=visible?'text':'password';
      target.textContent=visible?'Hide':'Show';target.setAttribute('aria-pressed',String(visible));target.setAttribute('aria-label',(visible?'Hide ':'Show ')+target.dataset.passwordLabel);return;
    }
    if(target.dataset.authMode){pendingEmail=$('auth-form')?.elements.email?.value||pendingEmail;authMode=target.dataset.authMode;showAuth();return;}

    if(target.dataset.go){event.preventDefault();history.replaceState(null,'','#'+target.dataset.go);navigate(target.dataset.go);return;}

    if(target.dataset.student){await showStudent(target.dataset.student,target.dataset.assignmentReport);return;}
    if(target.dataset.action==='clear-assignment-search'){assignmentSearch='';assignmentFilter='all';render();$('assignment-search').focus();return;}
    if(target.dataset.assignmentProgress){await showAssignmentProgress(target.dataset.assignmentProgress);return;}
    if(target.dataset.action==='more-assignment-students'&&assignmentProgressDetails){const previous=assignmentProgressDetails.limit;assignmentProgressDetails.limit+=30;renderAssignmentStudents(false);$('assignment-students').querySelectorAll('.assignment-student')[previous]?.focus();return;}
    if(target.dataset.assignmentView){assignmentArchived=target.dataset.assignmentView==='archived';assignmentFilter='all';render();return;}
    if(target.dataset.assignmentFilter){assignmentFilter=target.dataset.assignmentFilter;render();$('main').querySelector(`[data-assignment-filter="${assignmentFilter}"]`)?.focus({preventScroll:true});return;}
    if(target.dataset.editAssignment){assignmentForm(target.dataset.editAssignment);return;}
    if(target.dataset.archiveAssignment){target.disabled=true;try{await rpc('ws_archive_assignment',{p_assignment_id:target.dataset.archiveAssignment,p_archived:target.dataset.archived==='true'});closeDialog();view='assignments';await reloadWorkspace();toast('Assignment '+(target.dataset.archived==='true'?'archived':'restored'));}catch(e){target.disabled=false;toast(errorText(e));}return;}

    if(target.dataset.quizChoice){chooseQuiz(Number(target.dataset.quizChoice));return;}
    if(target.dataset.speakWord){speakWord(Number(target.dataset.speakWord));return;}
    if(target.dataset.practiceWord){startPractice(null,[Number(target.dataset.practiceWord)]);return;}
    if(target.dataset.word){showWord(Number(target.dataset.word));return;}

    if(target.dataset.practiceAssignment){startPractice(target.dataset.practiceAssignment);return;}

    if(target.dataset.assignment){showAssignment(target.dataset.assignment);return;}

    if(target.dataset.filter){filter=target.dataset.filter;page=1;render();$('main').querySelector(`[data-filter="${filter}"]`)?.focus({preventScroll:true});return;}

    if(target.dataset.page){page=Number(target.dataset.page);rows();return;}

    if(target.dataset.review){await recordReview(target.dataset.review);return;}

    if(target.id==='mobile-menu'){mobileNavigation(!$('sidebar').classList.contains('open'));return;}
    if(target.id==='sidebar-close'){mobileNavigation(false);return;}

    if(target.id==='class-add'){classForm();return;}

    if(target.id==='account-button'){account();return;}

    if(target.id==='refresh-button'){target.disabled=true;try{await reloadWorkspace();}catch{}finally{target.disabled=false;}return;}

    if(target.id==='logout-button'){if(isDemo()){location.href=new URL('../classroom/',location.href);return;}authMode='login';const result=await client.auth.signOut({scope:'local'});if(result.error){toast(errorText(result.error));return;}showAuth();return;}

    if(target.dataset.action==='export-assignment'){exportAssignmentProgress();return;}
    if(target.dataset.action==='clear-assignment-filters'&&assignmentProgressDetails){$('assignment-student-search').value='';$('assignment-student-filter').value='all';renderAssignmentStudents();$('assignment-student-search').focus();return;}
    switch(target.dataset.action){

      case 'close':closeDialog();break;
      case 'account':account();break;
      case 'delete-account':deleteAccount();break;
      case 'reload':location.reload();break;

      case 'invite':invite();break;
      case 'rotate-code':rotateCode();break;
      case 'help':help();break;
      case 'privacy':privacy();break;
      case 'study-options':studyOptions();break;
      case 'review-due':startPractice(null,null,'recall','due');break;
      case 'practice-new':startPractice(null,null,'recall','new');break;
      case 'repeat-missed':{const missed=practice?.answers.filter(a=>a.answer==='again').map(a=>a.index)||[],mode=practice?.mode||'recall';startPractice(null,missed,mode);break;}

      case 'settings':classForm(true);break;

      case 'new-assignment':assignmentForm();break;

      case 'clear-roster':filter='all';search='';page=1;render();$('student-search')?.focus();break;
      case 'export-personal':target.disabled=true;try{await exportMyProgress();}catch(error){toast(errorText(error));}finally{target.disabled=false;}break;
      case 'more-words':wordLimit+=18;words();break;

      case 'practice':startPractice();break;
      case 'quiz':startPractice(null,null,'quiz');break;
      case 'quiz-next':if(practice&&practice.choice!==null)await recordReview(practice.choice===practice.queue[practice.position]?'remembered':'again');break;
      case 'archive-class':archiveClassDialog();break;

      case 'reveal':if(practice){practice.revealed=true;renderPractice();}break;

      case 'export':exportReport();break;

      case 'copy-code':case 'copy-invite':{const text=target.dataset.action==='copy-code'?data.class.join_code:new URL('./?join='+data.class.join_code,location.href).href;try{await navigator.clipboard.writeText(text);toast('Copied to clipboard');}catch{toast('Select and copy the class code shown above.');}break;}

    }

  });

  document.addEventListener('input',event=>{if(event.target.id==='assignment-search'){assignmentSearch=event.target.value;renderAssignmentList();return;}if(event.target.id==='assignment-student-search')renderAssignmentStudents();if(event.target.id==='student-word-search')studentWords();if(event.target.closest('#assignment-form')&&['start','count'].includes(event.target.name))assignmentPreview();if(event.target.id==='student-search'){search=event.target.value;page=1;rows();}if(event.target.id==='word-search'){wordSearch=event.target.value;wordLimit=18;words();}});

  document.addEventListener('change',async event=>{if(event.target.id==='assignment-status-filter'){assignmentFilter=event.target.value;renderAssignmentList();return;}if(event.target.id==='assignment-sort'){assignmentSort=event.target.value;renderAssignmentList();return;}if(['assignment-student-filter','assignment-student-sort'].includes(event.target.id)){renderAssignmentStudents();return;}if(event.target.id==='student-word-filter'){studentWords();return;}if(event.target.id==='roster-sort'){rosterSort=event.target.value;page=1;rows();return;}if(event.target.id==='word-filter'){wordFilter=event.target.value;wordLimit=18;words();return;}if(event.target.id==='class-select'){view='overview';search='';filter='all';try{await openWorkspace(event.target.value);}catch(e){banner(errorText(e));}}});

  document.addEventListener('submit',async event=>{

    const form=event.target;event.preventDefault();const fields=new FormData(form);

    if(form.id==='auth-form')await busy(form,()=>submitAuth(fields));
    if(form.id==='delete-account-form')await busy(form,()=>submitAccountDeletion(fields));
    if(form.id==='onboarding-form'||form.id==='class-form')await busy(form,async()=>{
      const result=teacher()?await rpc('ws_save_class',{p_class_id:form.dataset.writeId,p_name:String(fields.get('name')).trim(),p_goal:Number(fields.get('goal'))}):await rpc('ws_join_class',{p_code:String(fields.get('code'))});
      view='overview';
      try{await openWorkspace(result.id);}
      catch{throw Error(teacher()?'Your class is saved, but it could not load. Retry to open it; this will keep the same class.':'You joined the class, but it could not load. Retry to open it.');}
      closeDialog();
    });

    if(form.id==='assignment-form')await busy(form,async()=>{
      const start=Number(fields.get('start')),count=Number(fields.get('count'));
      if(start+count-1>570)throw Error('This range goes beyond word 570.');
      await rpc('ws_save_assignment',{p_assignment_id:form.dataset.writeId,p_class_id:form.dataset.classId,p_title:String(fields.get('title')).trim(),p_start:start,p_count:count,p_due:fields.get('due'),p_instructions:String(fields.get('instructions')||'').trim()});
      closeDialog();view='assignments';assignmentSearch='';assignmentFilter='all';
      try{await reloadWorkspace();toast('Assignment saved');}
      catch{banner('Your assignment is saved. The classroom could not refresh. Use Refresh to load the latest assignments.');}
    });

    if(form.id==='study-options-form')await busy(form,async()=>{const size=Number(fields.get('size')),focus=String(fields.get('focus'));if(![5,10,20].includes(size)||!['mixed','due','new'].includes(focus))throw Error('Choose a practice focus and a 5, 10, or 20-word session.');preferredSessionSize=size;preferredPracticeMode=focus;try{localStorage.setItem('words-session-size-'+session.user.id,String(size));localStorage.setItem('words-practice-mode-'+session.user.id,focus);}catch{}closeDialog();render();toast('Practice options updated');});
    if(form.id==='profile-form')await busy(form,async()=>{const name=String(fields.get('name')).trim();if(!name)throw Error('Enter a name to save.');await rpc('ws_update_profile',{p_name:name});await reloadWorkspace();closeDialog();toast('Name updated');});
    if(form.id==='archive-class-form')await busy(form,async()=>{const archived=!data.class.archived;await rpc('ws_archive_class',{p_class_id:data.class.id,p_archived:archived});closeDialog();await reloadWorkspace();toast(archived?'Class archived. Progress preserved.':'Class restored');});
    if(form.id==='rotate-code-form')await busy(form,async()=>{await rpc('ws_rotate_join_code',{p_class_id:data.class.id});await reloadWorkspace();invite();});
    if(form.id==='password-form')await busy(form,async()=>{if(fields.get('password')!==fields.get('repeat'))throw Error('The new passwords do not match.');const login=await client.auth.signInWithPassword({email:session.user.email,password:String(fields.get('current'))});if(login.error)throw login.error;const updated=await client.auth.updateUser({password:String(fields.get('password')),current_password:String(fields.get('current'))});if(updated.error)throw updated.error;closeDialog();toast('Password updated');});

  });

  document.addEventListener('keydown',event=>{if(practice?.mode==='quiz'&&$('dialog').open&&practice.position<practice.queue.length&&!['INPUT','SELECT','TEXTAREA'].includes(event.target.tagName)){if(['1','2','3','4'].includes(event.key)||(event.key==='Enter'&&practice.choice!==null)){event.preventDefault();if(event.repeat)return;if(practice.choice===null&&practice.options&&/^[1-4]$/.test(event.key))chooseQuiz(practice.options[Number(event.key)-1]);else if(event.key==='Enter'&&practice.choice!==null)recordReview(practice.choice===practice.queue[practice.position]?'remembered':'again');return;}}if(practice?.mode!=='quiz'&&practice&&$('dialog').open&&practice.position<practice.queue.length&&!['INPUT','SELECT','TEXTAREA'].includes(event.target.tagName)){if(event.repeat){if([' ','1','2'].includes(event.key))event.preventDefault();return;}if(event.key===' '&&!practice.revealed&&!event.target.closest('[data-speak-word]')){event.preventDefault();practice.revealed=true;renderPractice();return;}if(practice.revealed&&['1','2'].includes(event.key)){event.preventDefault();recordReview(event.key==='1'?'again':'remembered');return;}}const row=event.target.closest('tr[data-student]');if(row&&['Enter',' '].includes(event.key)){event.preventDefault();showStudent(row.dataset.student);}if(event.key==='Escape'&&$('sidebar').classList.contains('open'))mobileNavigation(false);});

  $('dialog').addEventListener('cancel',event=>{if(deletingAccount||practice?.saving)event.preventDefault();});
  $('dialog').addEventListener('close',()=>{
    if($('dialog').open)return;
    const opener=dialogOpener;dialogOpener=null;
    window.speechSynthesis?.cancel();practice=null;studentWordDetails=null;delete $('dialog').dataset.studentId;
    refreshPracticeSummary().finally(()=>requestAnimationFrame(()=>{
      if($('dialog').open||$('workspace').hidden)return;
      if(narrowNavigation.matches&&opener?.closest('#sidebar')&&!$('sidebar').classList.contains('open'))$('mobile-menu').focus({preventScroll:true});
      else if(opener?.isConnected&&!opener.closest('[inert]')&&getComputedStyle(opener).visibility!=='hidden')opener.focus({preventScroll:true});
      else $('main').focus({preventScroll:true});
    }));
  });
  $('modal-backdrop').onclick=()=>mobileNavigation(false);
  const narrowNavigation=matchMedia('(max-width:960px)');
  narrowNavigation.addEventListener('change',event=>{if(!event.matches)mobileNavigation(false,false);});
  document.addEventListener('keydown',event=>{
    if(event.key!=='Tab'||!narrowNavigation.matches||!$('sidebar').classList.contains('open')||$('dialog').open)return;
    const controls=[...$('sidebar').querySelectorAll('a,button:not(:disabled),select:not(:disabled)')].filter(el=>el.getClientRects().length),first=controls[0],last=controls.at(-1);
    if(event.shiftKey&&document.activeElement===first){event.preventDefault();last.focus();}
    else if(!event.shiftKey&&document.activeElement===last){event.preventDefault();first.focus();}
  });

  window.addEventListener('offline',()=>{if(session&&data){banner('You’re offline. Reconnect before saving new answers. Your previously saved progress stays in the cloud.');$('cloud-status').textContent='Offline';$('cloud-status').dataset.state='error';}});
  window.addEventListener('online',()=>{if(session&&data&&!practice?.saving)reloadWorkspace().catch(()=>{});});

  window.addEventListener('hashchange',()=>{if(data)navigate(location.hash.slice(1)||'overview');});

  setInterval(()=>{if(session&&data?.class&&!document.hidden&&!$('dialog').open&&!['INPUT','SELECT','TEXTAREA'].includes(document.activeElement?.tagName))reloadWorkspace().catch(()=>{});},20000);

  (async()=>{

    try{

      const config=window.WORDS_STUDIO_CONFIG;if(!config?.url||!config?.publishableKey||!window.supabase)throw Error('Classroom setup is incomplete. Please try again later.');

      if(!window.WordsStudy||!window.WordsReports)throw Error('Part of Words could not load. Refresh to try again.');
      const fragment=new URLSearchParams(location.hash.slice(1));
      const recoveryRequested=!isDemo()&&(fragment.get('type')==='recovery'||new URLSearchParams(location.search).get('auth')==='recovery');
      const linkError=!isDemo()&&(fragment.get('error_description')||new URLSearchParams(location.search).get('error_description'));
      let recoveryEvent=false,initialized=false;
      client=window.supabase.createClient(config.url,config.publishableKey,{auth:{storageKey:'words-studio-classroom-auth',persistSession:true,autoRefreshToken:true,detectSessionInUrl:true}});
      client.auth.onAuthStateChange((event,next)=>{
        if(event==='PASSWORD_RECOVERY'){recoveryEvent=true;recoveryReady=!!next;authMode='reset';if(initialized)setTimeout(()=>showAuth(),0);}
        else if(event==='SIGNED_OUT')setTimeout(()=>{if(!$('workspace').hidden)requestSignIn();},0);
        else if(event==='SIGNED_IN'&&initialized&&!session&&next&&authMode!=='reset')setTimeout(()=>{if(!session&&authMode!=='reset')openWorkspace().catch(e=>{showAuth();authError(errorText(e));});},0);
      });
      const response=await fetch('./academic_words.json');if(!response.ok)throw Error('The word deck could not load. Refresh to try again.');deck=await response.json();if(deck.length!==570)throw Error('The word deck is incomplete.');
      const current=(await client.auth.getSession()).data.session;initialized=true;
      if(linkError){history.replaceState(null,'',new URL('./',location.href));authMode='forgot';showAuth();authError('This email link is expired or invalid. '+(config.emailDeliveryReady?'Request a new link below.':'Email recovery is not available yet. Ask your teacher for help signing in.'));}
      else if(recoveryRequested||recoveryEvent){recoveryReady=!!current&&(recoveryEvent||await hasRecentEmailAuthentication(current));authMode=recoveryReady?'reset':'forgot';showAuth(recoveryReady?'':'Open a valid reset link from your email, or request a new one.');}
      else{view=location.hash.slice(1)||'overview';if(current)await openWorkspace();else showAuth();}
    }catch(error){showAuth();authError(errorText(error));if(!client||deck.length!==570){$('auth-form').querySelector('[type=submit]')?.setAttribute('disabled','');const retry=document.createElement('button');retry.type='button';retry.className='button primary full-button';retry.dataset.action='reload';retry.textContent='Try opening Words again';$('auth-form').append(retry);}}

  })();

})();
