// Real Supabase browser checks. Uses only synthetic accounts in an ignored file.
const assert = require('node:assert/strict');
const fs = require('node:fs');
const path = require('node:path');
const { chromium } = require(path.resolve(process.argv[2] || '.tmp/deployment/browser-check/node_modules/playwright'));
const base = process.argv[3] || 'http://127.0.0.1:8765/_site/classroom/';
const env = Object.fromEntries(fs.readFileSync('.env.classroom-test', 'utf8').trim().split(/\r?\n/).map(line => {const at=line.indexOf('=');return [line.slice(0,at),line.slice(at+1)];}));
const errors=[];
async function login(page, role) {
  page.on('pageerror', e => errors.push(e.message));
  await page.goto(base);
  await page.locator('#auth-form input[name=email]').fill(env[role+'_EMAIL']);
  await page.locator('#auth-form input[name=password]').fill(env[role+'_PASSWORD']);
  await page.locator('#auth-form button[type=submit]').click();
  await page.locator('#workspace').waitFor({state:'visible', timeout:30000});
  if(role==='TEACHER'||role==='STUDENT') {
    await page.locator('#class-select').selectOption(env.CLASS_ID);
    await page.waitForFunction(id => document.querySelector('#class-select').value===id && !document.querySelector('#class-select').disabled && !document.querySelector('#main').inert && document.querySelector('#main h1'), env.CLASS_ID);
  }
}
async function practice(page,explicitAssignment=false) {
  if(explicitAssignment){
    await page.locator('[data-assignment]').first().click();
    await page.locator('[data-practice-assignment]').click();
  }else await page.locator('[data-action=practice]').first().click();
  const length=Number((await page.locator('.practice-counter').innerText()).split('/')[1]);
  assert.ok(length>=1&&length<=5,'The suggested session contains only ready words');
  for(let i=0;i<length;i++) {
    await page.locator('[data-action=reveal]').click();
    assert.ok((await page.locator('.word-definition').innerText()).length>5);
    await page.locator('[data-review=remembered]').click();
    await page.waitForFunction(() => !!document.querySelector('[data-action=reveal], [data-action=close].button.primary'), {timeout:30000});
  }
  await page.getByRole('button',{name:'Finish session'}).click();
}
(async()=>{
  const browser=await chromium.launch({headless:true});
  try {
    const tc=await browser.newContext({viewport:{width:1440,height:1100}});
    const teacher=await tc.newPage();
    await login(teacher,'TEACHER');
    await teacher.locator('#student-rows tr[data-student]').first().waitFor();
    assert.equal(await teacher.locator('#student-rows tr[data-student]').count(),2);
    assert.match(await teacher.locator('#student-rows').innerText(),/Test Student/);
    await teacher.screenshot({path:'.tmp/deployment/classroom-teacher.png',fullPage:true});
    await teacher.locator('[data-go=assignments]').click();
    await teacher.locator('[data-action=new-assignment]').click();
    await teacher.locator('#assignment-form input[name=title]').fill('Browser practice');
    await teacher.locator('#assignment-form input[name=start]').fill('6');
    await teacher.locator('#assignment-form input[name=count]').fill('5');
    await teacher.locator('#assignment-form textarea[name=instructions]').fill('Write five sentences.\nBring them to class.');
    await teacher.locator('button[form=assignment-form]').click();
    await teacher.locator('#dialog').waitFor({state:'hidden'});
    await teacher.getByRole('heading',{name:'Browser practice',exact:true}).first().waitFor();

    const sc=await browser.newContext({viewport:{width:1440,height:1000}});
    const student=await sc.newPage();
    await login(student,'STUDENT');
    assert.equal(await student.locator('[data-go=students]').count(),0);
    assert.equal(await student.locator('[data-action=new-assignment]').count(),0);
    await student.locator('#navigation [data-go=assignments]').click();
    await student.locator('.assignment-card').filter({hasText:'Browser practice'}).first().getByRole('button',{name:'View words',exact:true}).click();
    assert.equal(await student.locator('.assignment-instructions h3').innerText(),'From your teacher');
    assert.equal(await student.locator('.assignment-instructions p').innerText(),'Write five sentences.\nBring them to class.');
    await student.locator('.word-chip').first().click();
    await student.getByRole('button',{name:'Back to assignment',exact:true}).click();
    await student.keyboard.press('Escape');
    await student.locator('#navigation [data-go=overview]').click();
    await practice(student);
    await student.reload();
    await student.locator('#workspace').waitFor({state:'visible'});
    await student.waitForFunction(id=>document.querySelector('#class-select').value===id&&!document.querySelector('#main').inert&&document.querySelector('#main h1'),env.CLASS_ID);
    await teacher.locator('[data-go=overview]').click();
    await teacher.locator('#refresh-button').click();
    const row=teacher.locator(`tr[data-student="${env.STUDENT_ID}"]`);
    await teacher.waitForFunction(id=>document.querySelector(`tr[data-student="${id}"]`)?.textContent.includes('5 words in practice'), env.STUDENT_ID);
    assert.match(await row.innerText(),/10 \/ 35/);
    await practice(student,true);
    await teacher.locator('#refresh-button').click();
    await teacher.waitForFunction(id=>document.querySelector(`tr[data-student="${id}"] .nums`)?.textContent.startsWith('10'), env.STUDENT_ID);
    await teacher.locator('#navigation [data-go=assignments]').click();
    await teacher.locator('.assignment-card').filter({hasText:'Browser practice'}).first().getByRole('button',{name:'Student progress',exact:true}).click();
    await teacher.locator('.assignment-student').first().waitFor();
    assert.equal(await teacher.locator('.assignment-student').count(),2);
    assert.match(await teacher.locator(`.assignment-student[data-student="${env.STUDENT_ID}"]`).innerText(),/5 \/ 5/);
    assert.match(await teacher.locator(`.assignment-student[data-student="${env.STUDENT2_ID}"]`).innerText(),/0 \/ 5/);
    await teacher.locator(`.assignment-student[data-student="${env.STUDENT_ID}"]`).click();
    await teacher.locator('#student-word-count').filter({hasText:'10 of 10'}).waitFor();
    assert.match(await teacher.locator('#student-detail-metrics').innerText(),/10 \/ 570/);
    await teacher.getByRole('button',{name:'Back to assignment progress',exact:true}).click();
    await teacher.getByRole('button',{name:'Done',exact:true}).click();

    await student.setViewportSize({width:390,height:844});
    await student.evaluate(()=>Promise.all(document.getAnimations().map(a=>a.finished.catch(()=>{}))));
    assert.ok(await student.evaluate(()=>document.documentElement.scrollWidth<=innerWidth),'Mobile overflow');
    await student.screenshot({path:'.tmp/deployment/classroom-student-mobile.png',fullPage:true});
    await student.locator('#mobile-menu').click();
    await student.locator('#navigation [data-go=deck]').click();
    await student.locator('#word-search').fill('abandon');
    await student.locator('[data-word]').first().click();
    await student.locator('#dialog .word-detail-heading').waitFor();
    await student.locator('#dialog [data-action=close]').first().click();
    await student.locator('#logout-button').click();
    await student.locator('#auth-form').waitFor();
    assert.equal(await student.locator('#main').innerText(),'');
    await student.screenshot({path:'.tmp/deployment/classroom-login-mobile.png',fullPage:true});

    // Onboarding and valid/invalid joining through the actual forms.
    const oc=await browser.newContext();
    const other=await oc.newPage();
    await login(other,'TEACHER2');
    if(await other.locator('#onboarding-form').count()) {
      await other.locator('#onboarding-form input[name=name]').fill('Browser onboarding class');
      await other.locator('#onboarding-form button[type=submit]').click();
    } else {
      await other.locator('#class-add').click();
      await other.locator('#class-form input[name=name]').fill('Browser onboarding class');
      await other.locator('button[form=class-form]').click();
    }
    await other.locator('[data-action=invite]').first().waitFor();
    await other.locator('#navigation [data-go=assignments]').click();
    await other.locator('[data-action=new-assignment]').click();
    await other.locator('#assignment-form input[name=title]').fill('New member check');
    await other.locator('#assignment-form input[name=count]').fill('3');
    await other.locator('button[form=assignment-form]').click();
    await other.locator('#dialog').waitFor({state:'hidden'});
    await other.locator('#navigation [data-go=overview]').click();
    await other.locator('[data-action=invite]').first().click();
    const code=(await other.locator('.join-code').innerText()).trim();
    await other.locator('#dialog [data-action=close]').first().click();
    assert.equal(await other.locator('tr[data-student]').count(),0);
    const jc=await browser.newContext();const joining=await jc.newPage();
    await login(joining,'STUDENT2');
    await joining.locator('#class-add').click();
    await joining.locator('#class-form input[name=code]').fill('BAD-CODE');
    await joining.locator('button[form=class-form]').click();
    await joining.locator('#class-form [data-error]:visible').waitFor();
    await joining.locator('#class-form input[name=code]').fill(code);
    await joining.locator('button[form=class-form]').click();
    await joining.locator('#dialog').waitFor({state:'hidden'});
    await joining.waitForFunction(()=>document.querySelector('#breadcrumb-class').textContent==='Browser onboarding class');
    // The report can see a new join before the older dashboard has refreshed.
    await other.locator('#navigation [data-go=assignments]').click();
    await other.getByRole('button',{name:'Student progress',exact:true}).click();
    await other.locator(`.assignment-student[data-student="${env.STUDENT2_ID}"]`).click();
    await other.locator('#student-word-count').filter({hasText:'0 of 0'}).waitFor();
    assert.match(await other.locator('.student-detail-top').innerText(),/Other Student/);
    await other.getByRole('button',{name:'Done',exact:true}).click();
    await other.locator('#navigation [data-go=overview]').click();
    await other.locator('#refresh-button').click();
    await other.locator('tr[data-student]').waitFor();
    assert.equal(await other.locator('tr[data-student]').count(),1);
    // Verify a wrong current password never reaches the password update.
    await joining.locator('#account-button').click();
    await joining.locator('.account-password summary').click();
    const changedPassword=env.STUDENT2_PASSWORD+'-changed';
    await joining.locator('#password-form input[name=current]').fill('wrong-current-password');
    await joining.locator('#password-form input[name=password]').fill(changedPassword);
    await joining.locator('#password-form input[name=repeat]').fill(changedPassword);
    await joining.locator('#password-form [type=submit]').click();
    await joining.locator('#password-form [data-error]:visible').waitFor();
    assert.match(await joining.locator('#password-form [data-error]').innerText(),/incorrect/);
    await joining.locator('#password-form input[name=current]').fill(env.STUDENT2_PASSWORD);
    await joining.locator('#password-form [type=submit]').click();
    await joining.locator('#dialog').waitFor({state:'hidden'});
    await joining.locator('#account-button').click();
    await joining.locator('.account-password summary').click();
    await joining.locator('#password-form input[name=current]').fill(changedPassword);
    await joining.locator('#password-form input[name=password]').fill(env.STUDENT2_PASSWORD);
    await joining.locator('#password-form input[name=repeat]').fill(env.STUDENT2_PASSWORD);
    await joining.locator('#password-form [type=submit]').click();
    await joining.locator('#dialog').waitFor({state:'hidden'});
    assert.deepEqual(errors,[]);
    console.log('PASS: real class creation, joining, assignment instructions, scoped teacher reports, newly joined students, fresh detail metrics, practice persistence, mobile deck, password changes, and sign-out.');
  }finally{await browser.close();}
})().catch(error=>{console.error(error);process.exit(1);});
