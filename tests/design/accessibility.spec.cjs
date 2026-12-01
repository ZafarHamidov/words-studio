const { test, expect } = require('@playwright/test');
const AxeBuilder = require('@axe-core/playwright').default;

async function audit(page, label) {
  const result = await new AxeBuilder({ page }).withTags(['wcag2a','wcag2aa','wcag21aa']).analyze();
  require('node:fs').mkdirSync('output/design/a11y',{recursive:true});
  require('node:fs').writeFileSync(`output/design/a11y/${label}.json`,JSON.stringify(result.violations,null,2));
  await test.info().attach(label, { body: JSON.stringify(result.violations,null,2), contentType:'application/json' });
  expect.soft(result.violations.map(v=>({id:v.id,impact:v.impact,nodes:v.nodes.map(n=>({target:n.target,summary:n.failureSummary}))}))).toEqual([]);
}

test('student learning, word deck, practice and account are accessible',async({page})=>{
  await page.goto('/demo/?role=student');
  await expect(page.locator('#workspace')).toBeVisible();
  await audit(page,'student-overview');
  await page.locator('[data-action=practice]').first().click();
  await page.keyboard.press('Space');
  await audit(page,'practice');
  await page.keyboard.press('Escape');
  await page.locator('#navigation [data-go=deck]').click();
  await audit(page,'word-deck');
  await page.locator('#account-button').click();
  await audit(page,'account');
  await page.keyboard.press('Escape');
  await page.locator('#navigation [data-go=overview]').click();
  await page.locator('[data-action=quiz]').click();
  await audit(page,'quiz');
  await page.locator('[data-quiz-choice]').first().click();
  await audit(page,'quiz-feedback');
});

test('teacher roster, reports and demo controls are accessible',async({page})=>{
  await page.goto('/demo/?role=teacher');
  await expect(page.locator('#workspace')).toBeVisible();
  await audit(page,'teacher-overview');
  await page.locator('#navigation [data-go=reports]').click();
  await audit(page,'teacher-reports');
  await page.locator('#navigation [data-go=assignments]').click();
  await page.locator('[data-action=new-assignment]').click();
  await page.locator('#assignment-form input[name=title]').fill('Class reading');
  await page.locator('#assignment-form textarea[name=instructions]').fill('Use five words in a paragraph about your reading.');
  await audit(page,'assignment-instructions-form');
  await page.locator('button[form=assignment-form]').click();
  await page.locator('.assignment-card').filter({hasText:'Class reading'}).getByRole('button',{name:'View words',exact:true}).click();
  await audit(page,'assignment-instructions-detail');
  await page.keyboard.press('Escape');
  await page.locator('.assignment-card').filter({hasText:'Class reading'}).getByRole('button',{name:'Student progress',exact:true}).click();
  await expect(page.locator('.assignment-student')).toHaveCount(10);
  await audit(page,'assignment-student-progress');
  await page.setViewportSize({width:390,height:844});
  await audit(page,'assignment-student-progress-mobile');
  await page.keyboard.press('Escape');
  await page.locator('[data-demo-reset]').click();
  await audit(page,'demo-reset');
});

test('sign-in, default student signup and mobile views are accessible',async({page})=>{
  await page.route('**/classroom/supabase.js',route=>route.fulfill({contentType:'application/javascript',body:"window.supabase={createClient:()=>({auth:{getSession:async()=>({data:{session:null}}),onAuthStateChange:()=>({})}})};"}));
  await page.goto('/classroom/');
  await expect(page.locator('#auth-form')).toBeVisible();
  await audit(page,'login');
  await page.locator('[data-auth-mode=signup]').click();
  await audit(page,'signup');
  await page.setViewportSize({width:390,height:844});
  await audit(page,'signup-mobile');
  await page.goto('/demo/?role=student');
  await expect(page.locator('#workspace')).toBeVisible();
  await audit(page,'student-mobile');
});
