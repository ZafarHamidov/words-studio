const {test,expect}=require('@playwright/test');
const AxeBuilder=require('@axe-core/playwright').default;

async function open(page,{role='student',failure=false,delay=false}={}){
  await page.route('**/classroom/config.js',route=>route.fulfill({contentType:'application/javascript',body:"window.WORDS_STUDIO_CONFIG={url:'https://deletion-fixture.invalid',publishableKey:'fixture',emailDeliveryReady:true};"}));
  await page.route('**/classroom/supabase.js',route=>route.fulfill({contentType:'application/javascript',body:`
    (()=>{
      let session={user:{id:'delete-fixture',email:'fixture@example.com'}},callback;
      window.deletionCalls=[];
      const state={profile:{id:'delete-fixture',name:'Alex Morgan',role:${JSON.stringify(role)}},classes:[],class:null,students:[],assignments:[],activity:[],wordProgress:[],troubleWords:[]};
      window.supabase={createClient:(url,key,options)=>{
        const isolated=options.auth.storageKey==='words-account-deletion-check';
        if(isolated)window.deletionCheckOptions=options;
        return {auth:{
          getSession:async()=>({data:{session}}),
          onAuthStateChange:fn=>{callback=fn;},
          signInWithPassword:async args=>{window.deletionCalls.push({method:'password-check',email:args.email});return args.password==='correct-current-password'?{data:{user:session.user},error:null}:{data:{},error:{message:'Invalid login credentials'}};},
          signOut:async args=>{window.deletionCalls.push({method:'signout',args});session=null;callback?.('SIGNED_OUT',null);return {error:null};}
        },rpc:async(name,args)=>{
          if(name==='ws_dashboard')return {data:structuredClone(state),error:null};
          if(name==='ws_delete_account'){window.deletionCalls.push({method:'delete',args,isolated});if(${delay})await new Promise(resolve=>window.releaseDeletion=resolve);return ${failure}?{data:null,error:{message:'Could not reach the cloud. Try again.'}}:{data:{deleted:true},error:null};}
          throw Error('Unexpected RPC: '+name);
        }};
      }};
    })();` }));
  await page.goto('/classroom/');
  await expect(page.locator('#workspace')).toBeVisible();
  if(page.viewportSize().width<=720)await page.locator('#mobile-menu').click();
  await page.locator('#account-button').click();
  await page.getByRole('button',{name:'Delete account',exact:true}).click();
  await expect(page.getByRole('dialog')).toHaveAccessibleName('Delete your account?');
}

test('deletion explains its consequences, defaults to keeping the account, and cancels safely',async({page})=>{
  await open(page);
  await expect(page.locator('#delete-account-warning')).toContainText('cannot be undone');
  await expect(page.getByRole('button',{name:'Keep my account',exact:true})).toBeFocused();
  await page.getByRole('button',{name:'Keep my account',exact:true}).click();
  await expect(page.getByRole('dialog')).toHaveAccessibleName('Your account');
  expect(await page.evaluate(()=>window.deletionCalls)).toEqual([]);
});

test('typed confirmation and the correct password are required before deletion',async({page})=>{
  await open(page);
  await page.locator('#delete-account-form input[name=current]').fill('wrong-current-password');
  await page.getByLabel('Type DELETE to confirm',{exact:true}).fill('delete');
  await page.getByRole('button',{name:'Delete my account',exact:true}).click();
  await expect(page.locator('#delete-account-form [data-error]')).toHaveText('Type DELETE exactly to confirm.');
  expect(await page.evaluate(()=>window.deletionCalls)).toEqual([]);
  await page.getByLabel('Type DELETE to confirm',{exact:true}).fill('DELETE');
  await page.getByRole('button',{name:'Delete my account',exact:true}).click();
  await expect(page.locator('#delete-account-form [data-error]')).toHaveText('The email or password is incorrect.');
  expect(await page.evaluate(()=>window.deletionCalls.map(c=>c.method))).toEqual(['password-check']);
  await expect(page.getByRole('button',{name:'Keep my account',exact:true})).toBeEnabled();
});

