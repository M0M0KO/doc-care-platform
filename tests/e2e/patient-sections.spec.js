import { test, expect, login, navigate, demoState } from './fixtures.js';

const tab = (page, key) => page.locator(`.file-tabs [data-val="${key}"]`).click();
const open = (page, id) => page.locator(`[data-admin-patient="${id}"] .admin-file-name`).click();
const total = (page) => page.locator('.patient-list-head b');
const search = (page) => page.locator('#admin-search [name=query]');
const picker = (page) => page.locator('#admin-patient option:enabled');

test.beforeEach(async ({ page }) => {
  await page.clock.setFixedTime(new Date('2026-12-26T02:00:00Z'));
  await login(page, '900001');
  await navigate(page, 'admin-patients');
});

test('分区按实际内容筛选，资料和照护名单独立，隐藏的患者不会被批量分配', async ({ page }) => {
  const original = await demoState(page);
  await page.locator('[data-batch-id=DOC-0009]').check();
  await page.locator('[data-batch-id=DOC-0008]').check();
  const counts = {
    overview: 24,
    timeline: 24,
    followup: 24,
    care: 9,
    data: 9,
    report: 9,
    watch: 12,
  };
  const tabs = page.locator('.file-tabs [data-val]');
  await expect(tabs).toHaveCount(7);
  for (const [key, count] of Object.entries(counts)) {
    await expect(page.locator(`.file-tabs [data-val="${key}"]`)).toHaveAttribute(
      'data-count',
      String(count),
    );
  }
  for (const [key, count] of Object.entries(counts)) {
    await tab(page, key);
    await expect(total(page)).toHaveText(`共 ${count} 位患者`);
    const row = page.locator('article[data-admin-patient=DOC-0001]');
    await expect(row.locator('.admin-file-name')).toContainText('王建国');
    await expect(row).toContainText('档案负责人');
    await expect(row.locator('.patient-summary')).toHaveText(/\S/);
    await expect(row.locator('[data-ui=group-edit]')).toBeVisible();
    await expect(row.locator('[data-ui=patient-archive]')).toBeVisible();
    await expect(row.locator('[data-batch-id=DOC-0001]')).toBeVisible();
    await expect(page.locator('#batch-bar')).toBeVisible();
    if (key === 'care') {
      await expect(page.locator('[data-admin-patient=DOC-0009]')).toBeVisible();
      await expect(page.locator('#batch-bar')).toContainText('已选 2 项');
    }
    if (key === 'data') {
      await expect(page.locator('[data-admin-patient=DOC-0009]')).toHaveCount(0);
      await expect(page.locator('[data-admin-patient=DOC-0010]')).toBeVisible();
      await expect(page.locator('#batch-bar')).toContainText('已选 1 项');
      await page.locator('[data-batch-id=DOC-0010]').check();
    }
    if (key === 'report') {
      await expect(page.locator('[data-batch-id=DOC-0008]')).toBeChecked();
      await expect(page.locator('#batch-bar')).toContainText('已选 1 项');
    }
  }
  await page.reload();
  await expect(total(page)).toHaveText('共 12 位患者');
  await search(page).fill('DOC-0013');
  await expect(total(page)).toHaveText('共 0 位患者');
  await tab(page, 'overview');
  await expect(total(page)).toHaveText('共 1 位患者');
  expect(await demoState(page)).toEqual(original);
});

test('报告按分组、负责人和归档状态统计患者，归档后只能恢复', async ({ page }) => {
  await tab(page, 'report');
  const row = page.locator('[data-report-patient=DOC-0001]');
  const report = page.locator('.file-tabs [data-val=report]');
  await row.locator('[data-ui=group-edit]').click();
  await page.locator('#patient-group [name=group]').fill('东区');
  await page.locator('#patient-group [name=coordinator]').selectOption('team-zhou');
  await page.locator('button[form=patient-group]').click();
  await page.locator('#admin-search [name=group]').selectOption('东区');
  await expect(report).toHaveAttribute('data-count', '1');
  await expect(row).toContainText('周岚');
  const owner = page.locator('#admin-search [name=member]');
  await owner.selectOption('none');
  await expect(page.locator('.file-tabs [data-count="0"]')).toHaveCount(7);
  await owner.selectOption('team-zhou');
  await expect(report).toHaveAttribute('data-count', '1');
  await row.locator('[data-ui=patient-archive]').click();
  await page.locator('#patient-archive [name=reason]').fill('转至其他机构');
  await page.locator('button[form=patient-archive]').click();
  await expect(report).toHaveAttribute('data-count', '0');
  await page.locator('#admin-search [name=status]').selectOption('archived');
  await expect(report).toHaveAttribute('data-count', '1');
  await expect(row.locator('.report-contents')).toContainText('fMRI');
  await expect(row.locator('[data-ui=patient-archive]')).toContainText('恢复档案');
  await expect(page.locator('#batch-bar,[data-batch-id],[data-ui=group-edit]')).toHaveCount(0);
});

test('从手环跨页查看下一位，切换分区时保留当前患者并更新下拉名单', async ({ page }) => {
  await page.setViewportSize({ width: 390, height: 900 });
  await tab(page, 'watch');
  await open(page, 'DOC-0010');
  await expect(picker(page)).toHaveCount(12);
  await expect(page.locator('#wearable-panel')).toHaveAttribute('data-patient', 'DOC-0010');
  const next = page.locator('[data-ui=review-next]');
  await next.click();
  await page.reload();
  await expect(page.locator('.file-navigation')).toContainText('11 / 12');
  await next.click();
  await expect(page.locator('#wearable-panel')).toHaveAttribute('data-patient', 'DOC-0012');
  await expect(next).toBeDisabled();
  await tab(page, 'care');
  await expect(page.locator('.file-heading h1')).toContainText('DOC-0012');
  await expect(picker(page)).toHaveCount(9);
  await page.locator('#admin-patient').selectOption('DOC-0008');
  await tab(page, 'data');
  await next.click();
  await expect(page.locator('#admin-patient')).toHaveValue('DOC-0010');
  await expect(next).toBeDisabled();
  await page.goBack();
  await expect(total(page)).toHaveText('共 9 位患者');
  await expect(page.locator('[data-admin-patient=DOC-0010]')).toBeVisible();
});

test('资料打开最近有内容的访视，不会被新建空访视挡住', async ({ page }) => {
  const data = await demoState(page);
  const patientId = 'DOC-0005';
  data.imaging.visits.push({ id: 'EMPTY-VISIT', patientId, date: '2026-12-24', label: '复查' });
  await page.evaluate((data) => sessionStorage.setItem('care.demo.records', JSON.stringify(data)), data);
  await page.reload();
  await tab(page, 'data');
  await open(page, patientId);
  await expect(page.locator('#professional-visit')).toHaveValue('VIS-DOC-0005-01');
  await expect(page.locator('#professional-visit option[value=EMPTY-VISIT]')).toHaveCount(1);
});
