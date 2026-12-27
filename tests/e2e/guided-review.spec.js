import { test, expect, login, navigate, demoState, revealAvailable } from './fixtures.js';

const action = (page, key, id) => page.locator(`[data-ui="${key}"][data-val="${id}"]`);

async function switchAccount(page, account) {
  await page.locator('.family-profile summary').click();
  await page.locator('[data-ui=logout]').click();
  await expect(page.locator('#account-login')).toBeVisible();
  await login(page, account);
}

async function openItem(page, text) {
  const queue = page.locator('#behavior-queue');
  await expect(queue).toBeVisible();
  if ((await queue.getAttribute('open')) === null) await queue.locator('summary').click();
  const item = queue.locator('[data-behavior-key]').filter({ hasText: text });
  await expect(item).toBeVisible();
  return item;
}

async function claimAndReview(page, text) {
  await switchAccount(page, 'staff');
  const row = await openItem(page, text);
  await row.locator('[data-ui=behavior-accept]').click();
  await (await openItem(page, text)).locator('[data-ui=behavior-process]').click();
  const review = page.locator('#behavior-review');
  await expect(review).toBeVisible();
  return review;
}

async function submit(page, id) {
  await page.locator(`button[form="${id}"]`).click();
  await expect(page.locator('#dialog')).not.toBeVisible();
}

test.beforeEach(async ({ page }) => {
  await page.clock.setFixedTime(new Date('2026-12-26T02:00:00Z'));
});

test('移动随访提纲、复评转交、量表关联与照护计划复核，评分和通话审核保持独立', async ({ page }) => {
  const observation = '家属描述午间自然睁眼一次。';
  await page.setViewportSize({ width: 375, height: 812 });
  await login(page, 'volunteer');
  await revealAvailable(page);
  await action(page, 'vol-claim', 'DOC-0001').click();
  await action(page, 'vol-note', 'DOC-0001').click();
  const form = page.locator('#vol-note');
  const choose = (key) => form.locator(`label:has([name=result][value="${key}"])`).click();
  await choose('unreachable');
  await form.locator('[name=nextContact]').fill('2026-12-30T11:45');
  await choose('retry');
  await expect(form.locator('[data-guide-summary]')).not.toContainText('11:45');
  await choose('contacted');
  await form.locator('[name=change]').selectOption('varies');
  await expect(form.locator('[data-guide-prompt]')).toContainText('变化何时出现');
  await expect(form.locator('[data-guide-summary]')).toContainText('接听人');
  await form.locator('[name=requestReview]').check();
  await expect(form.locator('[data-guide-summary]')).toContainText('行为描述');
  await form.locator('[name=behaviorObservation]').fill(observation);
  await form.locator('[name=observedAt]').fill('2026-11-07T07:00');
  expect(await form.evaluate((el) => el.scrollWidth <= el.clientWidth + 1)).toBe(true);
  await submit(page, 'vol-note');
  await action(page, 'vol-section', 'history').click();
  await expect(page.locator('#main')).toContainText('待专业复评');
  await expect(page.locator('#main')).not.toContainText(/王建国|林晓/);
  const initial = await demoState(page);
  await page.setViewportSize({ width: 1366, height: 860 });
  const review = await claimAndReview(page, observation);
  await expect(review.locator('[name=reply]')).toHaveCount(0);
  await review.locator('[name=decision]').selectOption('linked');
  const [id] = await review.locator('[name=assessmentId]').selectOption({ index: 1 });
  expect(id).toBeTruthy();
  await review.locator('[name=note]').fill('仅限工作人员查阅的核实依据');
  await submit(page, 'behavior-review');
  const state = await demoState(page);
  const record = state.patients[0].records.findLast((row) => row.requestReview);
  expect(record.behaviorReview.assessmentId).toBe(id);
  expect(record.review.status).toBe('pending');
  expect(state.assessments).toEqual(initial.assessments);
  await navigate(page, 'work-patients');
  await action(page, 'patient', 'DOC-0001').first().click();
  await page.locator('[data-ui=case-tab][data-val=care]').click();
  await expect(page).toHaveURL(/#work-patient$/);
  const reviewed = await openItem(page, observation);
  await reviewed.locator('[data-ui=behavior-detail]').click();
  await expect(page.locator('#dialog')).toContainText(/CRS-R|SECONDs/);
  await page.keyboard.press('Escape');
  await reviewed.locator('[data-ui=behavior-plan]').click();
  await page.locator('#dialog [data-ui=behavior-care]:not([data-plan])').click();
  await expect(page.locator('#care-plan-review [name=basis]')).toHaveValue('assessment:' + id);
  await page.keyboard.press('Escape');
  expect((await demoState(page)).personalCarePlans).toEqual(initial.personalCarePlans);
  await switchAccount(page, 'volunteer');
  await action(page, 'vol-section', 'history').click();
  await expect(page.locator('#main')).toContainText('复评转交已处理');
  await expect(page.locator('#main')).not.toContainText(/王建国|林晓|仅限工作人员查阅的核实依据/);
  await expect(page.locator('[data-ui=behavior-plan]')).toHaveCount(0);
});

test('家属主动提交观察，可见处理结果和公开回复，内部记录不对家属展示', async ({ page }) => {
  await page.clock.setFixedTime(new Date('2026-12-26T04:00:00Z'));
  const text = '清晨洗漱时手指动了两次。';
  await login(page, 'family');
  await navigate(page, 'care-note');
  await page.locator('#v-daily [name=detail]').fill(text);
  await page.locator('#v-daily [name=time]').fill('08:30');
  await page.locator('#v-daily [name=requestReview]').check();
  await page.locator('button[form=v-daily]').click();
  await expect(page.locator('#dialog')).toBeVisible();
  await page.keyboard.press('Escape');
  await expect
    .poll(async () => (await demoState(page)).dailyCareRecords.at(-1)?.requestReview)
    .toBe(true);
  const review = await claimAndReview(page, text);
  await expect(review).toContainText('08:30');
  await review.locator('[name=decision]').selectOption('documented');
  await review.locator('[name=note]').fill('仅供团队复核的内部记录');
  await review.locator('[name=reply]').fill('您描述的情况已记录，谢谢补充。');
  await submit(page, 'behavior-review');
  await switchAccount(page, 'family');
  await navigate(page, 'care-note/notes');
  const entry = page.locator('#family-notes .daily-history').filter({ hasText: text });
  await expect(entry.locator('[data-review-progress]')).toContainText('已核实反馈');
  await expect(entry).toContainText('您描述的情况已记录，谢谢补充。');
  await expect(page.locator('#family-notes')).not.toContainText('仅供团队复核的内部记录');
  await expect(page.locator('[data-ui=behavior-process]')).toHaveCount(0);
});
