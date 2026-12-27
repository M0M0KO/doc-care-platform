import { test, expect, login, navigate, demoState } from './fixtures.js';

const launcher = (page) => page.locator('#main [data-ui=role-demo]');
const option = (page, id) => page.locator('#demo-identity').selectOption(id);

test('角色演示集中在首页，账号管理保留操作，患者姓名直达对应只读档案', async ({ page }) => {
  await login(page, '900001');
  await expect(launcher(page)).toHaveCount(1);
  await expect(page.locator('.management-nav [data-val=staff]')).toHaveCount(0);
  await page.locator('.rail-main[data-val=manage]').click();
  await expect(page.locator('#main [data-ui=add-account]')).toBeVisible();
  await expect(page.locator('.admin-accounts')).not.toContainText(
    /密码|切换为|模拟库|只读查看|权限变更/,
  );
  await expect(page.locator('.admin-accounts [data-ui=volAssign]')).toBeVisible();
  await expect(page.locator('.admin-accounts [data-ui=toggle]')).toHaveCount(2);
  await expect(page.locator('.admin-accounts [data-ui=toggle-issued]')).toHaveCount(10);
  await page.locator('.rail-main[data-val=patients]').click();
  await expect(page.locator('#admin-results')).toBeVisible();
  await expect(page.locator('#main')).not.toContainText('预览');
  const before = await demoState(page);
  await page.locator('[data-admin-patient="DOC-0003"] .admin-file-name').click();
  await expect(page.locator('#admin-patient')).toHaveValue('DOC-0003');
  await expect(page.locator('#main h1')).toContainText('DOC-0003');
  await expect(page.locator('.v-review')).toContainText('只读');
  await expect(page.locator('#review-section, [data-ui=try-role]')).toHaveCount(0);
  expect(await demoState(page)).toEqual(before);
});

test('选中模拟家属后可只读或切换角色，停用账号不会进入演示选择器', async ({ page }) => {
  await login(page, '900001');
  await navigate(page, 'account-settings');
  page.once('dialog', (dialog) => dialog.accept());
  await page.locator('[data-ui=toggle-issued][data-val=family02]').click();
  await navigate(page, 'accounts');
  await launcher(page).click();
  await expect(page.locator('#demo-identity option[value=family02]')).toHaveCount(0);
  await option(page, 'family04');
  await page.locator('#demo-actions [data-ui=admin-view]').click();
  await expect(page.locator('#admin-patient')).toHaveValue('DOC-0004');
  await expect(page.locator('.v-review')).toContainText('家属视图');
  await page.locator('.v-review [data-val=home]').click();
  await launcher(page).click();
  await option(page, 'family04');
  await page.locator('#demo-actions [data-ui=try-role]').click();
  await expect(page).toHaveURL(/#care-home$/);
  await expect(page.locator('.v-review')).toHaveCount(0);
  await expect(page.locator('#care-checklist')).toBeVisible();
  await page.locator('.family-profile summary').click();
  await page.locator('[data-ui=back-admin]').click();
  await expect(launcher(page)).toBeVisible();
});

test('手机可从管理首页切换志愿者后返回，直接登录的志愿者没有管理员入口', async ({ page }) => {
  await page.setViewportSize({ width: 320, height: 700 });
  await login(page, '900001');
  await launcher(page).click();
  await option(page, 'volunteer');
  await expect(page.locator('#demo-actions [data-ui=admin-view]')).toHaveCount(0);
  await page.locator('#demo-actions [data-ui=try-role]').click();
  await expect(page).toHaveURL(/#volunteer-calls$/);
  await expect(page.locator('#main')).not.toContainText('王建国');
  await page.locator('#reading-size').selectOption('large');
  expect(await page.evaluate(() => document.documentElement.scrollWidth <= innerWidth + 1)).toBe(true);
  await page.locator('[data-ui=back-admin]').click();
  await expect(launcher(page)).toBeVisible();
  await page.locator('[data-ui=logout]').click();
  await expect(page.locator('#account-login')).toBeVisible();
  await login(page, 'volunteer');
  await expect(page.locator('[data-ui=back-admin]')).toHaveCount(0);
  await navigate(page, 'accounts', 'volunteer-calls');
});
