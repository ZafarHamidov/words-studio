// Isolated design fixtures. No real accounts, credentials, or database writes.
const { test, expect } = require('@playwright/test');
const fs = require('node:fs');
const deck = JSON.parse(fs.readFileSync('data/academic_words.json', 'utf8'));

function fixture(role) {
  const now = new Date();
  const student = { id: 'student', name: 'Alex Morgan', learned: 82, learning: 16, attempts: 196, accuracy: 92, weekly: 12, streak: 4, daysAgo: 0, last_at: now.toISOString() };
  const classroom = { id: 'classroom', name: 'English B2', teacher_id: 'teacher', weekly_goal: 35, join_code: 'WORDS12345' };
  return {
    profile: { id: role, name: role === 'teacher' ? 'Sam Taylor' : student.name, role },
    class: classroom,
    classes: [{ id: classroom.id, name: classroom.name }],
    students: role === 'teacher' ? [student,
      { ...student, id: 'sam', name: 'Sam Walker', learned: 42, learning: 11, weekly: 18, accuracy: 73, attempts: 120, streak: 2 },
      { ...student, id: 'jordan', name: 'Jordan Lee', learned: 0, learning: 0, weekly: 0, attempts: 0, streak: 0, last_at: null },
    ] : [student],
    assignments: [{ id: 'assignment', title: 'Academic essentials', start: 81, count: 35, due: '2027-01-15', type: 'Active', archived: false, complete: role === 'teacher' ? 1 : 0 }],
    activity: [10, 5, 0, 9, 14, 2, 31].map((reviews, i) => {
      const d = new Date(now); d.setDate(d.getDate() - 6 + i);
      return { date: new Intl.DateTimeFormat('en-CA', { timeZone: 'Europe/Berlin' }).format(d), reviews };
    }),
    wordProgress: role === 'teacher' ? [] : Array.from({ length: 98 }, (_, i) => ({
      word_index: i + 1, status: i < 82 ? 'learned' : 'learning', due_at: new Date(i < 82 ? now.getTime() + 86400000 : now.getTime() - 3600000).toISOString(), total_reviews: 2, correct_reviews: i < 82 ? 2 : 1,
    })),
    troubleWords: [{ word_index: 84, missed: 35, attempts: 12 }, { word_index: 103, missed: 25, attempts: 8 }],
  };
}

