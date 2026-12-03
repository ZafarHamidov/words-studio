const { test, expect } = require('@playwright/test');

async function openTeacher(page) {
  await page.route('**/classroom/config.js', route => route.fulfill({contentType:'application/javascript',body:"window.WORDS_STUDIO_CONFIG={url:'https://session-fixture.invalid',publishableKey:'fixture',emailDeliveryReady:true};"}));
  await page.route('**/classroom/supabase.js', route => route.fulfill({contentType:'application/javascript',body:`
    (()=>{
      const teacher={id:'teacher',email:'teacher@example.com'};
      let session={user:teacher,access_token:'fixture-token'},callback;
      const state={profile:{id:'teacher',name:'English Teacher',role:'teacher'},class:null,classes:[],students:[],assignments:[],activity:[],wordProgress:[],troubleWords:[]};
      window.classAttempts=[];window.refreshCalls=0;
      window.endFixtureSession=(notify=false)=>{session=null;if(notify)callback?.('SIGNED_OUT',null);};
      window.switchFixtureAccount=()=>{session={user:{id:'other',email:'other@example.com'}};};
      window.supabase={createClient:()=>({auth:{
        getSession:async()=>({data:{session},error:window.sessionError||null}),
        onAuthStateChange:fn=>{callback=fn;},
        refreshSession:async()=>{
          window.refreshCalls++;
          if(window.rejectRefresh){session=null;return {data:{session},error:{status:400,message:'Refresh token not found'}};}
          session={user:teacher,access_token:'renewed-token'};return {data:{session},error:null};
        },
        signInWithPassword:async({email})=>{
          const user=email==='other@example.com'?{id:'other',email}:teacher;
          session={user,access_token:'signed-in-token'};state.profile.id=user.id;
          return {data:{session},error:null};
        },
        signOut:async()=>{session=null;callback?.('SIGNED_OUT',null);return {error:null};}
      },rpc:async(name,args)=>{
        if(name==='ws_dashboard')return {data:structuredClone(state),error:null,status:200};
        if(name==='ws_save_class'){
          window.classAttempts.push(args);
          if(window.denyClass)return {data:null,error:{code:'42501',message:'Only teachers can save classes'},status:403};
          if(window.rejectClassOnce||window.rejectClassAlways){window.rejectClassOnce=false;return {data:null,error:{code:'42501',message:'permission denied for function ws_save_class'},status:401};}
          state.class={id:args.p_class_id,name:args.p_name,weekly_goal:args.p_goal,teacher_id:session.user.id,join_code:'TESTCODE12'};
          state.classes=[state.class];return {data:structuredClone(state.class),error:null,status:200};
        }
        return {data:[],error:null,status:200};
      }})};
    })();` }));
  await page.goto('/classroom/');
  await expect(page.locator('#onboarding-form')).toBeVisible();
  await page.locator('#onboarding-form input[name=name]').fill('DP2');
  await page.locator('#onboarding-form input[name=goal]').fill('35');
}

async function signIn(page, email='teacher@example.com') {
  await page.locator('#auth-form input[name=email]').fill(email);
  await page.locator('#auth-form input[name=password]').fill('fixture-password');
  await page.locator('#auth-form').getByRole('button',{name:'Sign in',exact:true}).click();
  await expect(page.locator('#onboarding-form')).toBeVisible();
}

test('a lost session asks for sign-in before saving and restores the same class draft',async({page})=>{
  await openTeacher(page);
  const id=await page.locator('#onboarding-form').getAttribute('data-write-id');
  await page.evaluate(()=>window.endFixtureSession());
  await page.getByRole('button',{name:'Create class',exact:true}).click();
  await expect(page.locator('#auth-form .form-message')).toContainText('Your sign-in expired');
  await expect(page.locator('#auth-form input[name=email]')).toHaveValue('teacher@example.com');
  expect(await page.evaluate(()=>window.classAttempts)).toEqual([]);
  await signIn(page);
  await expect(page.locator('#onboarding-form input[name=name]')).toHaveValue('DP2');
  await expect(page.locator('#onboarding-form input[name=goal]')).toHaveValue('35');
  await expect(page.locator('#onboarding-form')).toHaveAttribute('data-write-id',id);
  await page.getByRole('button',{name:'Create class',exact:true}).click();
  await expect(page.locator('#breadcrumb-class')).toHaveText('DP2');
  expect(await page.evaluate(()=>window.classAttempts.length)).toBe(1);
});