test('successful deletion uses an isolated password session and clears account preferences',async({page})=>{
  await open(page);
  await page.evaluate(()=>{localStorage.setItem('ws-active-class-delete-fixture','a-class');localStorage.setItem('words-session-size-delete-fixture','10');localStorage.setItem('words-practice-mode-delete-fixture','due');sessionStorage.setItem('ws-pending-join','OLD-CODE');});
  await page.locator('#delete-account-form input[name=current]').fill('correct-current-password');
  await page.getByLabel('Type DELETE to confirm',{exact:true}).fill('DELETE');
  await page.getByRole('button',{name:'Delete my account',exact:true}).click();
  await expect(page.locator('#auth-form .form-message')).toHaveText('Your account and saved learning data have been deleted.');
  await expect(page.locator('#workspace')).toBeHidden();
  const result=await page.evaluate(()=>({calls:window.deletionCalls,options:window.deletionCheckOptions,active:localStorage.getItem('ws-active-class-delete-fixture'),size:localStorage.getItem('words-session-size-delete-fixture'),focus:localStorage.getItem('words-practice-mode-delete-fixture'),join:sessionStorage.getItem('ws-pending-join')}));
  expect(result.calls.map(c=>c.method)).toEqual(['password-check','delete','signout']);
  expect(result.calls[1]).toMatchObject({args:{p_confirmation:'DELETE'},isolated:true});
  expect(result.options.auth).toMatchObject({persistSession:false,autoRefreshToken:false,detectSessionInUrl:false});
  expect([result.active,result.size,result.focus,result.join]).toEqual([null,null,null,null]);
});

test('a failed deletion keeps the account open and allows a safe retry',async({page})=>{
  await open(page,{failure:true});
  await page.locator('#delete-account-form input[name=current]').fill('correct-current-password');
  await page.getByLabel('Type DELETE to confirm',{exact:true}).fill('DELETE');
  await page.getByRole('button',{name:'Delete my account',exact:true}).click();
  await expect(page.locator('#delete-account-form [data-error]')).toContainText('Could not reach the cloud');
  await expect(page.locator('#workspace')).toBeVisible();
  await expect(page.getByRole('button',{name:'Delete my account',exact:true})).toBeEnabled();
  expect(await page.evaluate(()=>window.deletionCalls.map(c=>c.method))).toEqual(['password-check','delete']);
});

test('a submitted deletion cannot be dismissed while its result is pending',async({page})=>{
  await open(page,{delay:true});
  await page.locator('#delete-account-form input[name=current]').fill('correct-current-password');
  await page.getByLabel('Type DELETE to confirm',{exact:true}).fill('DELETE');
  await page.getByRole('button',{name:'Delete my account',exact:true}).click();
  await expect(page.getByRole('button',{name:'Deleting…',exact:true})).toBeDisabled();
  await expect(page.getByRole('button',{name:'Keep my account',exact:true})).toBeDisabled();
  await page.keyboard.press('Escape');
  await expect(page.getByRole('dialog')).toBeVisible();
  await page.evaluate(()=>window.releaseDeletion());
  await expect(page.locator('#auth-form .form-message')).toContainText('have been deleted');
});

test('the teacher warning names class-wide deletion and remains accessible on a phone',async({page})=>{
  await page.setViewportSize({width:390,height:844});
  await open(page,{role:'teacher'});
  await expect(page.locator('.deletion-warning')).toContainText('Every class you own');
  await expect(page.locator('.deletion-warning')).toContainText('students’ accounts and their other classes will remain');
  expect((await new AxeBuilder({page}).include('#dialog').withTags(['wcag2a','wcag2aa','wcag21aa']).analyze()).violations).toEqual([]);
  await expect(page.getByRole('button',{name:'Delete my account',exact:true})).toBeInViewport();
  await page.screenshot({path:'output/design/delete-account-mobile.png'});
});

test('the fictional demo cannot delete real accounts',async({page})=>{
  await page.goto('/demo/');
  await page.locator('#account-button').click();
  await expect(page.getByRole('button',{name:'Delete account',exact:true})).toHaveCount(0);
  await expect(page.locator('.demo-account-note')).toBeVisible();
});
