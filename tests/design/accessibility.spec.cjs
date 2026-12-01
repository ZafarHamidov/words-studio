const { test, expect } = require('@playwright/test');
const AxeBuilder = require('@axe-core/playwright').default;

async function audit(page, label) {
  const result = await new AxeBuilder({ page }).withTags(['wcag2a','wcag2aa','wcag21aa']).analyze();
  await test.info().attach(label, { body: JSON.stringify(result.violations,null,2), contentType:'application/json' });
  expect(result.violations.map(v=>({id:v.id,impact:v.impact,nodes:v.nodes.map(n=>({target:n.target,summary:n.failureSummary}))}))).toEqual([]);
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
});

test('teacher roster, reports and demo controls are accessible',async({page})=>{
  await page.goto('/demo/?role=teacher');
  await expect(page.locator('#workspace')).toBeVisible();
  await audit(page,'teacher-overview');
  await page.locator('#navigation [data-go=reports]').click();
  await audit(page,'teacher-reports');
  await page.locator('[data-demo-reset]').click();
  await audit(page,'demo-reset');
});
