const {test,expect}=require('@playwright/test');

async function open(page,{recovery=false,path='',signedIn=false,claims=null}={}){
  await page.route('**/classroom/config.js',route=>route.fulfill({contentType:'application/javascript',body:"window.WORDS_STUDIO_CONFIG={url:'https://email-fixture.invalid',publishableKey:'fixture',emailDeliveryReady:true};"}));
  await page.route('**/classroom/supabase.js',route=>route.fulfill({contentType:'application/javascript',body:`
    (()=>{
      let session=${recovery||signedIn?"{access_token:'fixture-token',user:{id:'email-test',email:'learner@example.com'}}":'null'};
      window.emailCalls=[];
      const capture=(method,args)=>{window.emailCalls.push({method,args});return {data:{},error:null};};
      window.supabase={createClient:()=>({auth:{
        getSession:async()=>({data:{session}}),
        getClaims:async()=>({data:{claims:${JSON.stringify(claims)}}}),
        onAuthStateChange:fn=>{if(${recovery})fn('PASSWORD_RECOVERY',session);return {data:{}};},
        signUp:async args=>{capture('signup',args);return {data:{session:null},error:null};},
        resend:async args=>capture('resend',args),
        resetPasswordForEmail:async(email,options)=>capture('recover',{email,...options}),
        updateUser:async args=>capture('update',args),
        signOut:async args=>{session=null;return capture('signout',args);}
      }})};
    })();` }));
  await page.goto('/classroom/'+path);
  await expect(page.locator('#auth-form')).toBeVisible();
}

test('signup waits for confirmation and resend uses the classroom callback',async({page})=>{
  await open(page);
  await page.getByRole('button',{name:'Create account',exact:true}).click();
  await page.locator('#auth-form input[name=name]').fill('Email Test Learner');
  await page.locator('#auth-form input[name=email]').fill('learner@example.com');
  await page.locator('#auth-form input[name=password]').fill('example-password-123');
  await page.locator('#auth-form [type=submit]').click();
  await expect(page.getByRole('heading',{name:'Check your email.',exact:true})).toBeVisible();
  await expect(page.locator('#workspace')).not.toBeVisible();
  await page.locator('#auth-form [type=submit]').click();
  await expect(page.locator('.form-message')).toContainText('If this address is eligible');
  const calls=await page.evaluate(()=>window.emailCalls);
  expect(calls.map(c=>c.method)).toEqual(['signup','resend']);
  expect(calls[0].args.options.data.role).toBe('student');
  expect(calls[1].args).toMatchObject({type:'signup',email:'learner@example.com'});
  expect(calls[1].args.options.emailRedirectTo).toMatch(/\/classroom\/$/);
});

test('password reset requests use the recovery callback and neutral confirmation text',async({page})=>{
  await open(page);
  await page.getByRole('button',{name:'Forgot password?',exact:true}).click();
  await page.locator('#auth-form input[name=email]').fill('learner@example.com');
  await page.getByRole('button',{name:'Send reset link',exact:true}).click();
  await expect(page.locator('.form-message')).toContainText('If this address is eligible');
  const calls=await page.evaluate(()=>window.emailCalls);
  expect(calls).toHaveLength(1);
  expect(calls[0]).toMatchObject({method:'recover',args:{email:'learner@example.com'}});
  expect(calls[0].args.redirectTo).toMatch(/\/classroom\/\?auth=recovery$/);
});

test('recovery requires matching passwords and returns to a clean sign-in URL',async({page})=>{
  await open(page,{recovery:true,path:'?auth=recovery'});
  await expect(page.getByRole('heading',{name:'Choose a new password.',exact:true})).toBeVisible();
  await page.locator('#auth-form input[name=password]').fill('example-new-password-123');
  await page.locator('#auth-form input[name=repeat]').fill('different-password');
  await page.locator('#auth-form [type=submit]').click();
  await expect(page.locator('#auth-form [data-error]')).toHaveText('The passwords do not match.');
  expect(await page.evaluate(()=>window.emailCalls)).toEqual([]);
  await page.locator('#auth-form input[name=repeat]').fill('example-new-password-123');
  await page.locator('#auth-form [type=submit]').click();
  await expect(page.locator('.form-message')).toContainText('Password updated.');
  const calls=await page.evaluate(()=>window.emailCalls);
  expect(calls.map(c=>c.method)).toEqual(['update','signout']);
  expect(calls[1].args.scope).toBe('global');
  expect(new URL(page.url()).search).toBe('');
});

test('expired email links offer a fresh request and remove the failed callback',async({page})=>{
  await open(page,{path:'?auth=recovery#error_description=Email+link+has+expired'});
  await expect(page.locator('#auth-form [data-error]')).toContainText('expired or invalid');
  await expect(page.getByRole('button',{name:'Send reset link',exact:true})).toBeVisible();
  expect(new URL(page.url()).hash).toBe('');
});

test('a recovery URL alone cannot turn an ordinary sign-in into the reset form',async({page})=>{
  await open(page,{signedIn:true,path:'?auth=recovery',claims:{sub:'email-test',amr:[{method:'password',timestamp:Date.now()/1000}]}});
  await expect(page.getByRole('heading',{name:'A fresh start.',exact:true})).toBeVisible();
  await expect(page.locator('#auth-form input[name=password]')).toHaveCount(0);
  await expect(page.locator('.form-message')).toContainText('Open a valid reset link');
});

test('reloading a recent verified email session keeps the reset form available',async({page})=>{
  await open(page,{signedIn:true,path:'?auth=recovery',claims:{sub:'email-test',amr:[{method:'otp',timestamp:Date.now()/1000}]}});
  await expect(page.getByRole('heading',{name:'Choose a new password.',exact:true})).toBeVisible();
  await page.reload();
  await expect(page.getByRole('heading',{name:'Choose a new password.',exact:true})).toBeVisible();
});

test('old email sessions and mismatched claims request a fresh recovery link',async({page})=>{
  for(const claims of [
    {sub:'email-test',amr:[{method:'otp',timestamp:Date.now()/1000-7200}]},
    {sub:'someone-else',amr:[{method:'otp',timestamp:Date.now()/1000}]},
  ]){
    await open(page,{signedIn:true,path:'?auth=recovery',claims});
    await expect(page.getByRole('button',{name:'Send reset link',exact:true})).toBeVisible();
    await page.unroute('**/classroom/supabase.js');
  }
});
