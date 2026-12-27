import { test, expect, login, navigate } from './fixtures.js';

const tab = (page, key) => page.locator(`.vol-nav [data-val="${key}"]`);
const heading = (page) => page.locator('.vol-hub h1');
test.beforeEach(async ({ page }) => {
  await page.clock.setFixedTime(new Date('2026-12-26T02:00:00Z'));
  await login(page, 'volunteer');
});

test('志愿者的三个页面可以刷新、前进和后退，名单只引导进入获派任务', async ({ page }) => {
  await expect(page.locator('.family-rail .vol-nav button')).toHaveCount(3);
  await expect(page.locator('#main .vol-nav')).toHaveCount(0);
  await expect(heading(page)).toHaveText('今日随访');
  await tab(page, 'people').click();
  await expect(page).toHaveURL(/#volunteer-calls\/people$/);
  await page.reload();
  await expect(heading(page)).toHaveText('我的患者');
  await expect(tab(page, 'people')).toHaveAttribute('aria-current', 'page');
  await expect(page.locator('.vol-directory .vol-patient')).toHaveCount(2);
  await expect(page.locator('[data-call-action],.vol-record,.vol-group')).toHaveCount(0);
  await tab(page, 'history').click();
  await expect(page).toHaveURL(/#volunteer-calls\/history$/);
  await expect(heading(page)).toHaveText('随访记录');
  await expect(page.locator('.vol-directory,.vol-group')).toHaveCount(0);
  await page.goBack();
  await expect(heading(page)).toHaveText('我的患者');
  await page.goForward();
  await expect(heading(page)).toHaveText('随访记录');
  await page.goBack();
  await page.locator('.vol-directory [data-vol-patient="DOC-0002"] button').click();
  await expect(page).toHaveURL(/#volunteer-calls$/);
  await expect(page.locator('[data-vol-target="round:DOC-0002"]')).toBeFocused();
  await expect(page.locator('[data-ui=vol-claim][data-val="DOC-0002"]')).toBeVisible();
  await navigate(page, 'volunteer-calls/people/DOC-0003', 'volunteer-calls');
  await expect(page.locator('#main')).not.toContainText('DOC-0003');
});

test('收起导航或缩到手机时只保留一套志愿者菜单，不改变页面或所选记录', async ({ page }) => {
  const rail = page.locator('.rail-toggle');
  const nav = page.locator('.vol-nav');
  await tab(page, 'people').click();
  await expect(heading(page)).toHaveText('我的患者');
  await rail.click();
  await expect(page.locator('#main .vol-nav')).toBeVisible();
  await expect(nav).toHaveCount(1);
  await tab(page, 'history').click();
  await expect(heading(page)).toHaveText('随访记录');
  await rail.click();
  await expect(page.locator('.family-rail .vol-nav')).toBeVisible();
  await page.setViewportSize({ width: 320, height: 680 });
  await page.locator('#reading-size').selectOption('large');
  await page.locator('.v-lang').click();
  await expect(heading(page)).toHaveText('Call history');
  await expect(tab(page, 'history')).toHaveAttribute('aria-current', 'page');
  await expect(page.locator('#main .vol-nav button')).toHaveCount(3);
  await expect(nav).toHaveCount(1);
  expect(await page.evaluate(() => document.documentElement.scrollWidth <= innerWidth + 1)).toBe(true);
  await tab(page, 'people').click();
  await page.setViewportSize({ width: 1366, height: 760 });
  await expect(heading(page)).toHaveText('My patients');
  await expect(page.locator('.family-rail .vol-nav')).toBeVisible();
  await expect(nav).toHaveCount(1);
});
