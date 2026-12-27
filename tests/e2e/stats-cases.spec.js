import { test, expect, login, navigate, demoState, revealAvailable } from './fixtures.js';
const action = (page, key, val) => page.locator(`[data-ui="${key}"][data-val="${val}"]`);
const period = (page, key) => action(page, 'stats-period', key);
const noOverflow = (page) =>
  expect
    .poll(() => page.evaluate(() => document.documentElement.scrollWidth - innerWidth))
    .toBeLessThanOrEqual(1);
const change = async (page, who) => {
  await page.locator('.family-profile summary').click();
  await page.locator('[data-ui=logout]').click();
  await expect(page.locator('#account-login')).toBeVisible();
  await login(page, who);
};

test('统计直接使用现有 24 位患者，成员分工、日期和操作记录对应，无单独案例入口', async ({ page }) => {
  await page.clock.setFixedTime(new Date('2027-01-05T02:00:00Z'));
  await login(page, '900001');
  await navigate(page, 'admin-stats');
  const report = page.locator('#work-stats');
  const reached = page.locator('#quality-metrics .metric').first();
  const download = page.locator('[data-ui=stats-export]');
  await expect(download).toBeVisible();
  await expect(page.locator('[data-ui=stats-source],#stats-cases')).toHaveCount(0);
  const before = await demoState(page);
  expect(before.patients).toHaveLength(24);
  await expect(report).toContainText('2027-01-05');
  await expect(reached).toContainText('5 / 6');
  const events = report.locator('.stats-activity li');
  await expect(events).toHaveCount(10);
  for (const [patient, result, name] of [
    ['DOC-0005', '未接通', '林晓'],
    ['DOC-0006', '已约回拨', '周岚'],
    ['DOC-0002', '退回补充', '周岚'],
    ['DOC-0001', '已接通', '许安'],
    ['DOC-0003', '首次回复', '林晓'],
  ])
    await expect(events.filter({ hasText: patient }).filter({ hasText: result })).toContainText(name);
  await period(page, '1').click();
  await expect(reached).toContainText('1 / 1');
  await navigate(page, 'admin-stats/workload');
  await expect(period(page, '1')).toHaveAttribute('aria-pressed', 'true');
  await expect(download).toBeVisible();
  await expect(report.locator('.stats-members')).toContainText('许安');
  await expect(events).toHaveCount(3);
  await expect(events.filter({ hasText: 'DOC-0002' })).toContainText('周岚 → 许安');
  await expect(events.filter({ hasText: '接手超时' })).toContainText('林晓 → 周岚');
  await expect(report.locator('[data-ui=team-filter]')).toHaveCount(4);
  await report.locator('[data-ui=admin-view][data-val=log]').click();
  await expect(page).toHaveURL(/#admin-log$/);
  for (const [category, id, actor] of [
    ['calls', 'DOC-0001', '许安'],
    ['requests', 'DOC-0003', '林晓'],
    ['checks', 'DOC-0002', '周岚'],
    ['care', 'DOC-0013', '林晓'],
  ]) {
    await action(page, 'audit-scope', category).click();
    await expect(
      page.locator('#coord-log article').filter({ hasText: id }).filter({ hasText: actor }).first(),
    ).toBeVisible();
  }
  expect(await demoState(page)).toEqual(before);
});

test('同一患者的志愿者新电话经工作人员审核，统计、审核记录与办结同步更新', async ({ page }) => {
  await page.clock.setFixedTime(new Date('2026-12-26T02:00:00Z'));
  await login(page, 'volunteer');
  const before = await demoState(page);
  await action(page, 'vol-section', 'history').click();
  await expect(page.locator('#main')).toContainText('DOC-0002');
  await navigate(page, 'volunteer-calls');
  await page.reload();
  await revealAvailable(page);
  await action(page, 'vol-claim', 'DOC-0001').click();
  await action(page, 'vol-note', 'DOC-0001').click();
  await page.locator('#vol-note label:has([value=contacted])').click();
  await page.locator('#vol-note [name=notes]').fill('本轮内部通话原文');
  await page.locator('[form=vol-note]').click();
  await expect(page.locator('#dialog')).not.toBeVisible();
  await change(page, 'staff');
  await page.locator('[data-ui=review-inbox]').click();
  await action(page, 'read-volunteer', 'FOLLOW-DOC-0001').click();
  await page.locator('#call-check [name=decision]').selectOption('approved');
  await page.locator('[form=call-check]').click();
  await expect(page.locator('#dialog')).not.toBeVisible();
  await navigate(page, 'work-history/stats');
  await expect(page.locator('#quality-metrics .metric').first()).toContainText('6 / 7');
  await change(page, '900001');
  await navigate(page, 'admin-stats');
  const items = page.locator('#quality-metrics .metric');
  await expect(items.first()).toContainText('6 / 7');
  await expect(items.last()).toContainText('2 / 3');
  const saved = await demoState(page);
  expect(saved.patients).toHaveLength(24);
  expect(saved.handledTasks).toHaveLength(before.handledTasks.length + 1);
  expect(saved.patients[0].records.at(-1).review.status).toBe('approved');
  await navigate(page, 'admin-log');
  await action(page, 'audit-scope', 'calls').click();
  await expect(
    page
      .locator('#coord-log [data-audit-category=calls]')
      .filter({ hasText: 'DOC-0001' })
      .filter({ hasText: '许安' }),
  ).toHaveCount(2);
  await expect(page.locator('#coord-log')).not.toContainText('本轮内部通话原文');
  await action(page, 'audit-scope', 'checks').click();
  await expect(
    page.locator('#coord-log article').filter({ hasText: 'DOC-0001' }).filter({ hasText: '审核通过' }),
  ).toHaveCount(2);
});

test('手机待跟进清单关联现有患者，三页均可在窄屏查看', async ({ page }) => {
  await page.setViewportSize({ width: 320, height: 812 });
  await login(page, '900001');
  await navigate(page, 'admin-stats/current');
  const before = await demoState(page);
  await expect(page.locator('#quality67')).toContainText('在管 24');
  await action(page, 'stats-gap', 'feedback').click();
  await expect(page.locator('#quality67 [data-quality-metric=feedback] li').first()).toContainText(
    'DOC-0008',
  );
  await action(page, 'stats-gap', 'supplement').click();
  const collection = page.locator('#quality67 details[data-quality-metric=supplement]');
  await expect(collection.locator('summary')).toBeFocused();
  await expect(collection.locator('li').filter({ hasText: 'DOC-0004' })).toContainText('质控未通过');
  await action(page, 'stats-gap', 'bandChecks').click();
  const band = page.locator('#quality67 [data-quality-metric=bandChecks] li').first();
  await expect(band).toContainText('DOC-0011');
  await expect(band.locator('[data-ui=admin-view]')).toBeVisible();
  await noOverflow(page);
  await page.locator('[data-val="stats:quality"]').click();
  await expect(page.locator('#quality-metrics')).toBeVisible();
  await noOverflow(page);
  await page.locator('[data-val="stats:workload"]').click();
  await expect(page.locator('#work-stats .coord-table')).toBeVisible();
  await noOverflow(page);
  expect(await demoState(page)).toEqual(before);
  await page.locator('.stats-activity [data-val="file:DOC-0002"]').click();
  await expect(page.locator('h1').first()).toContainText('DOC-0002');
});

test('工作人员可以查看工作统计，但不显示管理员的操作明细', async ({ page }) => {
  await login(page, 'staff');
  await navigate(page, 'work-history/stats');
  await expect(page.locator('#work-stats')).toBeVisible();
  await expect(page.locator('#work-stats .stats-activity')).toHaveCount(0);
  await expect(page.locator('[data-ui=stats-source], #stats-cases')).toHaveCount(0);
});

test('非演示管理员只能查看自己的工作记录', async ({ page }) => {
  await page.goto('./');
  await page.locator('#account-login [name=account]').fill('485192');
  await page.locator('#account-login [name=code]').fill('729406');
  await page.locator('[form=account-login]').click();
  await expect(page.locator('[data-ui=role-demo]')).toHaveAccessibleName('只读查看');
  expect((await demoState(page))?.sampleTeamActivityAdded).toBeFalsy();
  for (const route of ['admin-stats', 'admin-stats/current', 'admin-stats/workload']) {
    await navigate(page, route);
    await expect(page.locator(route.endsWith('/current') ? '#quality67' : '#work-stats')).toBeVisible();
    await expect(page.locator('[data-ui=stats-source], #stats-cases')).toHaveCount(0);
  }
});
