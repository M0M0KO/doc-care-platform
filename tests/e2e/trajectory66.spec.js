import { test, expect, login, navigate, demoState } from './fixtures.js';

const act = (page, key) => page.locator('[data-ui=trajectory-view][data-val="' + key + '"]').click();
const open = async (page) => {
  const panel = page.locator('#patient-recovery');
  await panel.locator(':scope > summary').click();
  await expect(page.locator('#trajectory')).toBeVisible();
};
const range = async (page, start, end) => {
  if (await page.locator('#trajectory-start').isHidden()) await act(page, 'custom');
  await page.locator('#trajectory-start').fill(start);
  await page.locator('#trajectory-end').fill(end);
  await act(page, 'apply');
};
const row = (page, date) => page.locator('[data-track-date="' + date + '"]');
const fits = async (page) =>
  expect(await page.evaluate(() => document.documentElement.scrollWidth <= innerWidth)).toBe(true);
test.beforeEach(async ({ page }) => page.clock.setFixedTime(new Date('2026-12-26T03:00:00Z')));

test('工作人员按真实日期对照量表分项、采集、照护和手环，范围联动图表且不跨患者', async ({ page }) => {
  await login(page, 'staff');
  await navigate(page, 'work-patients');
  await page.locator('[data-ui=patient][data-val=DOC-0001]').first().click();
  await page.locator('[data-ui=case-tab][data-val=followup]:visible').click();
  await open(page);
  await expect(page.locator('#trajectory-range')).toBeHidden();
  await range(page, '2026-11-05', '2026-11-08');
  await expect(page.locator('.track-actions .selected-range')).toContainText('2026-11-05 – 2026-11-08');
  const view = page.locator('#trajectory');
  await expect(view.locator('[data-track-date]')).toHaveCount(4);
  await expect(view).toContainText('CRS-R · 3 次已核对评估');
  await expect(view).toContainText('SECONDs · 2 次已核对评估');
  const eeg = row(page, '2026-11-07');
  await expect(eeg.locator('[data-track=scales]')).toContainText('CRS-R 9/23');
  await expect(eeg.locator('[data-track=scans]')).toContainText('EEG');
  await expect(eeg.locator('summary')).toHaveCount(1);
  await expect(eeg.locator('summary')).toContainText('心率覆盖率');
  await expect(eeg.locator('.track-body')).toBeHidden();
  await eeg.locator(':scope > summary').click();
  await expect(eeg.locator('[data-track=scales]')).toBeVisible();
  await expect(eeg.locator('[data-track=scans]')).toBeVisible();
  await expect(eeg.locator('[data-track=scans] p').first()).toContainText(/09:10.*09:40.*2026-11-08/);
  await expect(eeg.locator('meter')).toHaveCount(4);
  for (const label of ['心率', 'PPG', '活动', '贴肤温度']) {
    const bar = eeg.getByRole('meter', { name: label, exact: true });
    await expect(bar).toBeVisible();
    const ratio = await bar.evaluate((el) => el.value + ' / ' + el.max);
    await expect(bar.locator('..')).toContainText(ratio);
  }
  await eeg.locator(':scope > summary').press('Enter');
  await expect(eeg.locator('.track-body')).toBeHidden();
  await expect(row(page, '2026-11-08').locator('[data-track=care]')).toContainText('清单已完成');
  await expect(row(page, '2026-11-05').locator('[data-track=scans]')).toContainText('PET');
  await expect(row(page, '2026-11-08').locator('[data-track=scans]')).not.toContainText('PET');
  await fits(page);
  await range(page, '2026-11-09', '2026-11-08');
  await expect(view.locator('[role=alert]')).toContainText('核对');
  await expect(view.locator('[data-track-date]')).toHaveCount(4);
  await navigate(page, 'work-patients');
  await page.locator('[data-ui=patient][data-val=DOC-0002]').first().click();
  await page.locator('[data-ui=case-tab][data-val=followup]:visible').click();
  await open(page);
  await expect(page.locator('#trajectory-start')).toHaveValue('');
  await expect(view).not.toContainText('VIS-DOC-0001-01');
});

