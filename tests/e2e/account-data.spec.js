import { test, expect, login, navigate, demoState } from './fixtures.js';

const summary = (page, id) => page.locator('.account-data').filter({ hasText: id });

test('家属账号仅显示已有资料、量表次数和关联设备，补采和计划不计入', async ({ page }) => {
  await login(page, '900001');
  await navigate(page, 'account-settings');
  const first = summary(page, 'DOC-0001');
  await expect(first.locator('.scale-art')).toHaveCount(2);
  await expect(first.locator('.art-pet')).toBeVisible();
  await expect(first.locator('.art-watch')).toBeVisible();
  await expect(first).toContainText('CRS-R ×5');
  await expect(summary(page, 'DOC-0002').locator('.art-pet')).toHaveCount(0);
  await expect(summary(page, 'DOC-0003')).toContainText('MRI');
  await expect(summary(page, 'DOC-0003')).not.toContainText('fMRI');
  await expect(summary(page, 'DOC-0006')).not.toContainText('SECONDs');
  await expect(summary(page, 'DOC-0007')).toContainText('CRS-R ×2');
  await expect(summary(page, 'DOC-0008')).not.toContainText('CRS-R');

  const data = await demoState(page);
  const patientId = 'DOC-0002';
  data.imaging.visits.push({ id: 'extra', patientId, date: '2026-12-11' });
  data.imaging.assets.push({
    id: 'extra-pet',
    patientId,
    visitId: 'extra',
    date: '2026-12-11',
    kind: 'pet',
    level: '已有专业报告',
    summary: '资料测试',
  });
  data.assessments = data.assessments.filter((a) => a.patientId !== patientId || a.type !== 'CRS-R');
  data.devices = data.devices.filter((d) => d.patientId !== patientId);
  data.patients.find((p) => p.id === patientId).device = '';
  await page.evaluate((d) => sessionStorage.setItem('care.demo.records', JSON.stringify(d)), data);
  await page.reload();
  await expect(summary(page, patientId).locator('.art-pet')).toBeVisible();
  await expect(summary(page, patientId)).not.toContainText('CRS-R');
  await expect(summary(page, patientId).locator('.art-watch')).toHaveCount(0);
  await expect(first.locator('.art-watch')).toBeVisible();
  await expect(first).toContainText('CRS-R ×5');
});

test('新建账号无记录时保留患者编号，窄屏大字下资料图标正常换行', async ({ page }) => {
  await login(page, '900001');
  await navigate(page, 'account-settings');
  await page.locator('[data-ui=add-account]').click();
  await page.locator('#new-account [name=patient]').selectOption('DOC-0024');
  await page.locator('#new-account [name=alias]').fill('联系人');
  await page.locator('[form=new-account]').click();
  await page.locator('#dialog [data-action=close-dialog]').last().click();
  const empty = summary(page, 'DOC-0024');
  await expect(empty).toContainText('暂无资料');
  await expect(empty.locator('li')).toHaveCount(0);
  await page.setViewportSize({ width: 320, height: 740 });
  await page.locator('#reading-size').selectOption('large');
  await page.locator('.v-lang').click();
  await expect(empty).toContainText('No records yet');
  await expect(summary(page, 'DOC-0001')).toContainText('Clinical notes');
  expect(await page.evaluate(() => document.documentElement.scrollWidth <= innerWidth + 1)).toBe(true);
});
