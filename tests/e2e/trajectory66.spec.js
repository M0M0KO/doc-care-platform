import { test, expect, login, navigate, demoState } from './fixtures.js';

const act = (page, key) => page.locator('[data-ui=trajectory-view][data-val="' + key + '"]').click();
const open = async (page) => {
  const panel = page.locator('#patient-recovery');
  await panel.locator(':scope > summary').click();
  await expect(page.locator('#trajectory')).toBeVisible();
};
const range = async (page, start, end) => {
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
  await page.locator('[data-ui=case-tab][data-val=followup]').click();
  await open(page);
  await range(page, '2026-11-05', '2026-11-08');
  const view = page.locator('#trajectory');
  await expect(view.locator('[data-track-date]')).toHaveCount(4);
  await expect(view).toContainText('CRS-R · 3 次已核对评估');
  await expect(view).toContainText('SECONDs · 2 次已核对评估');
  const eeg = row(page, '2026-11-07');
  await expect(eeg.locator('[data-track=scales]')).toContainText('CRS-R 9/23');
  await expect(eeg.locator('[data-track=scans]')).toContainText('EEG');
  await eeg.locator('[data-track=scans] summary').first().click();
  await expect(eeg.locator('[data-track=scans] p').first()).toContainText(/09:10.*09:40.*2026-11-08/);
  await expect(eeg.locator('meter')).toBeVisible();
  await expect(row(page, '2026-11-08').locator('[data-track=care]')).toContainText('清单已完成');
  await expect(row(page, '2026-11-05').locator('[data-track=scans]')).toContainText('PET');
  await expect(row(page, '2026-11-08').locator('[data-track=scans]')).not.toContainText('PET');
  await fits(page);
  await range(page, '2026-11-09', '2026-11-08');
  await expect(view.locator('[role=alert]')).toContainText('核对');
  await expect(view.locator('[data-track-date]')).toHaveCount(4);
  await navigate(page, 'work-patients');
  await page.locator('[data-ui=patient][data-val=DOC-0002]').first().click();
  await page.locator('[data-ui=case-tab][data-val=followup]').click();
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
  await expect(view).not.toContainText('VIS-DOC-0001-01');
  await view.locator('summary').filter({ hasText: 'CRS-R · 3 checked assessments' }).click();
  await expect(view.locator('.crs-trend:not(.sec-trend)')).toBeVisible();
  await fits(page);
});

test('管理员只读切换日期不改档案', async ({ page }) => {
  await login(page, '900001');
  await page.locator('.rail-main[data-ui=admin-view][data-val=patients]').click();
  await page.locator('#main [data-ui=admin-view][data-val="file:DOC-0001"]').first().click();
  await page.locator('[data-ui=case-tab][data-val=followup]').click();
  await open(page);
  const before = await demoState(page);
  await range(page, '2026-11-07', '2026-11-08');
  await expect(page.locator('#trajectory [data-track-date]')).toHaveCount(2);
  await expect(page.locator('[data-ui=phase-plan]')).toHaveCount(0);
  expect((await demoState(page)).patients).toEqual(before.patients);
});
test('志愿者没有纵向对照入口', async ({ page }) => {
  await login(page, 'volunteer');
  await page.locator('[data-ui=vol-section][data-val=people]').click();
  await expect(page.locator('#trajectory,[data-ui=trajectory-view]')).toHaveCount(0);
});
