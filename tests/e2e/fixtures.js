import { test as base, expect } from '@playwright/test';

// 每个用例使用独立浏览器上下文。即使开发机已登录，也不会请求真实的模拟库。
export const test = base.extend({
  page: async ({ page }, use) => {
    const errors = [];
    page.on('pageerror', (error) => errors.push(error.message));
    await page.route('https://**/*', (route) => route.abort());
    await use(page);
    expect(errors).toEqual([]);
  },
});
export { expect };

export async function login(page, account, entry = './') {
  const start = {
    family: 'care-home',
    staff: 'work-today',
    staff02: 'work-today',
    900001: 'accounts',
    volunteer: 'volunteer-calls',
  };
  await page.goto(entry);
  await page.locator('#account-login [name="account"]').fill(account);
  await page.locator('#account-login [name="code"]').fill('123456');
  await page.locator('[form="account-login"]').click();
  await expect(page).toHaveURL(new RegExp('#' + start[account] + '$'));
  await expect(page.locator('#account-login')).toHaveCount(0);
}

export async function navigate(page, route, destination = route) {
  await page.evaluate((hash) => {
    location.hash = hash;
  }, route);
  await expect(page).toHaveURL(new RegExp('#' + destination + '$'));
}

export async function demoState(page) {
  return page.evaluate(() => JSON.parse(sessionStorage.getItem('care.demo.records')));
}

export async function revealAvailable(page) {
  const group = page.locator('[data-vol-group="available"]');
  await expect(group).toBeVisible();
  if (!(await group.evaluate((el) => el.open))) await group.locator('summary').click();
}
