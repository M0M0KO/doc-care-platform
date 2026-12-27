import { test, expect, login, navigate, demoState } from './fixtures.js';

const main = (page, id) => page.locator(`.rail-main[data-val="${id}"]`);
const child = (page, id) => page.locator(`.rail-child[data-val="${id}"]`);
const filter = (page, id) => page.locator(`#main [data-ui=team-filter][data-val="${id}"]`);

test.beforeEach(async ({ page }) => {
  await page.clock.setFixedTime(new Date('2026-12-26T02:00:00Z'));
  await login(page, '900001');
});

test('首页根据实际待办提供分配入口，收起侧栏不会再插入主菜单', async ({ page }) => {
  const cards = page.locator('.admin-home .admin-links button:visible');
  await expect(cards).toHaveCount(0);
  const first = page.locator('[data-priority-task]').first();
  const id = await first.getAttribute('data-priority-task');
  await first.locator('[data-ui=team-open]').click();
  await expect(page.locator('#team-transfer [name=tasks]')).toHaveValue(id);
  await page.locator('#dialog .dialog-header button').first().click();
  const before = await page.locator('#main').innerText();
  await page.locator('.rail-toggle').click();
  await expect(cards).toHaveCount(0);
  expect(await page.locator('#main').innerText()).toBe(before);
  await page.locator('.rail-toggle').click();
  const count = await filter(page, 'late').locator('strong').textContent();
  await filter(page, 'late').click();
  await expect(page.locator('#admin-results [role=status]')).toContainText('共 ' + count + ' 条');
  await expect(filter(page, 'late')).toHaveAttribute('aria-pressed', 'true');
});

test('成员分工与任务分开，指定成员后切换状态保留人员和关键词', async ({ page }) => {
  await main(page, 'team').click();
  await expect(page).toHaveURL(/#admin-team$/);
  await expect(child(page, 'members')).toHaveAttribute('aria-current', 'location');
  await expect(page.locator('.team-roster')).toBeVisible();
  await expect(page.locator('#admin-results')).toHaveCount(0);
  const member = page.locator('[data-ui=team-profile][data-val=team-lin]');
  const count = (await member.innerText()).match(/\d+/)[0];
  await member.click();
  await expect(page.locator('.team-roster')).toHaveCount(0);
  await expect(page.locator('#admin-results [role=status]')).toContainText('共 ' + count + ' 条');
  const search = page.locator('#admin-search [name=query]');
  await search.fill('DOC-0001');
  await filter(page, 'calls').click();
  await expect(search).toHaveValue('DOC-0001');
  await expect(page.locator('#admin-search [name=member]')).toHaveValue('team-lin');
  await expect(page.locator('[data-admin-task="FOLLOW-DOC-0001"]')).toBeVisible();
  await expect(child(page, 'assign')).toHaveAttribute('aria-current', 'location');
});

test('权限变更仅归入操作记录，预览与切换账号相互独立', async ({ page }) => {
  await main(page, 'manage').click();
  const before = await demoState(page);
  const switchRole = page.locator('[data-ui=try-role][data-val=staff]');
  await expect(switchRole).toHaveCount(0);
  await navigate(page, 'work-today');
  await expect(page.locator('.v-review')).toContainText('只读');
  await main(page, 'manage').click();
  await expect(page.locator('#branch-manage')).toBeVisible();
  await expect(page.locator('.account-filters')).toBeHidden();
  expect(await demoState(page)).toEqual(before);
  await page.locator('[data-ui=volAssign][data-val=volunteer]').click();
  await page.locator('[form=assignment]').click();
  await expect(child(page, 'access-history')).toHaveCount(0);
  await main(page, 'log').click();
  await page.locator('#coord-log [data-val=access]').click();
  await expect(page.locator('#coord-log [data-val=access]')).toHaveAttribute('aria-pressed', 'true');
  await expect(page.locator('#coord-log')).toContainText('志愿者 · volunteer');
  await expect(page.locator('#coord-log')).not.toContainText('123456');
  await main(page, 'home').click();
  await page.locator('[data-ui=role-demo]').click();
  await switchRole.click();
  await expect(page).toHaveURL(/#work-today$/);
  await expect(page.locator('.v-review')).toHaveCount(0);
});

test('手机大字号下无需侧栏也能切换分工和任务，英文无横向溢出', async ({ page }) => {
  await page.setViewportSize({ width: 360, height: 800 });
  await page.locator('#reading-size').selectOption('large');
  await page.locator('.v-lang').first().click();
  const fits = async () =>
    expect(await page.evaluate(() => document.documentElement.scrollWidth)).toBeLessThanOrEqual(360);
  await expect(page.locator('.admin-home .admin-links button:visible')).toHaveCount(0);
  await fits();
  await page.locator('[data-ui=admin-menu]').click();
  await page.locator('.management-nav .rail-main[data-val=team]').click();
  await expect(page.locator('.team-roster')).toBeVisible();
  await page.locator('.team-switch').click();
  await expect(page.locator('#admin-results')).toBeVisible();
  await expect(page.locator('.team-filters')).toBeHidden();
  await page.locator('#team-status').selectOption('calls');
  await expect(page.locator('#team-status')).toHaveValue('calls');
  await expect(page.locator('[data-admin-task="FOLLOW-DOC-0001"]')).toBeVisible();
  await fits();
  await page.locator('.team-switch').click();
  await expect(page.locator('.team-roster')).toBeVisible();
  await fits();
  await page.locator('.team-switch').click();
  await expect(page.locator('#admin-results')).toBeVisible();
  await fits();
});
