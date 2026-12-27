import { test, expect, login, navigate, demoState } from './fixtures.js';

test('管理员在智能体本页查看已核对来源、缺口和报告，不切换档案或写入记录', async ({ page }) => {
  await login(page, '900001');
  const before = await demoState(page);
  const first = before.informationReports.find((r) => r.patientId === 'DOC-0001');
  await navigate(page, 'admin-assistants');
  const work = page.locator('#assistant-work');
  const patient = work.locator('#assistant-patient');
  await expect(patient.locator('option')).toHaveCount(
    before.patients.filter((p) => !p.archivedAt).length,
  );
  await patient.selectOption(first.patientId);
  await expect(work.locator('#assistant-visit')).toHaveValue(first.visitId);
  const scale = work.locator('[data-assistant-source="CRS-R"]');
  await scale.locator('summary').click();
  await expect(scale).toContainText('已核对评估表');
  await expect(work.locator('[data-assistant-gap]').first()).toBeVisible();
  const report = work.locator('[data-assistant-report]');
  await expect(report).toHaveAttribute('data-assistant-report', first.id);
  await report.locator('summary').click();
  await expect(report).toContainText(first.sections[1].paragraphs[0].text);
  await patient.selectOption('DOC-0002');
  const pet = work.locator('[data-assistant-gap=pet]');
  await expect(pet).toContainText('待补采');
  await expect(pet).toContainText('林晓');
  await patient.selectOption('DOC-0024');
  await expect(report).toContainText('暂无已保存的综合报告');
  await expect(work.locator('[data-assistant-source="CRS-R"]')).toHaveCount(0);
  await expect(page.locator('#main [data-val=analysis],#main [data-val=reports]')).toHaveCount(0);
  await expect(page).toHaveURL(/#admin-assistants$/);
  expect(await demoState(page)).toEqual(before);
});

test('智能体在窄屏按访视和版本查看原文，空访视不会沿用上次报告', async ({ page }) => {
  await page.setViewportSize({ width: 320, height: 800 });
  await login(page, '900001');
  const data = await demoState(page);
  const patientId = 'DOC-0005';
  const first = data.informationReports.find((r) => r.patientId === patientId);
  const extra = { id: 'ASSIST-EMPTY', patientId, date: '2026-12-24', label: '复查' };
  data.imaging.visits.push(extra);
  const second = structuredClone(first);
  second.id = 'ASSIST-SECOND';
  second.version++;
  second.sections[0].paragraphs[0].text = '第二版 · <b>已保存</b>';
  data.informationReports.push(second);
  await page.evaluate((d) => sessionStorage.setItem('care.demo.records', JSON.stringify(d)), data);
  await page.reload();
  await navigate(page, 'admin-assistants');
  const work = page.locator('#assistant-work');
  await work.locator('#assistant-patient').selectOption(patientId);
  const visit = work.locator('#assistant-visit');
  await visit.selectOption(first.visitId);
  const report = work.locator('[data-assistant-report]');
  await expect(report).toContainText(second.sections[0].paragraphs[0].text);
  await work.locator('#assistant-edition').selectOption(first.id);
  await expect(report).toContainText(first.sections[0].paragraphs[0].text);
  await expect(report).not.toContainText(second.sections[0].paragraphs[0].text);
  expect(await work.evaluate((el) => el.scrollWidth - el.clientWidth)).toBeLessThanOrEqual(1);
  await visit.selectOption(extra.id);
  await expect(report).toContainText('暂无已保存的综合报告');
  await expect(work.locator('#assistant-edition')).toHaveCount(0);
  await expect(page).toHaveURL(/#admin-assistants$/);
});