async function open(page, role = null, path = '', failReview = false, counts = null, overrides = {}) {
  const state = fixture(role || 'student');
  Object.assign(state,overrides);
  if(counts)state.students=state.students.slice(0,counts.length).map((student,i)=>({...student,...counts[i]}));
  await page.route('**/classroom/config.js',route=>route.fulfill({contentType:'application/javascript',body:"window.WORDS_STUDIO_CONFIG={url:'https://fixture.invalid',publishableKey:'fixture',emailDeliveryReady:false};"}));
  await page.route('**/classroom/supabase.js', route => route.fulfill({ contentType: 'application/javascript', body: `
    (() => {
      let state = ${JSON.stringify(state)}, session = ${role ? `{user:{id:${JSON.stringify(role)},email:'fixture@example.com'}}` : 'null'}, callback;
      window.fixtureReviews = [];
      window.fixtureDashboardCalls = 0;
      window.fixtureAssignmentSaves = [];
      window.fixtureClassSaves=[];
      window.fixturePasswordUpdates = [];
      window.fixturePasswordChecks = [];
      window.fixtureJoins = [];
      window.fixtureReportCalls=0;
      let failedReview = false;
      window.supabase = {createClient:() => ({
        auth:{getSession:async()=>({data:{session}}),onAuthStateChange:fn=>{callback=fn;},signOut:async()=>{session=null;callback?.('SIGNED_OUT',null);return {error:null};},signInWithPassword:async args=>{window.fixturePasswordChecks.push(args);return {error:args.password==='wrong-current'?{message:'Invalid login credentials'}:null};},updateUser:async args=>{window.fixturePasswordUpdates.push(args);return {error:null};}},
        rpc:async(name,args)=>{
          if(name==='ws_save_class'){
            window.fixtureClassSaves.push(args);
            const existing=state.classes.find(c=>c.id===args.p_class_id);
            if(!existing){state.classes.push({id:args.p_class_id,name:args.p_name});state.students=[];state.assignments=[];}
            state.class={...(state.class?.id===args.p_class_id?state.class:{}),id:args.p_class_id,name:args.p_name,weekly_goal:args.p_goal,teacher_id:'teacher',join_code:'RETRYCODE'};
            state.classes.find(c=>c.id===args.p_class_id).name=args.p_name;
            if(window.fixtureLoseClassResponse){window.fixtureLoseClassResponse=false;return {data:null,error:{message:'Network connection lost'}};}
            return {data:structuredClone(state.class),error:null};
          }
          if(name==='ws_assignment_progress'){
            window.fixtureReportCalls++;
            if(window.fixtureReportNewMember&&!state.students.some(s=>s.id==='late-joiner'))state.students.push({...state.students[0],id:'late-joiner',name:'Late Learner',learned:0,learning:0,attempts:0,weekly:0,streak:0});
            if(window.fixtureFailNextReport){window.fixtureFailNextReport=false;return {data:null,error:{message:'Network connection lost'}};}
            const a=state.assignments.find(a=>a.id===args.p_assignment_id);
            const report={class_id:state.class.id,assignment:{...a,title:window.fixtureReportTitle||a.title},generated_at:new Date().toISOString(),students:state.students.map(s=>{const learned=Math.min(s.learned,a.count);return {...s,learned,learning:Math.min(s.learning,a.count-learned),due:s.due||0};})};
            if(window.fixtureDelayNextReport){window.fixtureDelayNextReport=false;await new Promise(resolve=>window.releaseAssignmentReport=resolve);}
            return {data:structuredClone(report),error:null};
          }
          if(name==='ws_student_words'){
            const result=structuredClone(window.fixtureStudentResponse||[]);
            if(window.fixtureDelayNextStudentDetails){window.fixtureDelayNextStudentDetails=false;await new Promise(resolve=>window.releaseStudentDetails=resolve);}
            return {data:result,error:null};
          }
          if(name==='ws_join_class'){window.fixtureJoins.push(args);return {data:{id:state.class.id},error:null};}
          if(name==='ws_save_assignment'){
            window.fixtureAssignmentSaves.push(args);
            let a=state.assignments.find(a=>a.id===args.p_assignment_id);
            if(!a){a={id:args.p_assignment_id,archived:false,complete:0,type:'Active'};state.assignments.push(a);}
            Object.assign(a,{title:args.p_title,start:args.p_start,count:args.p_count,due:args.p_due,instructions:args.p_instructions});
            if(window.fixtureLoseAssignmentResponse){window.fixtureLoseAssignmentResponse=false;return {data:null,error:{message:'Network connection lost'}};}
            return {data:structuredClone(a),error:null};
          }
          if(name==='ws_review'){
            window.fixtureReviews.push(args);
            if(window.fixtureDelayNextReview){window.fixtureDelayNextReview=false;await new Promise(resolve=>window.releaseReview=resolve);}
            if(${failReview}&&!failedReview){failedReview=true;return {data:null,error:{message:'Network connection lost'}};}
            return {data:{saved:true},error:null};
          }
          if(name==='ws_dashboard'){
            window.fixtureDashboardCalls++;
            if(args.p_class_id&&!state.classes.some(c=>c.id===args.p_class_id))return {data:null,error:{code:'42501',message:'Class not found'}};
            if(window.fixtureMissingProfile)return {data:null,error:{code:'22023',message:'Account profile missing'}};
            if(window.fixtureFailNextDashboard){window.fixtureFailNextDashboard=false;return {data:null,error:{message:'Network connection lost'}};}
            return {data:structuredClone(state),error:null};
          }
          return {data:[],error:null};
        }
      })};
    })();` }));
  await page.goto('/classroom/' + path);
  await (role ? page.locator('#workspace') : page.locator('#auth-form')).waitFor({ state: 'visible' });
}

async function noOverflow(page) {
  expect(await page.evaluate(() => document.documentElement.scrollWidth <= innerWidth)).toBe(true);
}

test('class accuracy uses exact reviews before rounding the combined result',async({page})=>{
  await open(page,'teacher','',false,[
    {attempts:30,correct:7,accuracy:23},
    {attempts:10,correct:2,accuracy:20},
  ]);
  // Nine correct reviews out of forty is 22.5%; rounded student percentages would give 22%.
  await expect(page.locator('.metric-number').nth(3)).toHaveText('23%');
});

test('deck loading failures and expired recovery links show useful errors without crashing',async({page})=>{
  const errors=[];page.on('pageerror',error=>errors.push(error.message));
  await page.route('**/classroom/academic_words.json',route=>route.fulfill({status:503,body:'Unavailable'}));
  await open(page);
  await expect(page.locator('#auth-form [data-error]')).toContainText('word deck could not load');
  await expect(page.locator('#auth-form [type=submit]')).toBeDisabled();
  await expect(page.locator('[data-action=reload]')).toBeVisible();
  await page.unroute('**/classroom/academic_words.json');
  await page.goto('/classroom/?auth=recovery#error_description=Email+link+has+expired');
  await expect(page.locator('#auth-form [data-error]')).toContainText('expired or invalid');
  await expect(page.locator('#auth-form')).toContainText('Email recovery is not available yet');
  expect(new URL(page.url()).hash).toBe('');
  expect(errors).toEqual([]);
});

test('a missing reporting module offers a reload instead of a broken classroom',async({page})=>{
  const errors=[];page.on('pageerror',error=>errors.push(error.message));
  await page.route('**/classroom/report-model.js',route=>route.fulfill({contentType:'application/javascript',body:'/* temporarily unavailable */'}));
  await open(page);
  await expect(page.locator('#auth-form [data-error]')).toContainText('Part of Words could not load');
  await expect(page.locator('#auth-form [type=submit]')).toBeDisabled();
  await expect(page.locator('[data-action=reload]')).toBeVisible();
  expect(errors).toEqual([]);
});

