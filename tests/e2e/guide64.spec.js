import { test, expect, login, navigate, demoState } from './fixtures.js';

const action = (page, key, id = '') =>
  page.locator('[data-ui="' + key + '"]' + (id ? '[data-val="' + id + '"]' : ''));
const submit = async (page, id) => {
  await page.locator('[form="' + id + '"]').click();
  await expect(page.locator('#dialog')).not.toBeVisible();
};
const change = async (page, key) => {
  await page.locator('.family-profile summary').click();
  await action(page, 'logout').click();
  await expect(page.locator('#account-login')).toBeVisible();
  await login(page, key);
};
const first = 'DOC-0001';
async function review(page, decision) {
  await change(page, 'staff');
  await action(page, 'review-inbox').click();
  await action(page, 'read-volunteer', 'FOLLOW-' + first).click();
  const form = page.locator('#call-check');
  if (decision === 'returned') {
    await expect(form.locator('.vol-guide-answers')).toContainText('当时仍佩戴');
    await form.locator('[name=reason]').fill('请再核对手环时段');
  } else await expect(form.locator('.vol-guide-answers').first()).toContainText('当时在充电');
  await form.locator('[name=decision]').selectOption(decision);
  await submit(page, 'call-check');
}
test.beforeEach(async ({ page }) => {
  await page.clock.setFixedTime(new Date('2026-12-26T02:00:00Z'));
});
test('工作人员按需共享时段，志愿者认领、补充，审核后回填原时段并由负责人确认', async ({ page }) => {
  await login(page, 'staff');
  await navigate(page, 'work-watch');
  await page.locator('[data-ui=filter][data-val=monitor]').click();
  const panel = page.locator('#wearable-panel');
  await panel
    .locator('.wb-gaps .wb-row')
    .filter({ has: action(page, 'wearable-sync') })
    .locator('[data-ui=band-request]')
    .click();
  await page.locator('#band-request [name=reason]').fill('团队内部 192');
  await page.locator('#band-request [name=share]').check();
  await submit(page, 'band-request');
  await change(page, 'volunteer');
  await page.setViewportSize({ width: 375, height: 812 });
  const card = page.locator('[data-vol-patient="' + first + '"]');
  const focus = card.locator('.vol-call-focus');
  await expect(focus).toHaveCount(0);
  await action(page, 'vol-claim', first).click();
  await expect(focus).toContainText('18:00');
  await focus.locator('summary').click();
  await expect(focus.locator('li').first()).toBeVisible();
  await action(page, 'vol-note', first).click();
  const form = page.locator('#vol-note');
  const band = form.locator('[data-prompt=band]');
  await expect(band).toBeDisabled();
  await expect(form).not.toContainText(/团队内部|S-001|王建国|EEG|CRS-R/);
  const choose = (key) => form.locator('label:has([name=result][value="' + key + '"])').click();
  await choose('contacted');
  await expect(form.locator('[data-guide-summary]')).toContainText('本轮重点问题');
  await band.selectOption('charging');
  await choose('unreachable');
  await expect(band).toBeHidden();
  await choose('contacted');
  await expect(band).toHaveValue('');
  await band.selectOption('worn');
  await form.locator('[name=contact]').selectOption('family');
  expect(await form.evaluate((el) => el.scrollWidth <= el.clientWidth + 1)).toBeTruthy();
  await submit(page, 'vol-note');
  const check = async () => (await demoState(page)).patients[0].wearable.checks[0];
  expect((await check()).replies).toHaveLength(0);
  await page.setViewportSize({ width: 1366, height: 820 });
  await review(page, 'returned');
  await change(page, 'volunteer');
  await card.locator('[data-ui=vol-note][data-call]').click();
  await band.selectOption('charging');
  await submit(page, 'vol-note');
  expect((await check()).replies).toHaveLength(0);
  await review(page, 'approved');
  expect((await check()).replies[0].choice).toBe('charging');
  expect((await check()).status).toBe('open');
  await navigate(page, 'work-watch');
  await page.locator('[data-ui=filter][data-val=monitor]').click();
  await panel.locator('[data-ui=band-check]').click();
  await expect(page.locator('#dialog')).toContainText('当时在充电');
  await expect(page.locator('#band-check [name=callId]')).toHaveValue((await check()).replies[0].callId);
  await page.locator('#band-check [name=result]').fill('已核对');
  await submit(page, 'band-check');
  expect((await check()).status).toBe('done');
});
test('按已分配患者上一通、家属回复和阶段生成英文提问，不复制原文或其他患者资料', async ({ page }) => {
  await login(page, 'volunteer');
  await action(page, 'vol-claim', first).click();
  const state = await demoState(page);
  const p = state.patients[0];
  p.records.push({
    callId: 'prior',
    date: '2026-12-10T10:00',
    result: 'contacted',
    patientId: p.id,
    volunteerRef: 'colleague',
    operator: '流转人员',
    review: { status: 'approved', history: [] },
    notes: '仅限团队记录',
    survey: { version: 1, support: 'care' },
  });
  p.phasePlan = {
    id: 'phaseTrial',
    base: '2026-11-25',
    anchor: 'custom',
    periods: ['month1'],
    window: 4,
    owner: 'team-lin',
    revision: 1,
  };
  state.serviceRequests.push({
    id: 'example',
    patientId: p.id,
    status: '已完成',
    history: [{ date: '2026-12-20T12:00', notes: '仅限家属回复' }],
  });
  await page.evaluate((d) => sessionStorage.setItem('care.demo.records', JSON.stringify(d)), state);
  await page.reload();
  await action(page, 'language').first().click();
  await action(page, 'vol-note', first).click();
  const form = page.locator('#vol-note');
  await expect(form.locator('.vol-prompts')).toContainText('Month 1 follow-up');
  await expect(form.locator('.vol-prompts')).toContainText('previous call');
  await expect(form.locator('.vol-prompts')).toContainText('staff reply');
  await expect(form).not.toContainText(/仅限|流转人员|colleague|王建国|S-001|CRS-R/);
  await form.locator('label:has([name=result][value=contacted])').click();
  await form.locator('[data-prompt=reply]').selectOption('received');
  await form.locator('[data-prompt=phase]').selectOption('same');
  await form.locator('[data-prompt=previous]').selectOption('help');
  await submit(page, 'vol-note');
  const saved = await demoState(page);
  const call = saved.patients[0].records.at(-1);
  expect(call.guide.answers).toEqual(expect.arrayContaining(['received', 'same', 'help']));
  expect(call.review.status).toBe('pending');
  expect(saved.serviceRequests.at(-1).history[0].guideFeedback).toBeUndefined();
});
