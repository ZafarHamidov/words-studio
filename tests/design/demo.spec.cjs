const { test, expect } = require('@playwright/test');

async function open(page, role='student') {
  const remote=[];
  page.on('request',req=>{if(/supabase\.co|demo\.invalid/.test(req.url()))remote.push(req.url());});
  await page.addInitScript(()=>localStorage.setItem('words-studio-classroom-auth','real-session-sentinel'));
  await page.goto('/demo/?role='+role);
  await expect(page.locator('#workspace')).toBeVisible();
  return remote;
}
async function role(page, value) {
  await page.locator(`[data-demo-role="${value}"]`).click();
  await expect(page.locator('#navigation')).toContainText(value==='teacher'?'Students':'My learning');
  await expect(page.locator('#main')).toHaveAttribute('aria-busy','false');
}
async function noOverflow(page){expect(await page.evaluate(()=>document.documentElement.scrollWidth<=innerWidth)).toBe(true);}

test('public demo is isolated, practice persists, and teacher reports reflect the student',async({page})=>{
  const remote=await open(page);
  await expect(page.locator('.demo-bar')).toContainText('Sample classroom');
  await expect(page.locator('#logout-button')).toHaveText('Open real app');
  await page.locator('[data-action=practice]').first().click();
  for(let i=0;i<5;i++){
    await page.keyboard.press('Space');
    await expect(page.locator('[data-review=again]')).toBeVisible();
    await page.keyboard.press(i===0?'1':'2');
    if(i<4)await expect(page.locator('.practice-counter')).toHaveText(`${i+2} / 5`);
  }
  await expect(page.locator('.session-results')).toContainText('4');
  await expect(page.locator('.session-results')).toContainText('1');
  await expect(page.locator('.session-word-list button')).toHaveCount(5);
  await expect(page.getByRole('button',{name:'Finish session',exact:true})).toBeInViewport({ratio:1});
  await page.screenshot({path:'output/design/demo-session-complete.png',fullPage:true});
  await page.getByRole('button',{name:'Finish session',exact:true}).click();
  await page.reload();
  await expect(page.locator('.metric-number').first()).toHaveText('86 / 570');
  await role(page,'teacher');
  const row=page.locator('tr[data-student="demo-student"]');
  await expect(row.locator('.nums')).toContainText('86');
  await row.click();
  await expect(page.locator('#student-word-list .student-word')).toHaveCount(90);
  await page.getByRole('button',{name:'Done',exact:true}).click();
  await page.locator('#navigation [data-go=reports]').click();
  await expect(page.locator('.insight-grid .insight')).toHaveCount(3);
  await expect(page.locator('.report-students>button')).toHaveCount(10);
  const download=page.waitForEvent('download');
  await page.locator('[data-action=export]').click();
  const file=await download;
  expect(file.suggestedFilename()).toMatch(/^words-english-b2-/);
  const body=require('node:fs').readFileSync(await file.path(),'utf8');
  expect(body).toContain('Practice accuracy (self-reported)');
  expect(body).toContain('Alex Morgan');
  expect(await page.evaluate(()=>localStorage.getItem('words-studio-classroom-auth'))).toBe('real-session-sentinel');
  expect(remote).toEqual([]);
  await page.screenshot({path:'output/design/demo-teacher-reports.png',fullPage:true});
});

test('demo teachers create and manage assignments without a backend',async({page})=>{
  const remote=await open(page,'teacher');
  await page.locator('#navigation [data-go=assignments]').click();
  await page.locator('[data-action=new-assignment]').click();
  await page.locator('#assignment-form input[name=title]').fill('A manageable goal');
  await page.locator('#assignment-form input[name=start]').fill('30');
  await page.locator('#assignment-form input[name=count]').fill('10');
  await page.locator('button[form=assignment-form]').click();
  const card=page.locator('.assignment-card').filter({hasText:'A manageable goal'});
  await card.getByRole('button',{name:'View words',exact:true}).click();
  await page.getByRole('button',{name:'Edit assignment',exact:true}).click();
  await page.locator('#assignment-form input[name=title]').fill('A focused goal');
  await page.locator('button[form=assignment-form]').click();
  await page.locator('.assignment-card').filter({hasText:'A focused goal'}).getByRole('button',{name:'View words',exact:true}).click();
  await page.getByRole('button',{name:'Archive assignment',exact:true}).click();
  await page.locator('[data-assignment-view=archived]').click();
  await expect(page.locator('.assignment-list')).toContainText('A focused goal');
  await page.getByRole('button',{name:'View words',exact:true}).click();
  await page.getByRole('button',{name:'Restore assignment',exact:true}).click();
  await page.locator('[data-assignment-view=current]').click();
  await expect(page.locator('.assignment-list')).toContainText('A focused goal');
  await page.locator('#account-button').click();
  await expect(page.locator('#dialog')).toContainText('fictional demo account');
  await expect(page.locator('#password-form')).toHaveCount(0);
  await page.getByRole('button',{name:'Done',exact:true}).click();
  await page.locator('[data-demo-reset]').click();
  await page.locator('[data-demo-confirm]').click();
  await expect(page.locator('.demo-roles [aria-pressed=true]')).toHaveText('Student');
  await role(page,'teacher');
  await page.locator('#navigation [data-go=assignments]').click();
  await expect(page.locator('.assignment-list')).not.toContainText('A focused goal');
  expect(remote).toEqual([]);
});