test('assignment search combines word ranges, overdue filters and sorting without losing focus',async({page})=>{
  const assignments=[
    {id:'later',title:'Reading focus',instructions:'Write five sentences',start:100,count:10,due:'2027-01-15',type:'Active',complete:0},
    {id:'late',title:'First five',start:1,count:5,due:'2026-11-30',type:'Closed',complete:0},
    {id:'done',title:'Completed reading',start:100,count:10,due:'2026-11-29',type:'Completed',complete:3},
    {id:'old',title:'Previous set',start:100,count:10,due:'2026-11-20',type:'Archived',archived:true,complete:1},
  ];
  await open(page,'teacher','',false,null,{assignments});
  await page.locator('#navigation [data-go=assignments]').click();
  await expect(page.locator('.assignment-card').first()).toContainText('First five');
  await page.locator('#assignment-search').fill(' #105 ');
  await expect(page.locator('#assignment-search')).toBeFocused();
  await expect(page.locator('.assignment-card')).toHaveCount(2);
  await expect(page.locator('#assignment-list-count')).toHaveText('2 of 3 assignments');
  await page.locator('#assignment-search').fill('sentences');
  await expect(page.locator('.assignment-card')).toHaveCount(1);
  await page.locator('#assignment-search').fill('');
  await page.locator('#assignment-status-filter').selectOption('overdue');
  await expect(page.locator('.assignment-card')).toHaveCount(1);
  await expect(page.locator('.assignment-card')).toContainText('First five');
  await page.locator('#assignment-search').fill('reading');
  await page.getByRole('button',{name:'Clear filters',exact:true}).click();
  await expect(page.locator('.assignment-card')).toHaveCount(3);
  await expect(page.locator('#assignment-search')).toBeFocused();
  await page.locator('#assignment-sort').selectOption('newest');
  await expect(page.locator('.assignment-card').first()).toContainText('Reading focus');
  await page.locator('[data-assignment-view=archived]').click();
  await expect(page.locator('.assignment-card')).toHaveCount(1);
  await expect(page.locator('.assignment-card')).toContainText('Previous set');
});

test('dictionary examples retain the meaning and part of speech supplied by their source',async({page})=>{
  await open(page,'student');
  await page.locator('#navigation [data-go=deck]').click();
  for(const name of ['abstract','commission']){
    await page.locator('#word-search').fill(name);
    const word=deck.find(w=>w.word===name),index=deck.indexOf(word)+1;
    await page.locator(`[data-word="${index}"]`).click();
    const sentence=await page.locator('.example-sentence').innerText();
    const use=word.definition_data.meanings.flatMap(m=>m.definitions.map(d=>({...d,pos:m.partOfSpeech}))).find(d=>d.example===sentence);
    expect(use).toBeTruthy();
    await expect(page.locator('.example-meaning')).toHaveText(use.definition);
    await expect(page.locator('.dictionary-use>.eyebrow')).toContainText(use.pos);
    await expect(page.locator('.dictionary-sources a').first()).toHaveAttribute('href',word.definition_data.source_urls?.[0]||word.dictionary_url);
    await page.keyboard.press('Escape');
  }
});

test('sign-in and signup keep clear controls and Student default at every size', async ({ page }) => {
  await open(page);
  await expect(page.getByRole('heading', { name: 'Welcome back.' })).toBeVisible();
  await expect(page.locator('.auth-story')).toBeVisible();
  await expect(page.locator('.auth-story-demo')).toHaveAttribute('href','../demo/');
  const password=page.locator('#auth-form input[name=password]');
  await password.fill('example-password');
  await page.locator('[data-password-toggle]').click();
  await expect(password).toHaveAttribute('type','text');
  await expect(password).toHaveValue('example-password');
  await page.locator('[data-password-toggle]').click();
  await expect(password).toHaveAttribute('type','password');
  expect((await page.locator('.auth-story').boundingBox()).x).toBe(0);
  await noOverflow(page);
  await page.screenshot({ path: 'output/design/auth-desktop.png', fullPage: true });
  await page.getByRole('button', { name: 'Create account', exact: true }).click();
  await expect(page.locator('select[name=role]')).toHaveValue('student');
  await page.setViewportSize({ width: 390, height: 844 });
  await noOverflow(page);
  await expect(page.locator('#auth-form button[type=submit]')).toBeVisible();
  await page.screenshot({ path: 'output/design/signup-mobile.png', fullPage: true });
});

test('password changes require matching confirmation before contacting the account service',async({page})=>{
  await open(page,'student');
  await page.locator('#account-button').click();
  await page.locator('.account-password summary').click();
  await page.locator('#password-form input[name=current]').fill('example-current');
  await page.locator('#password-form input[name=password]').fill('example-new-password');
  await page.locator('#password-form input[name=repeat]').fill('different-password');
  await page.locator('#password-form [type=submit]').click();
  await expect(page.locator('#password-form [data-error]')).toHaveText('The new passwords do not match.');
  expect(await page.evaluate(()=>window.fixturePasswordUpdates)).toEqual([]);
  await page.locator('#password-form input[name=repeat]').fill('example-new-password');
  await page.locator('#password-form input[name=current]').fill('wrong-current');
  await page.locator('#password-form [type=submit]').click();
  await expect(page.locator('#password-form [data-error]')).toHaveText('The email or password is incorrect.');
  expect(await page.evaluate(()=>window.fixturePasswordUpdates)).toEqual([]);
  await page.locator('#password-form input[name=current]').fill('example-current');
  await page.locator('#password-form [type=submit]').click();
  await expect(page.locator('#dialog')).not.toBeVisible();
  expect(await page.evaluate(()=>window.fixturePasswordUpdates)).toEqual([{password:'example-new-password',current_password:'example-current'}]);
});

