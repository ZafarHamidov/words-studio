const {test,expect}=require('@playwright/test');

async function open(page,role='student',width=390){
  await page.setViewportSize({width,height:844});
  await page.goto('/demo/?role='+role);
  await expect(page.locator('#workspace')).toBeVisible();
}
async function fits(page){expect(await page.evaluate(()=>document.documentElement.scrollWidth<=innerWidth)).toBe(true);}

test('assignment reports keep filters, students and downloads usable on phones and enlarged text',async({page,browserName})=>{
  await open(page,'teacher',320);
  await page.locator('#mobile-menu').click();
  await page.locator('#navigation [data-go=assignments]').click();
  await page.getByRole('button',{name:'Student progress',exact:true}).click();
  await expect(page.locator('.assignment-student')).toHaveCount(10);
  await fits(page);
  await page.locator('#assignment-student-filter').selectOption('new');
  await expect(page.locator('.assignment-student')).toHaveCount(6);
  await page.screenshot({path:`output/design/${browserName}-assignment-progress-mobile.png`});
  await page.setViewportSize({width:390,height:844});
  await page.addStyleTag({content:'html{font-size:200%!important}'});
  await fits(page);
  await page.locator('#assignment-student-search').fill('Jordan');
  await expect(page.locator('.assignment-student')).toHaveCount(1);
  await page.getByRole('button',{name:'Download full report',exact:true}).scrollIntoViewIfNeeded();
  await expect(page.getByRole('button',{name:'Download full report',exact:true})).toBeInViewport({ratio:1});
  await fits(page);
});

test('mobile navigation keeps focus inside and restores the page on closing or resizing',async({page})=>{
  await open(page);
  await page.locator('#mobile-menu').click();
  await expect(page.locator('#sidebar-close')).toBeFocused();
  await expect(page.locator('.page-shell')).toHaveJSProperty('inert',true);
  await page.keyboard.press('Shift+Tab');
  await expect(page.locator('#account-button')).toBeFocused();
  await page.keyboard.press('Tab');
  await expect(page.locator('#sidebar-close')).toBeFocused();
  await page.keyboard.press('Escape');
  await expect(page.locator('.page-shell')).toHaveJSProperty('inert',false);
  await expect(page.locator('#mobile-menu')).toHaveAttribute('aria-expanded','false');
  await page.locator('#mobile-menu').click();
  await page.locator('#account-button').click();
  await page.keyboard.press('Escape');
  await expect(page.locator('#dialog')).not.toBeVisible();
  await expect(page.locator('#mobile-menu')).toBeFocused();
  await expect(page.locator('.page-shell')).toHaveJSProperty('inert',false);
  await page.locator('#mobile-menu').click();
  await page.locator('#navigation [data-go=deck]').click();
  await expect(page.locator('#word-search')).toBeVisible();
  await expect(page.locator('#main')).toBeFocused();
  await page.locator('#mobile-menu').click();
  await page.setViewportSize({width:1024,height:768});
  await expect(page.locator('.page-shell')).toHaveJSProperty('inert',false);
  await fits(page);
});

test('small screens and enlarged text keep learning and quiz actions usable',async({page,browserName})=>{
  await open(page,'student',320);
  await fits(page);
  await page.setViewportSize({width:390,height:844});
  await page.addStyleTag({content:'html{font-size:200%!important}'});
  await fits(page);
  for(const metric of await page.locator('.metric-number').all())expect(await metric.evaluate(el=>el.scrollWidth<=el.clientWidth)).toBe(true);
  await page.locator('[data-action=quiz]').click();
  await page.locator('[data-quiz-choice]').first().click();
  await expect(page.locator('[data-action=quiz-next]')).toBeInViewport({ratio:1});
  await fits(page);
  await page.screenshot({path:`output/design/${browserName}-large-text-quiz.png`,fullPage:true});
  await page.keyboard.press('Escape');
  await page.locator('[data-action=practice]').first().click();
  await page.locator('[data-action=reveal]').click();
  await expect(page.locator('[data-review=remembered]')).toBeInViewport({ratio:1});
  await fits(page);
});

test('teacher roster stays usable on narrow phones',async({page,browserName})=>{
  await open(page,'teacher',320);
  await fits(page);
  await page.locator('[data-filter=new]').click();
  await expect(page.locator('#student-rows')).toContainText('Jordan Lee');
  await page.locator('tr[data-student]').click();
  await expect(page.locator('#student-word-count')).toHaveText('0 of 0 practiced words');
  await fits(page);
  await page.screenshot({path:`output/design/${browserName}-narrow-student-detail.png`,fullPage:true});
});

test('tablet navigation gives the practice card room and closes behind account dialogs',async({page})=>{
  await open(page,'student',820);
  await expect(page.locator('#mobile-menu')).toBeVisible();
  await expect(page.locator('#sidebar')).not.toBeVisible();
  await fits(page);
  await page.locator('#mobile-menu').click();
  await expect(page.locator('#sidebar')).toBeVisible();
  await page.locator('#account-button').click();
  await expect(page.locator('#dialog')).toBeVisible();
  await expect(page.locator('#sidebar')).not.toBeVisible();
  await page.keyboard.press('Escape');
  await expect(page.locator('#mobile-menu')).toBeFocused();
  await page.screenshot({path:'output/design/tablet-study-dashboard.png',fullPage:true});
});