test('session lengths, single-word practice, data help, and mobile navigation work',async({page})=>{
  await open(page);
  await page.locator('[data-action=study-options]').click();
  await page.locator('#study-options-form select').selectOption('10');
  await page.locator('button[form=study-options-form]').click();
  await expect(page.locator('.session-settings')).toContainText('10-word');
  await page.reload();
  await expect(page.locator('.session-settings')).toContainText('10-word');
  await page.locator('[data-action=practice]').first().click();
  await expect(page.locator('.practice-counter')).toHaveText('1 / 10');
  await page.keyboard.press('Escape');
  await page.locator('#navigation [data-go=deck]').click();
  await page.locator('#word-search').fill('abandon');
  await page.locator('[data-word="1"]').click();
  await expect(page.locator('[data-speak-word="1"]')).toBeVisible();
  await page.locator('[data-practice-word="1"]').click();
  await expect(page.locator('.practice-counter')).toHaveText('1 / 1');
  await page.keyboard.press('Space');
  await page.keyboard.press('2');
  await expect(page.locator('.session-word-list button')).toHaveCount(1);
  await page.getByRole('button',{name:'Finish session',exact:true}).click();
  await page.locator('[data-action=privacy]').click();
  await expect(page.locator('#dialog')).toContainText('fictional names');
  await page.getByRole('button',{name:'Done',exact:true}).click();
  await page.setViewportSize({width:390,height:844});
  await page.locator('#mobile-menu').click();
  await page.locator('#navigation [data-go=overview]').click();
  await noOverflow(page);
  await page.screenshot({path:'output/design/demo-student-mobile.png',fullPage:true});
  await role(page,'teacher');
  await page.locator('#mobile-menu').click();
  await page.locator('#navigation [data-go=reports]').click();
  await noOverflow(page);
  await page.screenshot({path:'output/design/demo-reports-mobile.png',fullPage:true});
});

test('a new demo class can be created, joined, and receive student practice',async({page})=>{
  await open(page,'teacher');
  await page.locator('#class-add').click();
  await page.locator('#class-form input[name=name]').fill('Conversation club');
  await page.locator('#class-form input[name=goal]').fill('20');
  await page.locator('button[form=class-form]').click();
  await expect(page.locator('#breadcrumb-class')).toHaveText('Conversation club');
  await page.locator('[data-action=invite]').first().click();
  const code=(await page.locator('.join-code').innerText()).trim();
  await page.getByRole('button',{name:'Close dialog',exact:true}).click();
  await role(page,'student');
  await page.locator('#class-add').click();
  await page.locator('#class-form input[name=code]').fill('INVALID');
  await page.locator('button[form=class-form]').click();
  await expect(page.locator('#class-form [data-error]')).toBeVisible();
  await page.locator('#class-form input[name=code]').fill(code);
  await page.locator('button[form=class-form]').click();
  await expect(page.locator('#breadcrumb-class')).toHaveText('Conversation club');
  await expect(page.locator('.metric-number').first()).toHaveText('0 / 570');
  await page.locator('[data-action=practice]').first().click();
  await page.keyboard.press('Space');
  await page.keyboard.press('2');
  await expect(page.locator('.practice-counter')).toHaveText('2 / 5');
  await page.getByRole('button',{name:'Close dialog',exact:true}).click();
  await role(page,'teacher');
  await expect(page.locator('#breadcrumb-class')).toHaveText('Conversation club');
  await expect(page.locator('tr[data-student="demo-student"]')).toContainText('1 word in practice');
});

test('demo recovery URLs never ask for a real password',async({page})=>{
  await page.goto('/demo/?auth=recovery');
  await expect(page.locator('#workspace')).toBeVisible();
  await expect(page.locator('input[type=password]')).toHaveCount(0);
});