test('assignment retries keep one write ID and display teacher instructions as text',async({page})=>{
  await open(page,'teacher');
  await page.locator('#navigation [data-go=assignments]').click();
  await page.locator('[data-action=new-assignment]').click();
  await page.locator('#assignment-form input[name=title]').fill('Reading follow-up');
  const instructions='Use five words in sentences.\n<img src=x onerror=alert(1)>';
  await page.locator('#assignment-form textarea[name=instructions]').fill(instructions);
  await page.evaluate(()=>window.fixtureLoseAssignmentResponse=true);
  await page.locator('button[form=assignment-form]').click();
  await expect(page.locator('#assignment-form [data-error]')).toContainText('connection');
  await page.locator('button[form=assignment-form]').click();
  const card=page.locator('.assignment-card').filter({hasText:'Reading follow-up'});
  await expect(card).toHaveCount(1);
  await expect(card.locator('.assignment-note-preview')).toContainText('Teacher’s note');
  const saves=await page.evaluate(()=>window.fixtureAssignmentSaves);
  expect(saves).toHaveLength(2);expect(saves[0]).toEqual(saves[1]);
  await card.getByRole('button',{name:'View words',exact:true}).click();
  await expect(page.locator('.assignment-instructions p')).toHaveText(instructions);
  await expect(page.locator('.assignment-instructions img')).toHaveCount(0);
  await page.locator('.word-chip').first().click();
  await page.getByRole('button',{name:'Back to assignment',exact:true}).click();
  await expect(page.locator('.assignment-instructions p')).toHaveText(instructions);
  await page.getByRole('button',{name:'Edit assignment',exact:true}).click();
  await expect(page.locator('textarea[name=instructions]')).toHaveValue(instructions);
  await page.setViewportSize({width:390,height:844});
  await noOverflow(page);
  await page.screenshot({path:'output/design/assignment-instructions-mobile.png',fullPage:true});
});

test('archived class details stay readable without offering paused practice',async({page})=>{
  const state=fixture('student');state.class.archived=true;state.classes[0].archived=true;
  await open(page,'student','',false,null,state);
  await page.locator('#navigation [data-go=assignments]').click();
  await page.getByRole('button',{name:'View words',exact:true}).first().click();
  await expect(page.locator('#dialog')).toContainText('practice is paused');
  await expect(page.locator('[data-practice-assignment]')).toHaveCount(0);
  await page.locator('.word-chip').first().click();
  await expect(page.locator('.word-detail-heading')).toBeVisible();
  await expect(page.locator('[data-practice-word]')).toHaveCount(0);
  await page.getByRole('button',{name:'Back to assignment',exact:true}).click();
  await expect(page.locator('#dialog')).toContainText('practice is paused');
});

test('a summary refresh failure does not hide a successful assignment save',async({page})=>{
  await open(page,'teacher');
  await page.locator('#navigation [data-go=assignments]').click();
  await page.locator('[data-action=new-assignment]').click();
  await page.locator('#assignment-form input[name=title]').fill('Saved before reconnecting');
  await page.evaluate(()=>window.fixtureFailNextDashboard=true);
  await page.locator('button[form=assignment-form]').click();
  await expect(page.locator('#dialog')).not.toBeVisible();
  await expect(page.locator('#cloud-banner')).toContainText('Your assignment is saved.');
  await page.locator('#refresh-button').click();
  await expect(page.locator('.assignment-card').filter({hasText:'Saved before reconnecting'})).toHaveCount(1);
  await expect(page.locator('#cloud-banner')).not.toBeVisible();
  expect(await page.evaluate(()=>window.fixtureAssignmentSaves)).toHaveLength(1);
});

test('account initials preserve Unicode characters and trim names',async({page})=>{
  await open(page,'student','',false,null,{profile:{id:'student',role:'student',name:'  🎓 Zafar  '}});
  await expect(page.locator('#account-button .avatar')).toHaveText('🎓Z');
});

test('creating a class retries one ID after lost responses and failed classroom loads',async({page})=>{
  await open(page,'teacher');
  await page.locator('#class-add').click();
  await page.locator('#class-form input[name=name]').fill('Reading club');
  await page.evaluate(()=>window.fixtureLoseClassResponse=true);
  await page.locator('button[form=class-form]').click();
  await expect(page.locator('#class-form [data-error]')).toContainText('Check your connection');
  await page.evaluate(()=>window.fixtureFailNextDashboard=true);
  await page.locator('button[form=class-form]').click();
  await expect(page.locator('#class-form [data-error]')).toContainText('Your class is saved');
  await page.locator('button[form=class-form]').click();
  await expect(page.locator('#dialog')).not.toBeVisible();
  await expect(page.locator('#breadcrumb-class')).toHaveText('Reading club');
  await expect(page.locator('#class-select option').filter({hasText:'Reading club'})).toHaveCount(1);
  const saves=await page.evaluate(()=>window.fixtureClassSaves);
  expect(saves).toHaveLength(3);expect(saves[0]).toEqual(saves[1]);expect(saves[0]).toEqual(saves[2]);
});

