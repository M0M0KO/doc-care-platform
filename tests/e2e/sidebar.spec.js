import { test, expect, login, navigate } from './fixtures.js';

const choose = (page, style) => page.locator(`.rail-styles input[value="${style}"]`).check();

test('快捷侧栏按角色搜索、固定入口并跟随待办归属', async ({ page }) => {
  await login(page, 'staff');
  const nav = page.locator('.staff-nav');
  const today = nav.locator('[data-val=work-today]');
  for (const scope of ['team', 'mine', 'unassigned']) {
    const button = page.locator(`[data-ui=task-scope][data-val=${scope}]`);
    await button.click();
    const count = await button.locator('b').innerText();
    await expect(today).toHaveAttribute('data-count', count);
  }
  const search = page.getByRole('searchbox', { name: '搜索功能' });
  await page.keyboard.press('/');
  await expect(search).toBeFocused();
  await search.fill('系统设置');
  await expect(nav.locator('button:visible')).toHaveCount(0);
  await expect(nav.getByRole('status')).toHaveText('没有匹配的功能');
  await search.fill('reports');
  await expect(nav.locator('button:visible')).toHaveText('综合报告');
  await nav.getByRole('checkbox', { name: '固定综合报告' }).check();
  await search.press('Enter');
  await expect(page).toHaveURL(/#work-reports$/);
  await page.reload();
  await expect(nav.locator('button')).toHaveCount(8);
  await expect(nav.locator('button').first()).toHaveText('综合报告');
  const pin = nav.getByRole('checkbox', { name: '固定综合报告' });
  await expect(pin).toBeChecked();
  await pin.uncheck();
  await expect(pin).not.toBeChecked();
  await expect(nav.locator('button').first()).toHaveText('今日待办');
  await navigate(page, 'work-integrations');
  await expect(nav.locator('[aria-current]')).toHaveText('综合报告');
});

test('家属切换样式保留未保存记录、折叠和大字手机菜单', async ({ page }) => {
  await login(page, 'family');
  await navigate(page, 'care-note');
  const rail = page.locator('.family-rail');
  const text = page.locator('#v-daily [name=detail]');
  await text.fill('今天上午');
  await text.press('/');
  await choose(page, 'overview');
  await expect(rail.locator('.rail-bars span')).toHaveCount(7);
  await expect(rail.locator('.rail-activity')).toContainText('新增照护记录');
  await choose(page, 'grouped');
  await expect(rail.locator('.rail-heading')).toHaveText(['日常照护', '咨询与帮助']);
  await expect(text).toHaveValue('今天上午/');
  await page.locator('.rail-toggle').click();
  await expect(rail).toBeHidden();
  await page.setViewportSize({ width: 320, height: 640 });
  await page.locator('#reading-size').selectOption('large');
  await page.locator('.family-menu-toggle').click();
  await expect(rail.locator('[data-val=care-assistant]')).toBeVisible();
  await expect(page.locator('.rail-tools')).toBeHidden();
  await expect(text).toHaveValue('今天上午/');
  await page.setViewportSize({ width: 1366, height: 768 });
  await page.locator('.rail-toggle').click();
  await expect(rail).toBeVisible();
  await page.reload();
  await expect(rail).toHaveAttribute('data-skin', 'grouped');
  await navigate(page, 'care-learning');
  await expect(rail.locator('[aria-current]')).toHaveText('问助手');
});

test('管理员三种侧栏在笔记本完整可见，中英文和只读预览可切换', async ({ page }) => {
  await page.setViewportSize({ width: 1366, height: 768 });
  await login(page, '900001');
  await navigate(page, 'admin-settings');
  const rail = page.locator('.family-rail');
  for (const language of ['zh', 'en']) {
    if (language === 'en') await page.locator('.v-lang').click();
    for (const style of ['quick', 'overview', 'grouped']) {
      await choose(page, style);
      await expect(rail).toHaveAttribute('data-skin', style);
      await expect(rail.locator('nav button')).toHaveCount(11);
      await expect(rail.locator('.nav-readonly')).toHaveCount(2);
      await expect(rail.locator('[aria-current]')).toHaveAttribute('data-val', 'settings');
      expect(
        await rail.locator('.rail-body').evaluate((el) => el.scrollHeight - el.clientHeight),
        style + ' ' + language,
      ).toBeLessThanOrEqual(1);
      await expect(rail.locator('.rail-toggle')).toBeInViewport();
    }
  }
  await rail.locator('[data-val=staff]').click();
  await expect(page.locator('.v-review')).toBeVisible();
  await choose(page, 'quick');
  await rail.locator('input[type=search]').fill('Research');
  await expect(rail.locator('nav button:visible')).toHaveCount(1);
  await expect(rail.locator('nav button:visible')).toHaveAttribute('data-val', 'research');
  await expect(page.locator('.staff-nav')).toHaveCount(0);
});
