import { test, expect, login, navigate } from './fixtures.js';
const link = (page, id) => page.locator('.rail-main[data-val="' + id + '"]');
const child = (page, id) => page.locator('.rail-child[data-val="' + id + '"]');

test('旧网址只清理数字版本，管理首页使用插图，账号管理不再有子项或同步按钮', async ({ page }) => {
  await login(page, '900001', './?v=70&lang=zh');
  await expect(page).toHaveURL(/\?lang=zh#accounts$/);
  await expect(link(page, 'home').locator('.v-art')).toBeVisible();
  await page.goto('./?v=70#account-settings');
  await expect(page).toHaveURL(/\/#account-settings$/);
  await expect(page.locator('.account-filters')).toBeVisible();
  await expect(
    page.locator(
      '#branch-manage,#cloud-settings,[data-ui=try-role],#main [data-ui=admin-view]:not([data-val=home])',
    ),
  ).toHaveCount(0);
  await expect(page.locator('#main [data-ui=add-account]')).toBeVisible();
  const branch = link(page, 'stats');
  await branch.hover();
  for (const button of [branch, page.locator('.rail-expand[data-val=stats]')]) {
    await expect(button).toHaveCSS('background-color', 'rgba(0, 0, 0, 0)');
  }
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
  await page.locator('.admin-tabs [data-val="settings:reminders"]').click();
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