test('first-class onboarding also keeps its write ID when saving is retried',async({page})=>{
  await open(page,'teacher','',false,null,{class:null,classes:[],students:[],assignments:[],wordProgress:[]});
  await page.locator('#onboarding-form input[name=name]').fill('First class');
  await page.evaluate(()=>window.fixtureLoseClassResponse=true);
  await page.locator('#onboarding-form [type=submit]').click();
  await expect(page.locator('#onboarding-form [data-error]')).toContainText('Check your connection');
  await page.locator('#onboarding-form [type=submit]').click();
  await expect(page.locator('#breadcrumb-class')).toHaveText('First class');
  const saves=await page.evaluate(()=>window.fixtureClassSaves);
  expect(saves).toHaveLength(2);expect(saves[0].p_class_id).toBe(saves[1].p_class_id);
});

test('a late response cannot replace a reopened assignment or student dialog',async({page})=>{
  await open(page,'teacher');
  await page.locator('#navigation [data-go=assignments]').click();
  await page.evaluate(()=>{window.fixtureDelayNextReport=true;window.fixtureReportTitle='Old report';});
  await page.getByRole('button',{name:'Student progress',exact:true}).first().click();
  await page.waitForFunction(()=>!!window.releaseAssignmentReport);
  await page.keyboard.press('Escape');
  await page.evaluate(()=>window.fixtureReportTitle='Latest report');
  await page.getByRole('button',{name:'Student progress',exact:true}).first().click();
  await expect(page.locator('#dialog-title')).toHaveText('Latest report');
  await page.evaluate(()=>window.releaseAssignmentReport());
  await expect(page.locator('#dialog-title')).toHaveText('Latest report');
  await page.keyboard.press('Escape');
  await page.locator('#navigation [data-go=students]').click();
  await page.evaluate(()=>{window.fixtureDelayNextStudentDetails=true;window.fixtureStudentResponse=[{word_index:1,status:'learning',attempts:1,correct:0}];});
  await page.locator('tr[data-student=student]').click();
  await page.waitForFunction(()=>!!window.releaseStudentDetails);
  await page.keyboard.press('Escape');
  await page.evaluate(()=>window.fixtureStudentResponse=[{word_index:2,status:'learning',attempts:1,correct:0}]);
  await page.locator('tr[data-student=student]').click();
  await expect(page.locator('#student-word-list')).toContainText('abstract');
  await page.evaluate(()=>window.releaseStudentDetails());
  await expect(page.locator('#student-word-list')).toContainText('abstract');
  await expect(page.locator('#student-word-list')).not.toContainText('abandon');
});

test('assignment reports recover from a failed load and keep large classes manageable',async({page})=>{
  const students=Array.from({length:100},(_,i)=>({...fixture('teacher').students[0],id:'learner-'+i,name:'Learner '+String(i+1).padStart(3,'0'),learned:i%36,learning:0}));
  await open(page,'teacher','',false,null,{students});
  await page.locator('#navigation [data-go=assignments]').click();
  await page.evaluate(()=>window.fixtureFailNextReport=true);
  await page.getByRole('button',{name:'Student progress',exact:true}).first().click();
  await expect(page.locator('.report-load-error')).toContainText('Check your connection');
  await page.getByRole('button',{name:'Try loading progress again',exact:true}).click();
  await expect(page.locator('.assignment-student')).toHaveCount(30);
  await page.getByRole('button',{name:'Show more students',exact:true}).click();
  await expect(page.locator('.assignment-student')).toHaveCount(60);
  await expect(page.locator('.assignment-student').nth(30)).toBeFocused();
  await page.locator('#assignment-student-search').fill(' Learner 100 ');
  await expect(page.locator('.assignment-student')).toHaveCount(1);
  await page.locator('#assignment-student-search').fill('nobody');
  await page.getByRole('button',{name:'Clear filters',exact:true}).click();
  await expect(page.locator('.assignment-student')).toHaveCount(30);
  await expect(page.locator('#assignment-student-search')).toBeFocused();
});

test('a student who joined after the dashboard loaded can be opened from an assignment report',async({page})=>{
  await open(page,'teacher');
  await page.locator('#navigation [data-go=assignments]').click();
  await page.evaluate(()=>window.fixtureReportNewMember=true);
  await page.getByRole('button',{name:'Student progress',exact:true}).first().click();
  await page.locator('#assignment-student-search').fill('Late Learner');
  await page.locator('.assignment-student').click();
  await expect(page.locator('.student-detail-top')).toContainText('Late Learner');
  await expect(page.locator('#student-word-count')).toHaveText('0 of 0 practiced words');
  expect(await page.evaluate(()=>window.fixtureDashboardCalls)).toBe(2);
});

