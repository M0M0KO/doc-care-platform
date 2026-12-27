import { test, expect, login, demoState, navigate, revealAvailable } from './fixtures.js';

const patient = 'DOC-0001';
const action = (page, key, id = patient) => page.locator(`[data-ui="${key}"][data-val="${id}"]`);
const field = (page, name) => page.locator(`#vol-note [name="${name}"]`);
const choose = (page, value) =>
  page.locator(`#vol-note label:has([name="result"][value="${value}"])`).click();
const submit = async (page, id = 'vol-note') => {
  await page.locator(`button[form="${id}"]`).click();
  await expect(page.locator('#dialog')).not.toBeVisible();
};
const change = async (page, account) => {
  await page.locator('.family-profile summary').click();
  await page.locator('[data-ui=logout]').click();
  await expect(page.locator('#account-login')).toBeVisible();
  await login(page, account);
};
async function openReview(page, id) {
  await change(page, 'staff');
  await page.locator('[data-ui=review-inbox]').click();
  await action(page, 'read-volunteer', id).click();
  await expect(page.locator('#call-check')).toBeVisible();
}

test.beforeEach(async ({ page }) => {
  await page.clock.setFixedTime(new Date('2026-12-26T02:00:00Z'));
  await login(page, 'volunteer');
  await revealAvailable(page);
  await action(page, 'vol-claim').click();
});

test('手机端填写问卷和转交问题，工作人员退回一项后保留原记录，家属仅看到问题', async ({ page }) => {
  await page.setViewportSize({ width: 375, height: 812 });
  await action(page, 'vol-transfer').click();
  await expect(page.locator('#vol-note .vol-survey select:enabled')).toHaveCount(4);
  await expect(field(page, 'careSetting')).toHaveValue('');
  await field(page, 'contact').selectOption('family');
  await field(page, 'careSetting').selectOption('unknown');
  await field(page, 'change').selectOption('notAsked');
  await field(page, 'support').selectOption('report');
  await field(page, 'question').fill('请解释上次评估里的单项变化');
  await field(page, 'notes').fill('内部随访表备注');
  expect(await page.locator('#vol-note').evaluate((el) => el.scrollWidth <= el.clientWidth + 1)).toBe(
    true,
  );
  await submit(page);
  await action(page, 'vol-section', 'history').click();
  const current = page.locator('#main .vol-record').filter({ hasText: '内部随访表备注' });
  await expect(current.locator('.vol-answers')).toContainText(/家属.*不知道.*未问.*报告解读/);
  await expect(page.locator('#main')).not.toContainText(/王建国|林晓/);
  await page.setViewportSize({ width: 1366, height: 860 });
  await openReview(page, 'FOLLOW-' + patient);
  await expect(page.locator('#call-check .vol-answers')).toContainText(/家属.*不知道.*未问/);
  await page.locator('#call-check [name=decision]').selectOption('returned');
  await page.locator('#call-check [name=reason]').fill('请核对照护地点');
  await submit(page, 'call-check');
  await change(page, 'volunteer');
  await page.locator('[data-ui=vol-note][data-call]').click();
  await expect(page.locator('#vol-note')).toContainText('请核对照护地点');
  await field(page, 'careSetting').selectOption('home');
  await submit(page);
  const record = (await demoState(page)).patients[0].records.findLast((r) => r.callId);
  expect(record.survey.careSetting).toBe('unknown');
  expect(record.review.history.at(-1).survey).toEqual({ version: 1, careSetting: 'home' });
  await openReview(page, 'FOLLOW-' + patient);
  await expect(page.locator('#call-check .vol-answers')).toHaveCount(2);
  await expect(page.locator('#call-check .vol-answers').last()).toContainText('家中');
  await page.locator('#call-check [name=decision]').selectOption('approved');
  await submit(page, 'call-check');
  await change(page, 'family');
  await navigate(page, 'care-help');
  await expect(page.locator('#main')).toContainText('请解释上次评估里的单项变化');
  await expect(page.locator('#main')).not.toContainText(/请核对照护地点|内部随访表备注|接听人描述/);
});

test('切换结果后仅保留适用选项，内部重试与家属预约分开保存', async ({ page }) => {
  await action(page, 'vol-note').click();
  await choose(page, 'contacted');
  await field(page, 'careSetting').selectOption('home');
  await choose(page, 'unreachable');
  await expect(field(page, 'careSetting')).toBeHidden();
  await expect(page.locator('#vol-note .vol-survey select:enabled')).toHaveCount(1);
  await field(page, 'unreachableReason').selectOption('busy');
  await field(page, 'nextContact').fill('2026-12-28T10:30');
  await choose(page, 'retry');
  await expect(field(page, 'nextContact')).toHaveValue('');
  await expect(field(page, 'unreachableReason')).toBeDisabled();
  await field(page, 'callbackReason').selectOption('records');
  await field(page, 'contact').selectOption('carer');
  await field(page, 'nextContact').fill('2026-12-29T14:00');
  await submit(page);
  const p = (await demoState(page)).patients[0];
  expect(p.records.findLast((r) => r.callId).survey).toEqual({
    version: 1,
    contact: 'carer',
    callbackReason: 'records',
  });
  expect(p.followUp.kind).toBe('callback');
  await expect(action(page, 'vol-claim', 'DOC-0002')).toHaveCount(0);
  await action(page, 'vol-note', 'DOC-0002').click();
  await choose(page, 'unreachable');
  await field(page, 'unreachableReason').selectOption('offline');
  await field(page, 'nextContact').fill('2026-12-28T10:30');
  await submit(page);
  const second = (await demoState(page)).patients[1];
  const missed = second.records.findLast((r) => r.callId);
  expect(missed.survey).toEqual({ version: 1, unreachableReason: 'offline' });
  expect(second.followUp.kind).toBe('retry');
  await openReview(page, 'CHECK-' + missed.callId);
  await expect(page.locator('#call-check')).toContainText('关机或无法接通');
  await expect(page.locator('#call-check')).toContainText('内部重试（家属不可见）');
});
