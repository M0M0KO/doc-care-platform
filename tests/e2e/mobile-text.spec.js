import { test, expect, login, navigate } from './fixtures.js';

test('手机字号即时生效，保留未保存的内容和下次打开的偏好', async ({ page }) => {
  await page.setViewportSize({ width: 320, height: 640 });
  await login(page, 'family');
  const size = page.getByRole('combobox', { name: '调整字号' });
  const root = page.locator('html');
  await expect(size).toHaveValue('auto');
  await navigate(page, 'care-note');
  const detail = page.locator('#v-daily [name=detail]');
  await detail.fill('今天上午睁眼两次');
  await size.selectOption('medium');
  await expect(root).toHaveCSS('font-size', '18px');
  await size.selectOption('large');
  await expect(root).toHaveCSS('font-size', '20px');
  await expect(detail).toHaveValue('今天上午睁眼两次');
  const date = page.locator('#v-daily [name=date]');
  expect(
    await date.evaluate((el) => el.clientWidth / parseFloat(getComputedStyle(el).fontSize)),
  ).toBeGreaterThan(9);
  const menu = page.locator('.family-menu-toggle');
  await expect(menu).toHaveAttribute('aria-expanded', 'false');
  await menu.click();
  await page.locator('.family-nav [data-val=care-assistant]').click();
  await expect(page.locator('#v-chat')).toBeVisible();
  await page.reload();
  await expect(size).toHaveValue('large');
  await expect(root).toHaveCSS('font-size', '20px');
  await size.selectOption('auto');
  await expect(root).toHaveCSS('font-size', '16px');
  await expect(page.locator('.family-nav [data-val=care-note]')).toBeVisible();
  await expect(menu).toBeHidden();
});

test('手机端改字号不影响登录信息、语言和志愿者权限', async ({ page }) => {
  await page.setViewportSize({ width: 390, height: 844 });
  await page.goto('./');
  const size = page.locator('#reading-size');
  await page.locator('#account-login [name=account]').fill('volunteer');
  await size.selectOption('large');
  await expect(page.locator('#account-login [name=account]')).toHaveValue('volunteer');
  await page.locator('#account-login [name=code]').fill('123456');
  await page.locator('[form=account-login]').click();
  await expect(page.locator('.vol-nav')).toBeVisible();
  await size.selectOption('medium');
  await expect(page.locator('html')).toHaveCSS('font-size', '18px');
  await page.locator('.v-lang').click();
  await expect(page.getByRole('combobox', { name: 'Text size' })).toHaveValue('medium');
  await expect(page.locator('.vol-nav button')).toHaveCount(3);
  await page.setViewportSize({ width: 1366, height: 805 });
  await expect(size).toBeHidden();
  await expect(page.locator('html')).toHaveCSS('font-size', '16px');
});

for (const [width, height] of [
  [320, 640],
  [390, 844],
]) {
  test(`家属端放大至 200% 时主要操作可触达且页面不横向溢出（${width}px）`, async ({ page }) => {
    await page.setViewportSize({ width, height });
    await page.goto('./');
    await page.evaluate(() =>
      document.documentElement.style.setProperty('font-size', '200%', 'important'),
    );
    await expect(page.locator('html')).toHaveCSS('font-size', '32px');

    const check = async (selector) => {
      const control = page.locator(selector);
      // 验证可以滚动到并点击，避免真的发送提问、导出报告或提交求助。
      await control.click({ trial: true });
      expect(
        await page.evaluate(() => document.documentElement.scrollWidth),
        selector,
      ).toBeLessThanOrEqual(width + 1);
      expect(
        await control.evaluate((el) => {
          const { left, right } = el.getBoundingClientRect();
          return left >= -1 && right <= innerWidth + 1 && el.scrollWidth <= el.clientWidth + 1;
        }),
        selector,
      ).toBe(true);
    };

    await page.locator('#account-login [name=account]').fill('family');
    await page.locator('#account-login [name=code]').fill('123456');
    await check('[form=account-login]');
    await page.locator('[form=account-login]').click();
    await check('.family-actions [data-val=care-assistant]');
    await page.locator('.family-actions [data-val=care-assistant]').click();
    await check('#v-chat [name=question]');
    await check('[form=v-chat]');
    await navigate(page, 'my-report');
    await check('.v-report-state [data-ui=export]');
    await navigate(page, 'care-help/request');
    await check('[form=v-help]');
    await navigate(page, 'care-note');
    await page.locator('.v-lang').click();
    await check('#v-daily [name=time]');
  });
}