test('student invitations opened by a teacher are explained and cleared before another sign-in',async({page})=>{
  await page.addInitScript(()=>sessionStorage.setItem('ws-pending-join','OLDER-CODE'));
  await open(page,'teacher','?join=NEW-CODE');
  await expect(page.locator('#cloud-banner')).toContainText('This invitation is for a student account.');
  expect(new URL(page.url()).searchParams.has('join')).toBe(false);
  expect(await page.evaluate(()=>sessionStorage.getItem('ws-pending-join'))).toBeNull();
  expect(await page.evaluate(()=>window.fixtureJoins)).toEqual([]);
  await expect(page.locator('#breadcrumb-class')).toHaveText('English B2');
});

test('students still consume the invitation code once and clear the pending invitation',async({page})=>{
  await page.addInitScript(()=>sessionStorage.setItem('ws-pending-join','OLDER-CODE'));
  await open(page,'student','?join=CLASS-CODE');
  await expect(page.locator('#cloud-banner')).not.toBeVisible();
  expect(new URL(page.url()).searchParams.has('join')).toBe(false);
  expect(await page.evaluate(()=>sessionStorage.getItem('ws-pending-join'))).toBeNull();
  expect(await page.evaluate(()=>window.fixtureJoins)).toEqual([{p_code:'CLASS-CODE'}]);
});

test('email recovery gives honest help while delivery is not configured', async ({ page }) => {
  await open(page);
  await page.getByRole('button',{name:'Forgot password?',exact:true}).click();
  await expect(page.locator('.recovery-support')).toContainText('saved passwords');
  await expect(page.getByRole('button',{name:'Send reset link',exact:true})).toHaveCount(0);
  await expect(page.getByRole('button',{name:'Resend confirmation email',exact:true})).toHaveCount(0);
});

test('a failed answer retries the same event without changing the chosen response', async ({ page }) => {
  await open(page, 'student', '', true);
  await page.locator('[data-action=practice]').first().click();
  await page.getByRole('button', { name: /Show meaning/ }).click();
  await page.locator('[data-review=remembered]').click();
  await expect(page.locator('#practice-error')).toBeVisible();
  await expect(page.locator('[data-review=again]')).toBeDisabled();
  await page.getByRole('button', { name: 'Retry saving answer', exact: true }).click();
  await expect(page.locator('.practice-counter')).toHaveText('2 / 5');
  const attempts = await page.evaluate(() => window.fixtureReviews);
  expect(attempts).toHaveLength(2);
  expect(attempts[0].p_event_id).toBe(attempts[1].p_event_id);
  expect(attempts[1].p_answer).toBe('remembered');
});

test('the student home previews the actual next word and saves the chosen answer', async ({ page }) => {
  await open(page, 'student');
  await expect(page.locator('.hero-vocab-card h3')).toHaveText(deck[82].word);
  await page.screenshot({ path: 'output/design/student-desktop.png', fullPage: true });
  await page.locator('[data-action=practice]').first().click();
  await expect(page.locator('.word-detail-heading')).toHaveText(deck[82].word);
  await expect(page.locator('.practice-dots span')).toHaveCount(5);
  await page.getByRole('button', { name: /Show meaning/ }).click();
  await expect(page.locator('.word-definition')).toHaveText(deck[82].hint);
  await expect(page.locator('.example-sentence')).toBeVisible();
  await page.screenshot({ path: 'output/design/practice-desktop.png', fullPage: true });
  await page.getByRole('button', { name: /Remembered/ }).click();
  await expect(page.locator('.practice-counter')).toHaveText('2 / 5');
  const reviews = await page.evaluate(() => window.fixtureReviews);
  expect(reviews).toHaveLength(1);
  expect(reviews[0]).toMatchObject({ p_word_index: 83, p_answer: 'remembered', p_class_id: 'classroom' });
  await page.getByRole('button', { name: 'Close dialog', exact: true }).click();
  await page.setViewportSize({ width: 390, height: 844 });
  await noOverflow(page);
  await expect(page.locator('.hero-button')).toBeVisible();
  await page.screenshot({ path: 'output/design/student-mobile.png', fullPage: true });
  await page.locator('#mobile-menu').click();
  await page.locator('#navigation [data-go=deck]').click();
  await page.locator('#word-filter').selectOption('learned');
  await expect(page.locator('#word-count')).toHaveText('82 words');
  await noOverflow(page);
  await page.screenshot({ path: 'output/design/deck-mobile.png', fullPage: true });
  await page.locator('[data-word]').first().click();
  await expect(page.locator('#dialog .word-detail-heading')).toBeVisible();
  await noOverflow(page);
});

