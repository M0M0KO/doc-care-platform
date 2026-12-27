import { test, expect, login, navigate, demoState } from './fixtures.js';

const click = (page, key, id = '') =>
  page.locator(`[data-ui="${key}"]${id ? '[data-val="' + id + '"]' : ''}`).click();
const submit = (page, id) => page.locator(`button[form="${id}"]`).click();
const control = (page, form, name) => page.locator(`#${form} [name="${name}"]`);
const pick = (page, id) => page.locator(`[data-batch-id="${id}"]`).check();

test.beforeEach(async ({ page }) => {
  await page.clock.setFixedTime(new Date('2026-12-26T02:00:00Z'));
  await login(page, '900001');
});

test('跨页勾选档案、授权及派发电话，团队可独立批量调整任务负责人', async ({ page }) => {
  await navigate(page, 'admin-patients');
  await control(page, 'admin-search', 'size').selectOption('5');
  await pick(page, 'DOC-0003');
  await click(page, 'team-page', 'next');
  await pick(page, 'DOC-0006');
  await expect(page.locator('#batch-bar')).toContainText('已选 2 项');
  await click(page, 'batch-open');
  await control(page, 'admin-batch', 'owner').selectOption('team-zhou');
  await control(page, 'admin-batch', 'volunteer').selectOption('call-xu');
  await control(page, 'admin-batch', 'includeWork').check();
  await control(page, 'admin-batch', 'dispatch').check();
  await control(page, 'admin-batch', 'reason').fill('本周统一分工');
  await submit(page, 'admin-batch');
  await expect(page.locator('#batch-bar')).toContainText('已选 0 项');
  const snapshot = await demoState(page);
  for (const id of ['DOC-0003', 'DOC-0006']) {
    expect(snapshot.patients.find((p) => p.id === id).coordinator.ref).toBe('team-zhou');
    expect(snapshot.taskAssignments['FOLLOW-' + id].volunteer.ref).toBe('call-xu');
    expect(snapshot.taskAssignments['FOLLOW-' + id].staffRef).toBe('team-zhou');
  }
  await navigate(page, 'admin-team/assign');
  await click(page, 'team-filter', 'calls');
  await pick(page, 'FOLLOW-DOC-0003');
  await pick(page, 'FOLLOW-DOC-0006');
  await click(page, 'batch-open');
  await control(page, 'admin-batch', 'owner').selectOption('team-lin');
  await control(page, 'admin-batch', 'reason').fill('调整两项电话');
  await submit(page, 'admin-batch');
  await expect(page.locator('#dialog')).not.toBeVisible();
  const updated = await demoState(page);
  expect(updated.taskAssignments['FOLLOW-DOC-0003'].staffRef).toBe('team-lin');
  expect(updated.taskAssignments['FOLLOW-DOC-0006'].volunteer.ref).toBe('call-xu');
  expect(updated.patients[2].coordinator.ref).toBe('team-zhou');
});

test('替班生效后临时转派，覆盖人员不能同期请假，到期归还并保留日志', async ({ page }) => {
  await navigate(page, 'admin-team');
  await page.locator('.rail-child[data-val=members]').click();
  await click(page, 'leave-open', 'team-lin');
  await control(page, 'staff-leave', 'target').selectOption('team-zhou');
  await control(page, 'staff-leave', 'end').fill('2026-12-26T11:00');
  await control(page, 'staff-leave', 'reason').fill('培训替班');
  await submit(page, 'staff-leave');
  await expect(page.locator('[data-leave]')).toContainText('替班中');
  expect((await demoState(page)).taskAssignments['FOLLOW-DOC-0001'].staffRef).toBe('team-zhou');
  await click(page, 'leave-open', 'team-zhou');
  await control(page, 'staff-leave', 'target').selectOption('team-lin');
  await control(page, 'staff-leave', 'reason').fill('冲突排班');
  await submit(page, 'staff-leave');
  await expect(page.locator('#dialog #v-error')).toContainText('时间冲突');
  await page.locator('.dialog-header button').first().click();
  await page.clock.setFixedTime(new Date('2026-12-26T03:00:00Z'));
  await page.evaluate(() => window.dispatchEvent(new Event('focus')));
  await expect(page.locator('[data-leave]')).toHaveCount(0);
  expect((await demoState(page)).taskAssignments['FOLLOW-DOC-0001'].staffRef).toBe('team-lin');
  await navigate(page, 'admin-log');
  await click(page, 'audit-scope', 'team');
  const entries = page.locator('#coord-log article');
  const returns = entries.filter({ hasText: '替班交回' });
  await expect(returns.filter({ hasText: 'DOC-0001 · 电话随访' })).toBeVisible();
  // The individual returns and transfers can fill the first page before the leave entry.
  const leave = entries.filter({ hasText: '培训替班' });
  const more = page.locator('#coord-log [data-ui=audit-more]');
  while (!(await leave.isVisible()) && (await more.isVisible())) {
    const count = await entries.count();
    await more.click();
    await expect(entries).not.toHaveCount(count);
  }
  await expect(leave).toContainText('登记请假替班');
});

