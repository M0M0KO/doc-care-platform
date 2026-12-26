import { test, expect, login, navigate, demoState } from './fixtures.js';

const action = (page, key, id) =>
  page.locator(`[data-ui="${key}"]${id ? '[data-val="' + id + '"]' : ''}`);
const submit = (page, form) => page.locator(`button[form="${form}"]`).click();

async function enter(page, type, date, time) {
  const button = action(page, 'scale', type).first();
  if (!(await button.isVisible()))
    await page.locator('summary').filter({ hasText: '已有评估表' }).click();
  await button.click();
  const f = page.locator('#assessment-record-form');
  await f.locator('[name=date]').fill(date);
  if (time) await f.locator('[name=time]').fill(time);
  await f.locator('[name=examiner]').fill('康复科');
  await f.locator('[name=evidence]').fill('原表');
  if (type === 'CRS-R') {
    for (const s of await f.locator('[data-crsr-score]').all()) await s.selectOption('1');
  } else await f.locator('[name=score]').selectOption('4');
  return f;
}

test('家属跨日补录 CRS-R 自动纳入当前访视，同日反向补录按真实时刻排列', async ({ page }) => {
  await page.setViewportSize({ width: 390, height: 844 });
  await login(page, 'family');
  await navigate(page, 'my-info');
  const visit = await page.locator('#ux-family-visit').inputValue();
  for (const time of ['15:30', '09:15']) {
    await enter(page, 'CRS-R', '2026-11-02', time);
    await submit(page, 'assessment-record-form');
    await expect(page.locator('#dialog .crs-trend')).toBeVisible();
    await page.keyboard.press('Escape');
  }
  const data = await demoState(page);
  const row = data.assessments.at(-1);
  expect(row).toMatchObject({
    patientId: 'DOC-0001',
    visitId: visit,
    time: '09:15',
    reviewed: false,
    source: '已有专业报告转录',
  });
  const report = data.informationReports.at(-1);
  expect(report.visitId).toBe(visit);
  expect(
    report.assessmentSnapshot
      .filter((a) => a.time && a.type === 'CRS-R' && a.date === '2026-11-02')
      .map((a) => a.time),
  ).toEqual(['09:15', '15:30']);
  await action(page, 'scale-detail', row.id).click();
  await expect(page.locator('#dialog .crs-trend')).toContainText('09:15');
  await expect(page.locator('#dialog .crs-trend')).not.toContainText('15:30');
  expect(await page.locator('#dialog').evaluate((d) => d.scrollWidth <= d.clientWidth + 1)).toBe(true);
});

test('访视已切换的旧评估表单不能写入另一位患者的记录', async ({ page }) => {
  await login(page, 'family');
  await navigate(page, 'my-info');
  const before = await demoState(page);
  const foreign = before.imaging.visits.find((v) => v.patientId !== 'DOC-0001');
  const form = await enter(page, 'SECONDs', '2026-11-08', '00:00');
  await form.locator('[name=visitId]').evaluate((el, id) => {
    el.value = id;
  }, foreign.id);
  await submit(page, 'assessment-record-form');
  await expect(form).toBeVisible();
  const after = await demoState(page);
  expect(after.assessments).toEqual(before.assessments);
  expect(after.informationReports.length).toBe(before.informationReports.length);
});

test('工作人员跨同日访视核对 SECONDs，只更新原访视，窗外量表留在历史', async ({ page }) => {
  await login(page, 'staff');
  await navigate(page, 'work-records');
  const original = await page.locator('#professional-visit').inputValue();
  await enter(page, 'SECONDs', '2026-11-06', '10:20');
  await submit(page, 'assessment-record-form');
  const first = (await demoState(page)).assessments.at(-1);
  expect(first.visitId).toBe(original);
  await action(page, 'visit').click();
  await page.locator('#v-visit [name=date]').fill('2026-11-08');
  await page.locator('#v-visit [name=label]').fill('第二次访视');
  await submit(page, 'v-visit');
  const other = await page.locator('#professional-visit').inputValue();
  expect(other).not.toBe(original);
  await enter(page, 'SECONDs', '2026-11-06');
  await submit(page, 'assessment-record-form');
  const data = await demoState(page);
  const otherReport = data.informationReports.at(-1);
  expect(otherReport.visitId).toBe(other);
  expect(otherReport.assessmentSnapshot).toHaveLength(1);
  expect(otherReport.assessmentSnapshot[0].time).toBeUndefined();
  await page.locator('summary').filter({ hasText: '已有评估表' }).click();
  await action(page, 'scale-detail', first.id).click();
  await page.locator('#review-assessment-form [name=reviewer]').fill('专业核对人');
  await page.locator('#review-assessment-form [name=confirmed]').check();
  await submit(page, 'review-assessment-form');
  const checked = await demoState(page);
  const report = checked.informationReports.at(-1);
  expect(report.visitId).toBe(original);
  expect(report.assessmentSnapshot.find((r) => r.id === first.id)).toMatchObject({
    time: '10:20',
    reviewed: true,
  });
  await expect(page.locator('#professional-visit')).toHaveValue(other);
  const f = await enter(page, 'SECONDs', '2026-11-01');
  await expect(f.locator('#assessment-window')).toContainText('超出');
  await submit(page, 'assessment-record-form');
  const end = await demoState(page);
  expect(end.assessments.at(-1)).toMatchObject({ visitId: other, date: '2026-11-01' });
  expect(end.informationReports.length).toBe(checked.informationReports.length);
});
