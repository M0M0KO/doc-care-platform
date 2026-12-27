import { test, expect, login, navigate } from './fixtures.js';
const link = (page, id) => page.locator('.rail-main[data-val="' + id + '"]');
const child = (page, id) => page.locator('.rail-child[data-val="' + id + '"]');

test('旧网址只清理数字版本，管理首页使用插图，账号管理只展开角色筛选', async ({ page }) => {
  await login(page, '900001', './?v=70&lang=zh');
  await expect(page).toHaveURL(/\?lang=zh#accounts$/);
  await expect(link(page, 'home').locator('.v-art')).toBeVisible();
  await page.goto('./?v=70#account-settings');
  await expect(page).toHaveURL(/\/#account-settings$/);
  await expect(page.locator('.account-filters')).toBeHidden();
  await expect(page.locator('#branch-manage .rail-child')).toHaveText([
    '患者与家属',
    '工作人员',
    '志愿者',
  ]);
  await expect(
    page.locator('#cloud-settings,[data-ui=try-role],#main [data-ui=admin-view]:not([data-val=home])'),
  ).toHaveCount(0);
  await expect(page.locator('#main [data-ui=add-account]')).toBeVisible();
  const branch = link(page, 'stats');
  await branch.hover();
  for (const button of [branch, page.locator('.rail-expand[data-val=stats]')]) {
    await expect(button).toHaveCSS('background-color', 'rgba(0, 0, 0, 0)');
  }
});

test('账号子菜单按角色显示数量，点父菜单返回全部，手机筛选沿用当前角色', async ({ page }) => {
  await login(page, '900001');
  const manage = link(page, 'manage');
  const role = (key) => page.locator(`#branch-manage .rail-child[data-val="${key}"]`);
  const cards = page.locator('.admin-accounts .v-box h2');
  await expect(manage).toHaveAttribute('data-count', '12');
  await page.locator('.rail-expand[data-val=manage]').click();
  await expect(page).toHaveURL(/#accounts$/);
  const groups = [
    ['family', '患者与家属', 9],
    ['staff', '工作人员', 2],
    ['volunteer', '志愿者', 1],
  ];
  for (const [id, , count] of groups) {
    await expect(role(id)).toHaveAttribute('data-count', String(count));
  }
  for (const [id, label, count] of groups) {
    await role(id).click();
    await expect(page.locator('#branch-manage [aria-current=location]')).toHaveAttribute('data-val', id);
    await expect(page.locator('.account-list-head')).toContainText(`共 ${count} 个账号`);
    await expect(cards).toHaveCount(count);
    await expect(cards.filter({ hasText: label })).toHaveCount(count);
  }
  await manage.click();
  await expect(page.locator('.account-list-head')).toContainText('共 12 个账号');
  await expect(cards).toHaveCount(12);
  await expect(page.locator('#branch-manage [aria-current=location]')).toHaveCount(0);
  await role('staff').click();
  await page.reload();
  await expect(role('staff')).toHaveAttribute('aria-current', 'location');
  await expect(cards).toHaveCount(2);
  await page.setViewportSize({ width: 390, height: 820 });
  const filters = page.locator('#main .account-filters');
  await expect(filters).toBeVisible();
  await expect(filters.locator('button')).toHaveCount(4);
  await expect(filters.locator('[aria-pressed=true]')).toHaveAttribute('data-val', 'staff');
  await filters.locator('[data-val=family]').click();
  await expect(cards).toHaveCount(9);
  await page.setViewportSize({ width: 1280, height: 900 });
  await expect(filters).toBeHidden();
  await expect(role('family')).toHaveAttribute('aria-current', 'location');
  page.once('dialog', (dialog) => dialog.accept());
  await page.locator('[data-ui=toggle][data-val=family]').click();
  await expect(page.locator('[data-ui=toggle][data-val=family]')).toContainText('恢复账号');
  await expect(role('family')).toHaveAttribute('data-count', '9');
  await expect(manage).toHaveAttribute('data-count', '12');
});

test('系统设置与团队分工支持独立地址、刷新和后退，收起时保留分区入口', async ({ page }) => {
  await login(page, '900001');
  await link(page, 'settings').click();
  await expect(page.locator('#admin-rules')).toBeVisible();
  await expect(page.locator('#cloud-settings,#coord-settings,#agent-settings')).toHaveCount(0);
  await expect(page.locator('.admin-tabs')).toBeHidden();
  await child(page, 'limits').click();
  await expect(page.locator('#coord-settings')).toBeVisible();
  await expect(page.locator('#admin-rules,#cloud-settings')).toHaveCount(0);
  await child(page, 'sync').click();
  await expect(page).toHaveURL(/#admin-settings\/sync$/);
  await page.reload();
  await expect(page.locator('#cloud-mail')).toBeVisible();
  await expect(page.locator('#admin-rules,#coord-settings')).toHaveCount(0);
  await page.goBack();
  await expect(child(page, 'limits')).toHaveAttribute('aria-current', 'location');
  await page.locator('.rail-toggle').click();
  await expect(page.locator('.admin-tabs')).toBeHidden();
  await page.locator('.rail-toggle').click();
  await child(page, 'reminders').click();
  await expect(page.locator('#admin-rules')).toBeVisible();
  await navigate(page, 'admin-team/members');
  await expect(page.locator('.team-roster')).toBeVisible();
  await page.reload();
  await expect(page.locator('.team-roster')).toBeVisible();
  await expect(page.locator('#admin-results')).toHaveCount(0);
});

test('窄屏数据统计按分区显示，切换质量与工作量保留日期', async ({ page }) => {
  await page.setViewportSize({ width: 320, height: 720 });
  await login(page, '900001');
  await navigate(page, 'admin-stats');
  await page.locator('[data-ui=stats-period][data-val="30"]').click();
  await expect(page.locator('#quality-metrics')).toBeVisible();
  await expect(page.locator('.coord-table,#quality67')).toHaveCount(0);
  await page.locator('[data-val="stats:workload"]').click();
  await expect(page.locator('#work-stats .coord-table')).toBeVisible();
  await expect(page.locator('[data-ui=stats-period][data-val="30"]')).toHaveAttribute(
    'aria-pressed',
    'true',
  );
  await expect(page.locator('#quality-metrics,#quality67')).toHaveCount(0);
  await page.locator('[data-val="stats:current"]').click();
  await expect(page.locator('#quality67')).toBeVisible();
  await expect(page.locator('#work-stats')).toHaveCount(0);
  await expect
    .poll(() => page.evaluate(() => document.documentElement.scrollWidth))
    .toBeLessThanOrEqual(321);
});
