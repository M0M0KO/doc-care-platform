import { test, expect, login, navigate, demoState, revealAvailable } from './fixtures.js';

const patient = 'DOC-0001';
const round = 'FOLLOW-' + patient;
const action = (page, key, value = patient) => page.locator(`[data-ui="${key}"][data-val="${value}"]`);
const card = (page) => page.locator(`[data-vol-patient="${patient}"]`);
async function change(page, account) {
  await page.locator('.family-profile summary').click();
  await page.locator('[data-ui="logout"]').click();
  await expect(page.locator('#account-login')).toBeVisible();
  await login(page, account);
}
test.beforeEach(async ({ page }) => {
  await page.clock.setFixedTime(new Date('2026-12-26T02:00:00Z'));
  await login(page, 'volunteer');
});

test('志愿者先认领再拨打，退回时说明原因，只有本轮负责人能处理和重新分配', async ({ page }) => {
  await page.setViewportSize({ width: 375, height: 812 });
  await revealAvailable(page);
  await expect(card(page)).not.toContainText(/王建国|林晓|2026-/);
  await expect(card(page).locator('button')).toHaveCount(1);
  await action(page, 'vol-claim').click();
  await expect(action(page, 'vol-claim')).toHaveCount(0);
  await expect(action(page, 'vol-note')).toBeEnabled();
  expect(await page.evaluate(() => document.documentElement.scrollWidth <= innerWidth)).toBe(true);
  await action(page, 'vol-call').click();
  await expect(page.locator('#dialog')).toContainText('仅模拟通话');
  await page.locator('.dialog-header button').first().click();
  await action(page, 'vol-return').click();
  const reason = page.locator('#vol-return [name=reason]');
  await reason.fill('   ');
  await page.locator('button[form=vol-return]').click();
  await expect(page.locator('#vol-return')).toBeVisible();
  await reason.fill('临时请假，请安排其他人员');
  await page.locator('button[form=vol-return]').click();
  await action(page, 'vol-section', 'people').click();
  await expect(card(page)).toContainText('已退回工作人员');
  await expect(card(page).locator('button')).toHaveCount(0);
  const assignment = (await demoState(page)).taskAssignments[round];
  expect(assignment.staffOnly).toBe(true);
  expect(assignment.volunteer).toBeUndefined();
  expect(assignment.history.map((r) => r.event)).toEqual(['volunteerClaim', 'volunteerReturn']);
  await page.setViewportSize({ width: 1366, height: 860 });
  await change(page, 'staff02');
  await navigate(page, 'work-calls');
  await expect(action(page, 'team-assign-vol', round)).toHaveCount(0);
  await change(page, 'staff');
  await navigate(page, 'work-calls');
  await expect(action(page, 'team-assign-vol', round)).toContainText('处理退回');
  await action(page, 'team-assign-vol', round).click();
  await expect(page.locator('#assign-volunteer')).toContainText('临时请假，请安排其他人员');
  await page.locator('#assign-volunteer select').selectOption('call-xu');
  await page.locator('button[form=assign-volunteer]').click();
  await expect(action(page, 'team-assign-vol', round)).toContainText('收回');
  await change(page, 'volunteer');
  await expect(action(page, 'vol-note')).toBeEnabled();
  await expect(action(page, 'vol-claim')).toHaveCount(0);
  await expect(page.locator('#main')).not.toContainText(/王建国|临时请假/);
  await change(page, '900001');
  await navigate(page, 'admin-log');
  await action(page, 'audit-scope', 'team').click();
  await expect(page.locator('#coord-log')).toContainText('志愿者认领');
  await expect(page.locator('#coord-log')).toContainText('临时请假，请安排其他人员');
});

test('跨站同时认领时，冲突的一方不能拨打或提交，刷新后不泄露其他人的信息', async ({ page }) => {
  const seed = await demoState(page);
  expect(seed.taskAssignments[round].volunteer).toBeUndefined();
  expect(seed.taskAssignments['FOLLOW-DOC-0002'].volunteer.ref).toBe('call-xu');
  let revision = 1;
  const payload = { ...seed, visits: seed.imaging.visits };
  await page.route('https://*.supabase.co/rest/v1/**', async (route) => {
    if (route.request().method() === 'POST') {
      revision = 2;
      payload.taskAssignments[round].volunteer = { ref: 'other', name: '其他志愿者姓名' };
      return route.fulfill({ status: 409 });
    }
    return route.fulfill({ json: [{ revision, payload }] });
  });
  await page.evaluate((seed) => {
    sessionStorage.setItem('care.cloud.auth', JSON.stringify({ token: 'fixture', revision: 1 }));
    sessionStorage.setItem('care.cloud.workspace', JSON.stringify(seed));
  }, seed);
  await page.reload();
  await expect(page.locator('body')).toContainText('仅限虚构资料 · 修订号 1');
  await revealAvailable(page);
  await action(page, 'vol-claim').click();
  await expect(page.locator('body')).toContainText('本页未同步');
  await expect(action(page, 'vol-call')).toBeDisabled();
  await expect(action(page, 'vol-note')).toBeDisabled();
  page.once('dialog', (d) => d.accept());
  await page.locator('#cloud-read').click();
  await expect(page.locator('body')).toContainText('仅限虚构资料 · 修订号 2');
  await action(page, 'vol-section', 'people').click();
  await expect(card(page)).toContainText('由其他成员跟进');
  await expect(card(page)).not.toContainText(/其他志愿者姓名|王建国|林晓|2026-/);
  await expect(card(page).locator('button')).toHaveCount(0);
  // The next round was just recalled remotely, before the normal background refresh.
  await page.locator('[data-vol-patient="DOC-0002"] [data-ui=vol-section][data-target]').click();
  const dial = action(page, 'vol-call', 'DOC-0002');
  await expect(dial).toBeEnabled();
  revision = 3;
  delete payload.taskAssignments['FOLLOW-DOC-0002'].volunteer;
  payload.taskAssignments['FOLLOW-DOC-0002'].staffOnly = true;
  await dial.click();
  await expect(dial).toBeDisabled();
  await expect(page.locator('#cloud-read')).toBeVisible();
  await expect(page.locator('#dialog')).not.toBeVisible();
});