test('志愿者请假由工作人员接手，暂停访问并在到期后交回未办电话', async ({ page }) => {
  const id = 'FOLLOW-DOC-0001';
  await navigate(page, 'admin-team/assign');
  await control(page, 'admin-search', 'query').fill('DOC-0001');
  await click(page, 'team-assign-vol', id);
  await control(page, 'assign-volunteer', 'volunteer').selectOption('call-xu');
  await submit(page, 'assign-volunteer');
  await expect(page.locator('#dialog')).not.toBeVisible();
  await navigate(page, 'admin-team');
  await expect(page.locator('.team-roster')).toBeVisible();
  await expect(page.locator('#main [data-ui=admin-view][data-val=manage]')).toHaveCount(0);
  await click(page, 'leave-open', 'call-xu');
  await expect(control(page, 'staff-leave', 'target')).toHaveValue('staff-pool');
  await control(page, 'staff-leave', 'end').fill('2026-12-26T11:00');
  await control(page, 'staff-leave', 'reason').fill('内部备忘 84');
  await submit(page, 'staff-leave');
  await expect(page.locator('[data-leave]')).toContainText('许安 → 工作人员');
  const during = (await demoState(page)).taskAssignments[id];
  expect(during.staffOnly).toBe(true);
  expect(during.staffRef).toBe('team-lin');
  expect(during.volunteer).toBeUndefined();
  await page.locator('.family-profile summary').click();
  await click(page, 'logout');
  await expect(page.locator('#account-login')).toBeVisible();
  await login(page, 'volunteer');
  await expect(page.locator('#staff-away')).toContainText('请假中');
  await expect(page.locator('#main')).not.toContainText('内部备忘 84');
  await expect(page.locator('[data-ui=vol-note],[data-ui=vol-claim]')).toHaveCount(0);
  await page.clock.setFixedTime(new Date('2026-12-26T03:00:00Z'));
  await page.evaluate(() => window.dispatchEvent(new Event('focus')));
  await expect(page.locator('#staff-away')).toHaveCount(0);
  await expect(page.locator('[data-ui=vol-note][data-val=DOC-0001]')).toBeVisible();
  const after = (await demoState(page)).taskAssignments[id];
  expect(after.volunteer.ref).toBe('call-xu');
  expect(after.callCover).toBeUndefined();
});

test('移动端归档与恢复均记录原因，任务暂停再恢复，既有记录不变', async ({ page }) => {
  await page.setViewportSize({ width: 390, height: 844 });
  await navigate(page, 'admin-patients');
  const original = (await demoState(page)).patients[0];
  await click(page, 'patient-archive', 'DOC-0001');
  await control(page, 'patient-archive', 'reason').fill('转至其他机构');
  await submit(page, 'patient-archive');
  await expect(page.locator('[data-admin-patient="DOC-0001"]')).toHaveCount(0);
  await navigate(page, 'admin-team/assign');
  await control(page, 'admin-search', 'query').fill('DOC-0001');
  await expect(page.locator('[data-admin-task]')).toHaveCount(0);
  await navigate(page, 'admin-patients');
  await control(page, 'admin-search', 'status').selectOption('archived');
  await expect(page.locator('[data-admin-patient]')).toContainText('转至其他机构');
  await expect(page.locator('#batch-bar')).toHaveCount(0);
  await click(page, 'admin-view', 'file:DOC-0001');
  await expect(page.locator('#admin-patient')).toHaveValue('DOC-0001');
  await expect(page.locator('#admin-patient option:checked')).toContainText('已归档');
  await expect(page.locator('h1').first()).toContainText('DOC-0001');
  await page.locator('[data-ui=admin-menu]').click();
  await page.locator('.management-nav [data-ui="admin-view"][data-val="home"]').click();
  await expect(page.locator('#admin-patient')).toHaveCount(0);
  await navigate(page, 'admin-patients');
  await control(page, 'admin-search', 'status').selectOption('archived');
  await click(page, 'patient-archive', 'DOC-0001');
  await control(page, 'patient-archive', 'reason').fill('重新接收');
  await submit(page, 'patient-archive');
  await expect(page.locator('[data-admin-patient]')).toHaveCount(0);
  const restored = (await demoState(page)).patients[0];
  expect(restored.records).toEqual(original.records);
  expect(restored.archivedAt).toBeUndefined();
  await navigate(page, 'admin-team/assign');
  await expect(page.locator('[data-admin-task="FOLLOW-DOC-0001"]')).toBeVisible();
  await navigate(page, 'admin-log');
  await click(page, 'audit-scope', 'archive');
  await expect(page.locator('#coord-log')).toContainText('转至其他机构');
  await expect(page.locator('#coord-log')).toContainText('重新接收');
  expect(await page.evaluate(() => document.documentElement.scrollWidth <= innerWidth)).toBe(true);
});