test('the teacher sees the roster first, with functional filters on mobile', async ({ page }) => {
  await open(page, 'teacher');
  await expect(page.locator('#student-rows tr[data-student]')).toHaveCount(3);
  await page.screenshot({ path: 'output/design/teacher-desktop.png', fullPage: true });
  await page.locator('[data-filter=attention]').click();
  await expect(page.locator('#student-rows tr[data-student]')).toHaveCount(1);
  await page.locator('[data-filter=all]').click();
  await page.locator('#student-search').fill('Jordan');
  await expect(page.locator('#student-rows tr[data-student]')).toHaveCount(1);
  await page.locator('#student-search').fill('');
  await page.setViewportSize({ width: 390, height: 844 });
  await noOverflow(page);
  await expect(page.locator('[data-action=invite]').first()).toBeVisible();
  await page.screenshot({ path: 'output/design/teacher-mobile.png', fullPage: true });
  await page.locator('[data-action=invite]').first().click();
  await expect(page.locator('.join-code')).toHaveText('WORDS12345');
  await expect(page.locator('[data-action=copy-invite]')).toBeVisible();
  await noOverflow(page);
});

test('mixed practice includes due reviews outside an overdue assignment before new assigned words',async({page})=>{
  await open(page,'student','',false,null,{
    assignments:[{id:'later',title:'Later words',start:201,count:5,due:'2026-12-08',type:'Active'},
      {id:'late',title:'Words still to learn',start:101,count:5,due:'2026-11-30',type:'Closed'}],
    wordProgress:[{word_index:3,status:'learning',due_at:'2026-01-01T00:00:00Z'},{word_index:101,status:'learning',due_at:'2030-01-01T00:00:00Z'}]
  });
  await expect(page.locator('.hero-vocab-card h3')).toHaveText(deck[2].word);
  await expect(page.locator('.practice-readiness')).toContainText('1 due for review');
  await expect(page.locator('.focus-content')).toContainText('Words still to learn');
  await expect(page.locator('.badge.overdue')).toHaveText('Overdue');
  await page.locator('[data-action=practice]').first().click();
  await page.locator('[data-action=reveal]').click();
  await page.locator('[data-review=remembered]').click();
  await expect(page.locator('.word-detail-heading')).toHaveText(deck[101].word);
});

test('students can see assignment progress and separate completed work from work still to learn',async({page})=>{
  await open(page,'student','',false,null,{
    assignments:[{id:'done',title:'First words',start:1,count:5,due:'2026-11-29',type:'Completed'},
      {id:'next',title:'Next five',start:81,count:5,due:'2026-12-08',type:'Active'}]
  });
  await page.locator('#navigation [data-go=assignments]').click();
  const next=page.locator('.assignment-card').filter({hasText:'Next five'});
  await expect(next).toContainText('2 of 5 words learned');
  await expect(next.getByRole('progressbar')).toHaveAttribute('aria-valuenow','2');
  await page.locator('[data-assignment-filter=completed]').click();
  await expect(page.locator('.assignment-card')).toHaveCount(1);
  await expect(page.locator('.assignment-card')).toContainText('First words');
  await page.locator('[data-assignment-filter=pending]').click();
  await expect(page.locator('.assignment-card')).toHaveCount(1);
  await expect(page.locator('.assignment-card')).toContainText('Next five');
});

test('no due reviews gives a useful empty state and saved practice focus survives reload',async({page})=>{
  await page.addInitScript(()=>{if(!localStorage.getItem('study-test-seeded')){localStorage.setItem('words-practice-mode-student','due');localStorage.setItem('study-test-seeded','1');}});
  await open(page,'student','',false,null,{wordProgress:[{word_index:1,status:'learned',due_at:'2030-01-01T09:00:00Z'}]});
  await expect(page.locator('.caught-up')).toContainText('No reviews are due right now');
  await expect(page.locator('.review-return')).toContainText('NEXT REVIEW');
  await page.getByRole('button',{name:'Change practice options',exact:true}).click();
  await expect(page.locator('#study-options-form select[name=focus]')).toHaveValue('due');
  await page.locator('#study-options-form select[name=focus]').selectOption('new');
  await page.locator('#study-options-form [name=size]').selectOption('10');
  await page.locator('[form=study-options-form][type=submit]').click();
  await expect(page.locator('.session-settings')).toContainText('10-word sessions · New words');
  await page.reload();
  await expect(page.locator('.session-settings')).toContainText('10-word sessions · New words');
});

test('all words learned with future review dates never crashes the student home',async({page})=>{
  await open(page,'student','',false,null,{
    assignments:[],wordProgress:Array.from({length:570},(_,index)=>({word_index:index+1,status:'learned',due_at:'2030-01-01T09:00:00Z'}))
  });
  await expect(page.locator('.caught-up')).toContainText('No words are ready');
  await expect(page.locator('#workspace')).toBeVisible();
  await page.getByRole('button',{name:'Explore word deck',exact:true}).click();
  await expect(page.locator('#word-count')).toHaveText('570 words');
});

test('a five-word session saves each answer and refreshes the dashboard once at the end',async({page})=>{
  await open(page,'student');
  await page.locator('[data-action=practice]').first().click();
  for(let index=0;index<5;index++){
    await page.locator('[data-action=reveal]').click();
    await page.locator('[data-review=remembered]').click();
    if(index<4){
      await expect(page.locator('.practice-counter')).toHaveText(`${index+2} / 5`);
      expect(await page.evaluate(()=>window.fixtureDashboardCalls)).toBe(1);
    }
  }
  await expect(page.getByRole('heading',{name:'Session complete',exact:true})).toBeVisible();
  await expect.poll(()=>page.evaluate(()=>window.fixtureDashboardCalls)).toBe(2);
  expect(await page.evaluate(()=>window.fixtureReviews.length)).toBe(5);
  await page.getByRole('button',{name:'Finish session',exact:true}).click();
  expect(await page.evaluate(()=>window.fixtureDashboardCalls)).toBe(2);
});