test('a background sign-out preserves class details and explains the next step',async({page})=>{
  await openTeacher(page);
  await page.evaluate(()=>window.endFixtureSession(true));
  await expect(page.locator('#auth-form .form-message')).toContainText('Please sign in again');
  await signIn(page);
  await expect(page.locator('#onboarding-form input[name=name]')).toHaveValue('DP2');
});

test('an unauthorized class request renews access and retries the same class once',async({page})=>{
  await openTeacher(page);
  await page.evaluate(()=>window.rejectClassOnce=true);
  await page.getByRole('button',{name:'Create class',exact:true}).click();
  await expect(page.locator('#breadcrumb-class')).toHaveText('DP2');
  expect(await page.evaluate(()=>window.refreshCalls)).toBe(1);
  const attempts=await page.evaluate(()=>window.classAttempts);
  expect(attempts).toHaveLength(2);
  expect(attempts[1]).toEqual(attempts[0]);
  await expect(page.locator('#class-select option')).toHaveCount(1);
});

test('a revoked session returns to sign-in without leaking the database permission error',async({page})=>{
  await openTeacher(page);
  await page.evaluate(()=>{window.rejectClassOnce=true;window.rejectRefresh=true;});
  await page.getByRole('button',{name:'Create class',exact:true}).click();
  await expect(page.locator('#auth-form .form-message')).toContainText('Your sign-in expired');
  await expect(page.locator('body')).not.toContainText('permission denied for function');
  expect(await page.evaluate(()=>window.classAttempts.length)).toBe(1);
  await signIn(page);
  await expect(page.locator('#onboarding-form input[name=name]')).toHaveValue('DP2');
});

test('a second unauthorized response stops retrying and asks for sign-in',async({page})=>{
  await openTeacher(page);
  await page.evaluate(()=>window.rejectClassAlways=true);
  await page.getByRole('button',{name:'Create class',exact:true}).click();
  await expect(page.locator('#auth-form .form-message')).toContainText('Please sign in again');
  expect(await page.evaluate(()=>window.refreshCalls)).toBe(1);
  expect(await page.evaluate(()=>window.classAttempts.length)).toBe(2);
});

test('a genuine permission denial keeps the form and does not renew or retry',async({page})=>{
  await openTeacher(page);
  await page.evaluate(()=>window.denyClass=true);
  await page.getByRole('button',{name:'Create class',exact:true}).click();
  await expect(page.locator('#onboarding-form [data-error]')).toHaveText('Only teachers can save classes');
  await expect(page.locator('#onboarding-form input[name=name]')).toHaveValue('DP2');
  expect(await page.evaluate(()=>window.refreshCalls)).toBe(0);
  expect(await page.evaluate(()=>window.classAttempts.length)).toBe(1);
});

test('switching accounts cannot submit or restore another teacher’s class draft',async({page})=>{
  await openTeacher(page);
  await page.evaluate(()=>window.switchFixtureAccount());
  await page.getByRole('button',{name:'Create class',exact:true}).click();
  await expect(page.locator('#auth-form .form-message')).toContainText('account changed');
  expect(await page.evaluate(()=>window.classAttempts)).toEqual([]);
  await signIn(page,'other@example.com');
  await expect(page.locator('#onboarding-form input[name=name]')).toHaveValue('');
});

test('a temporary session connection error keeps the class draft available to retry',async({page})=>{
  await openTeacher(page);
  await page.evaluate(()=>window.sessionError={status:0,message:'Network connection lost'});
  await page.getByRole('button',{name:'Create class',exact:true}).click();
  await expect(page.locator('#onboarding-form [data-error]')).toContainText('Check your connection');
  await expect(page.locator('#onboarding-form input[name=name]')).toHaveValue('DP2');
  expect(await page.evaluate(()=>window.classAttempts)).toEqual([]);
  await page.evaluate(()=>window.sessionError=null);
  await page.getByRole('button',{name:'Create class',exact:true}).click();
  await expect(page.locator('#breadcrumb-class')).toHaveText('DP2');
});
