import { test, expect, login, navigate, demoState } from './fixtures.js';

const open = async (page) => {
  const root = page.locator('#collection-board');
  if (!(await root.evaluate((el) => el.open))) await root.locator(':scope>summary').click();
};
const field = (page, name) => page.locator(`#collection-editor [name="${name}"]`);
const edit = (page, id) => page.locator(`[data-ui="collection-edit"][data-val="${id}"]`).click();
const save = (page) => page.locator('button[form="collection-editor"]').click();

test('多模态资料按访视隔离，补采进入工作人员待办，关闭留痕', async ({ page }) => {
  await login(page, 'staff');
  await navigate(page, 'work-records/collection');
  await open(page);
  await expect(page.locator('[data-collection-row="CRS-R"]')).toContainText('5 份评估');
  await expect(page.locator('[data-collection-row="eeg"]')).toContainText('09:10');
  await edit(page, 'clinical');
  await field(page, 'intervention').fill('12 月复核模拟干预记录');
  await save(page);
  await expect(page.locator('dialog')).not.toBeVisible();
  await edit(page, 'asl');
  await field(page, 'plan').selectOption('required');
  await field(page, 'task').check();
  await field(page, 'reason').fill('补交原始灌注图像');
  await field(page, 'owner').selectOption('team-lin');
  await field(page, 'due').fill('2026-12-31');
  await save(page);
  await expect(page.locator('dialog')).not.toBeVisible();
  await page.locator('[data-ui="visit"]').click();
  await page.locator('#v-visit [name=date]').fill('2026-11-11');
  await page.locator('button[form="v-visit"]').click();
  await open(page);
  await expect(page.locator('.cc-visit')).toContainText('3 天');
  await expect(page.locator('[data-collection-row="asl"]')).not.toContainText('补交原始');
  await page.locator('#professional-patient').selectOption('DOC-0002');
  await navigate(page, 'work-today');
  await page.locator('#collection-requests summary').click();
  await page
    .locator('#collection-requests article')
    .filter({ hasText: '补交原始灌注图像' })
    .getByRole('button')
    .click();
  await expect(page.locator('#professional-patient')).toHaveValue('DOC-0001');
  await expect(page.locator('#professional-visit')).toHaveValue('VIS-DOC-0001-01');
  await expect(page.locator('#collection-board')).toHaveJSProperty('open', true);
  await edit(page, 'asl');
  await expect(field(page, 'owner')).toBeDisabled();
  await field(page, 'raw').check();
  await field(page, 'task').uncheck();
  await field(page, 'qc').selectOption('pass');
  await field(page, 'start').fill('2026-11-06T10:00');
  await field(page, 'end').fill('2026-11-06T09:00');
  await save(page);
  await expect(page.locator('#v-error')).not.toBeEmpty();
  await field(page, 'end').fill('2026-11-06T10:30');
  await save(page);
  await expect(page.locator('dialog')).not.toBeVisible();
  const p = (await demoState(page)).patients[0].collection['VIS-DOC-0001-01'];
  expect(p.clinical.intervention).toContain('复核模拟');
  expect(p.rows.asl.history.map((r) => r.event)).toEqual(['opened', 'closed']);
  await page.reload();
  await open(page);
  const row = page.locator('[data-collection-row="asl"]');
  await expect(row).toContainText('访视前 2 天');
  await expect(row).toContainText('已核对');
});

test('手机采集筛选与管理员只读预览', async ({ page }) => {
  await page.setViewportSize({ width: 375, height: 812 });
  await login(page, '900001');
  await navigate(page, 'work-records/collection');
  await open(page);
  await page.locator('[data-ui=collection-filter][data-val=present]').click();
  await expect(page.locator('[data-collection-row=asl]')).not.toBeVisible();
  await edit(page, 'clinical');
  await expect(field(page, 'etiology')).toBeDisabled();
  await expect(page.locator('button[form=collection-editor]')).toHaveCount(0);
  expect(
    await page.locator('#collection-editor').evaluate((el) => el.scrollWidth <= el.clientWidth + 1),
  ).toBe(true);
  await page.keyboard.press('Escape');
  expect(await page.evaluate(() => document.documentElement.scrollWidth <= innerWidth)).toBe(true);
});
