import { test, expect, login, navigate, demoState } from './fixtures.js';

test.beforeEach(async ({ page }) => {
  await page.clock.setFixedTime(new Date('2026-12-26T02:00:00Z'));
  await login(page, '900001');
});

test('优先协调与任务分配使用一致的插图，分类名称和负责人同列显示', async ({ page }) => {
  const first = page.locator('[data-priority-task]').first();
  const title = await first.locator('.task-kind').getAttribute('title');
  const id = await first.getAttribute('data-priority-task');
  const art = await first.locator('.task-kind .v-art').getAttribute('class');
  await navigate(page, 'admin-team/assign');
  const item = page.locator(`[data-admin-task="${id}"]`);
  await expect(item.locator('.task-kind')).toHaveAttribute('title', title);
  await expect(item.locator('.task-kind .v-art')).toHaveAttribute('class', art);
  await expect(item.locator('.admin-task-detail')).toContainText(title);

  const search = page.locator('#admin-search [name=query]');
  for (const [query, icon] of [
    ['电话随访', 'call'],
    ['手表核实', 'watch'],
    ['核对 SECONDs', 'notes'],
    ['资料补采', 'camera'],
  ]) {
    await search.fill(query);
    const row = page.locator('[data-admin-task]').first();
    await expect(row.locator('.batch-pick + .task-kind .art-' + icon)).toBeVisible();
    await expect(row.locator('.admin-task-detail')).toContainText(query);
    await expect(row.getByRole('checkbox')).toHaveAccessibleName(new RegExp(query));
    await expect(row.locator('.v-tag').filter({ hasText: query })).toHaveCount(0);
  }
});

test('志愿者审核与家属提问能区分，窄屏可勾选任务并切换语言', async ({ page }) => {
  const data = await demoState(page);
  data.patients
    .find((p) => p.id === 'DOC-0002')
    .records.push({
      patientId: 'DOC-0002',
      callId: 'ART82',
      volunteerRef: 'call-xu',
      operator: '许安',
      result: 'unreachable',
      date: '2026-12-25T08:00',
      review: { status: 'pending', history: [] },
    });
  await page.evaluate((d) => sessionStorage.setItem('care.demo.records', JSON.stringify(d)), data);
  await page.reload();
  await navigate(page, 'admin-team/assign');
  const search = page.locator('#admin-search [name=query]');
  await search.fill('DOC-0001');
  await expect(page.locator('[data-admin-task="SRV-0001"] .task-kind .art-family')).toBeVisible();
  await search.fill('DOC-0002');
  await page.setViewportSize({ width: 320, height: 760 });
  await page.locator('#reading-size').selectOption('large');
  const row = page.locator('[data-admin-task="CHECK-ART82"]');
  await expect(row.locator('.task-kind .art-team')).toBeVisible();
  await row.getByRole('checkbox').check();
  await page.locator('.v-lang').click();
  await expect(row.getByRole('checkbox')).toBeChecked();
  await expect(row.locator('.task-kind')).toHaveAttribute('title', 'Review a volunteer call');
  expect(await page.evaluate(() => document.documentElement.scrollWidth <= innerWidth + 1)).toBe(true);
});