test('a summary refresh failure never changes a saved answer into a failed save',async({page})=>{
  await open(page,'student');
  await page.locator('#navigation [data-go=deck]').click();
  await page.locator('[data-word="1"]').click();
  await page.locator('[data-practice-word="1"]').click();
  await page.evaluate(()=>window.fixtureFailNextDashboard=true);
  await page.locator('[data-action=reveal]').click();
  await page.locator('[data-review=remembered]').click();
  await expect(page.getByRole('heading',{name:'Session complete',exact:true})).toBeVisible();
  await expect(page.locator('#cloud-banner')).toContainText('Your answers are saved');
  await expect(page.locator('#practice-error')).toHaveCount(0);
  await page.getByRole('button',{name:'Finish session',exact:true}).click();
  await expect(page.locator('#cloud-banner')).toBeHidden();
  expect(await page.evaluate(()=>window.fixtureReviews.length)).toBe(1);
});

test('Escape cannot discard an answer while its save is still pending',async({page})=>{
  await open(page,'student');
  await page.locator('[data-action=practice]').first().click();
  await page.locator('[data-action=reveal]').click();
  await page.evaluate(()=>window.fixtureDelayNextReview=true);
  await page.locator('[data-review=remembered]').click();
  await expect(page.getByRole('button',{name:'Close dialog',exact:true})).toBeDisabled();
  await page.keyboard.press('Escape');
  await expect(page.locator('#dialog')).toBeVisible();
  await page.evaluate(()=>window.releaseReview());
  await expect(page.locator('.practice-counter')).toHaveText('2 / 5');
  await expect(page.getByRole('button',{name:'Close dialog',exact:true})).toBeEnabled();
});

test('an account removed on another device returns to a clear signed-out screen',async({page})=>{
  await open(page,'student');
  await page.evaluate(()=>window.fixtureMissingProfile=true);
  await page.locator('#refresh-button').click();
  await expect(page.locator('#workspace')).toBeHidden();
  await expect(page.locator('#auth-form .form-message')).toContainText('This account is no longer available');
  await expect(page.locator('#main')).toBeEmpty();
  await expect(page.locator('#main')).toHaveJSProperty('inert',false);
});

test('word search accepts pasted text, word numbers, and assigned ranges',async({page})=>{
  await open(page,'student');
  await page.locator('#navigation [data-go=deck]').click();
  await page.locator('#word-search').fill(' #120 ');
  await expect(page.locator('#word-count')).toHaveText('1 word');
  await expect(page.locator('[data-word="120"]')).toBeVisible();
  await page.locator('#word-search').fill('120–125');
  await expect(page.locator('#word-count')).toHaveText('6 words');
  await page.locator('#word-search').fill(' abandon ');
  await expect(page.locator('[data-word="1"]')).toBeVisible();
});

test('a large class keeps pagination compact and can clear an empty search',async({page})=>{
  const students=Array.from({length:100},(_,index)=>({...fixture('teacher').students[0],id:'student-'+index,name:'Learner '+String(index+1).padStart(3,'0'),due:index}));
  await open(page,'teacher','',false,null,{students});
  await expect(page.locator('#pagination button')).toHaveCount(3);
  await page.getByRole('button',{name:'Page 13',exact:true}).click();
  await expect(page.locator('#table-summary')).toHaveText('Showing 97–100 of 100 students');
  await page.locator('#student-search').fill('nobody');
  await expect(page.locator('#student-rows')).toContainText('No students match');
  await page.getByRole('button',{name:'Clear filters',exact:true}).click();
  await expect(page.locator('#student-rows tr[data-student]')).toHaveCount(8);
  await expect(page.locator('#student-search')).toBeFocused();
  await page.locator('#roster-sort').selectOption('due');
  await expect(page.locator('#student-rows tr').first()).toContainText('Learner 100');
  await expect(page.locator('#student-rows tr').first()).toContainText('99 due for review');
});

test('a removed class clears its old selection and returns to joining without repeated failed requests',async({page})=>{
  await page.addInitScript(()=>{if(!localStorage.getItem('removed-class-test')){localStorage.setItem('ws-active-class-student','removed');localStorage.setItem('removed-class-test','1');}});
  await open(page,'student','',false,null,{class:null,classes:[],students:[],assignments:[],wordProgress:[]});
  await expect(page.locator('#onboarding-form')).toBeVisible();
  expect(await page.evaluate(()=>localStorage.getItem('ws-active-class-student'))).toBeNull();
  expect(await page.evaluate(()=>window.fixtureDashboardCalls)).toBe(2);
  await page.reload();
  await expect(page.locator('#onboarding-form')).toBeVisible();
  expect(await page.evaluate(()=>window.fixtureDashboardCalls)).toBe(1);
});
