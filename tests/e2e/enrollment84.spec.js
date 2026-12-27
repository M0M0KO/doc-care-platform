import { test, expect, login, navigate, demoState } from './fixtures.js';

const issued = (page) =>
  page.evaluate(() => [
    sessionStorage.getItem('care.issued.v1'),
    sessionStorage.getItem('care.issued.v1.log.true'),
  ]);
const fill = async (page, name) => {
  const form = page.locator('#new-account');
  const field = (key) => form.locator(`[name=${key}]`);
  await page.locator('[data-ui=add-account]').click();
  await expect(field('patient')).toBeVisible();
  await expect(form).not.toContainText('自动生成');
  await expect(form).not.toContainText('记录近况');
  await form.locator('[name=patientMode][value=new]').check();
  await expect(field('patient')).toBeDisabled();
  await field('patientName').fill(name);
  await field('age').fill('47');
  await field('sex').selectOption('女');
  await field('source').selectOption('家属登记');
  await field('setting').selectOption('居家照护');
  await field('alias').fill('登记联系人');
};

test.beforeEach(async ({ page }) => {
  await login(page, '900001');
  await navigate(page, 'account-settings');
});

test('新建空档案只在概况出现，默认随访日期和初始访视不算业务记录', async ({ page }) => {
  await fill(page, '新档案示例');
  await page.locator('[form=new-account]').click();
  await expect(page.locator('#dialog')).toContainText('DOC-0025');
  await page.locator('#dialog .dialog-header button').click();
  await expect(page.locator('.rail-main[data-val=manage]')).toHaveAttribute('data-count', '13');
  await expect(page.locator('#branch-manage [data-val=family]')).toHaveAttribute('data-count', '10');
  await navigate(page, 'admin-patients');
  await page.locator('#admin-search [name=query]').fill('DOC-0025');
  const patient = page.locator('[data-admin-patient=DOC-0025]');
  await expect(patient).toBeVisible();
  for (const key of ['timeline', 'care', 'followup', 'data', 'report', 'watch']) {
    await page.locator(`.file-tabs [data-val="${key}"]`).click();
    await expect(patient).toHaveCount(0);
  }
  await page.locator('.file-tabs [data-val=overview]').click();
  await expect(patient).toBeVisible();
});

test('管理员建档并开通家属账号，新账号只绑定这一位新患者', async ({ page }) => {
  await fill(page, '  模拟患者甲  ');
  await page.locator('[form=new-account]').click();
  await expect(page.locator('#dialog')).toContainText('DOC-0025 · 模拟患者甲');
  const [id, code] = await page.locator('#dialog p b').allTextContents();
  const data = await demoState(page);
  expect(data.patients[0]).toMatchObject({
    name: '模拟患者甲',
    id: 'DOC-0025',
    setting: '居家照护',
    age: 47,
    sex: '女',
  });
  expect(JSON.stringify(data)).not.toContain('登记联系人');
  await page.locator('#dialog .dialog-header button').click();
  await page.reload();
  await expect(page.locator('.account-data').filter({ hasText: '模拟患者甲' })).toContainText(
    '暂无资料',
  );
  await page.locator('.family-profile summary').click();
  await page.locator('[data-ui=logout]').click();
  await page.locator('#account-login [name=account]').fill(id);
  await page.locator('#account-login [name=code]').fill(code);
  await page.locator('[form=account-login]').click();
  await expect(page.locator('.v-hero-profile')).toContainText('模拟患者甲');
  await navigate(page, 'care-home/checklist');
  await expect(page.locator('#care-checklist')).toHaveAttribute('data-patient', 'DOC-0025');
  await expect(page.locator('#main')).not.toContainText('王建国');
});

test('同名档案先确认，角色切换和取消不建档，写入失败回退到原有账号和记录', async ({ page }) => {
  const before = await demoState(page);
  const original = await issued(page);
  await page.setViewportSize({ width: 320, height: 760 });
  await page.locator('#reading-size').selectOption('large');
  await fill(page, '王建国');
  const submit = page.locator('[form=new-account]');
  await submit.click();
  await expect(page.locator('#v-error')).toContainText('DOC-0001');
  await expect(page.locator('[name=confirmName]')).toBeVisible();
  expect(await page.locator('#dialog').evaluate((el) => el.scrollWidth <= el.clientWidth + 1)).toBe(
    true,
  );
  await page.locator('#new-account [name=kind]').selectOption('staff');
  await expect(page.locator('[name=patientName]')).toBeHidden();
  await page.keyboard.press('Escape');
  await expect(page.locator('#dialog')).toBeHidden();
  expect(await demoState(page)).toEqual(before);
  expect(await issued(page)).toEqual(original);
  await fill(page, '模拟患者乙');
  await page.evaluate(() => {
    const save = Storage.prototype.setItem;
    Storage.prototype.setItem = function (key, value) {
      if (key === 'care.demo.records') {
        Storage.prototype.setItem = save;
        throw new DOMException('Full', 'QuotaExceededError');
      }
      return save.call(this, key, value);
    };
  });
  await submit.click();
  await expect(page.locator('#v-error')).toContainText('未能保存');
  expect(await issued(page)).toEqual(original);
  expect(await demoState(page)).toEqual(before);
  await submit.click();
  await expect(page.locator('#dialog')).toContainText('DOC-0025 · 模拟患者乙');
  expect((await demoState(page)).patients.length).toBe(25);
});