test('手机家属英文对照只显示已核对资料，日期翻页、缺失与分项变化可读', async ({ page }) => {
  await page.setViewportSize({ width: 375, height: 812 });
  await login(page, 'family');
  await navigate(page, 'care-home/journey');
  await page.locator('[data-ui=language]:visible').first().click();
  await open(page);
  const view = page.locator('#trajectory');
  await expect(view).toContainText('Compare recovery by date');
  await act(page, '7');
  await expect(view.locator('[data-track-date]')).toHaveCount(6);
  await expect(page.locator('#trajectory-start')).toHaveValue('2026-12-20');
  await act(page, 'next');
  await expect(row(page, '2026-12-20')).toBeVisible();
  await range(page, '2026-11-05', '2026-11-08');
  await expect(row(page, '2026-11-06').locator('[data-track=scans]')).not.toContainText(
    'Resting-state fMRI',
  );
  await expect(row(page, '2026-11-06').locator('[data-track=scans]')).toContainText('Task fMRI');
  await row(page, '2026-11-06').locator(':scope > summary').click();
  await expect(row(page, '2026-11-06').getByRole('meter', { name: 'Skin temperature' })).toBeVisible();
  await fits(page);
  await expect(view).not.toContainText('VIS-DOC-0001-01');
  await view.locator('summary').filter({ hasText: 'CRS-R · 3 checked assessments' }).click();
  await expect(view.locator('.crs-trend:not(.sec-trend)')).toBeVisible();
  await fits(page);
});

test('管理员只读切换日期不改档案', async ({ page }) => {
  await login(page, '900001');
  await page.locator('.rail-main[data-ui=admin-view][data-val=patients]').click();
  await page.locator('#main [data-ui=admin-view][data-val="file:DOC-0001"]').first().click();
  await page.locator('[data-ui=case-tab][data-val=followup]:visible').click();
  await open(page);
  const before = await demoState(page);
  await expect(page.locator('#patient-recovery.v-more > summary')).toContainText('7 次评估');
  await expect(page.locator('.track-preview .crs-plot:visible')).toHaveCount(2);
  await expect(page.locator('.track-preview [data-crs=total] .crs-point')).toHaveCount(5);
  await range(page, '2026-11-07', '2026-11-08');
  await expect(page.locator('#trajectory [data-track-date]')).toHaveCount(2);
  await expect(page.locator('.track-preview [data-crs=total] .crs-point')).toHaveCount(2);
  await row(page, '2026-11-08').locator(':scope > summary').click();
  await expect(row(page, '2026-11-08').locator('[data-track=care]')).toBeVisible();
  await page.setViewportSize({ width: 320, height: 740 });
  await page.locator('#reading-size').selectOption('large');
  await fits(page);
  await expect(page.locator('[data-ui=phase-plan]')).toHaveCount(0);
  expect((await demoState(page)).patients).toEqual(before.patients);
});

test('历史阶段与趋势使用同一日期区间，逐日翻页保留已展开的评估', async ({ page }) => {
  await login(page, 'family');
  const data = await demoState(page);
  const p = data.patients.find((x) => x.id === 'DOC-0001');
  p.milestones = [
    { patientId: p.id, phase: 'intake', date: '2026-11-05', note: '内部观察', brief: '登记反馈' },
    { patientId: p.id, phase: 'month1', date: '2026-12-22', brief: '一月反馈' },
    { patientId: p.id, phase: 'other', date: '2026-12-23', note: '内部阶段' },
  ];
  await page.evaluate((d) => sessionStorage.setItem('care.demo.records', JSON.stringify(d)), data);
  await page.reload();
  await navigate(page, 'care-home/journey');
  await open(page);
  const panel = page.locator('#patient-recovery');
  const counts = panel.locator('.recovery-mark');
  await expect(counts).toContainText('2 条阶段记录');
  await expect(panel).not.toContainText('内部');
  await act(page, '7');
  await expect(counts).toContainText('1 条阶段记录');
  await expect(panel.locator('.recovery-list')).toContainText('一月反馈');
  await expect(panel).not.toContainText('登记反馈');
  await expect(panel.locator('.track-preview')).toHaveCount(0);
  await range(page, '2026-11-01', '2026-11-10');
  await expect(panel.locator('.recovery-list')).toContainText('登记反馈');
  await expect(panel).not.toContainText('一月反馈');
  const scale = panel.locator('.track-scale').first();
  await scale.locator(':scope > details > summary').click();
  await expect(scale.locator('.track-preview')).toBeHidden();
  await act(page, 'next');
  await expect(scale.locator('.crs-trend')).toBeVisible();
  await expect(row(page, '2026-11-01')).toBeVisible();
});
test('志愿者没有纵向对照入口', async ({ page }) => {
  await login(page, 'volunteer');
  await page.locator('[data-ui=vol-section][data-val=people]').click();
  await expect(page.locator('#trajectory,[data-ui=trajectory-view]')).toHaveCount(0);
});
