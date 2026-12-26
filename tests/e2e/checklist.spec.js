import { test, expect, login, navigate, demoState } from './fixtures.js';

const list = '#care-checklist';
const toggle = '[data-ui="checklist-toggle"]';
const today = '2026-12-26';
async function setup(page, account = 'family') {
  await page.clock.setFixedTime(new Date('2026-12-26T15:59:00Z'));
  await login(page, account);
  const data = await demoState(page);
  const plan = {
    id: 'day-1',
    patientId: 'DOC-0001',
    date: today,
    time: '09:00',
    title: '核对复诊材料',
    source: '个人计划',
    operator: '林晓',
    completed: false,
  };
  data.personalCarePlans = [
    plan,
    { ...plan, id: 'day-2', patientId: 'DOC-0002', title: '别人的清单' },
    { ...plan, id: 'past', date: '2026-12-25', title: '回看上次记录' },
    { ...plan, id: 'future', date: '2026-12-27', title: '查看新资料' },
  ];
  data.dailyCareRecords = [{ patientId: 'DOC-0002', date: today, observation: '别人的记录' }];
  await page.evaluate((s) => sessionStorage.setItem('care.demo.records', JSON.stringify(s)), data);
  await page.reload();
  if (account === '900001') await navigate(page, 'care-home');
  await expect(page.locator(list)).toContainText('已完成 0 / 2');
  return page.locator(list);
}

test('家属按计划勾选、添加和撤销，保存真实观察后自动完成并保留进度', async ({ page }) => {
  const home = await setup(page);
  await expect(home).not.toContainText('别人的清单');
  await expect(home).not.toContainText('查看新资料');
  const plan = home.locator('[data-val="plan-day-1"]');
  await plan.click();
  await expect(home).toContainText('已完成 1 / 2');
  expect((await demoState(page)).personalCarePlans[0].completionSource).toBe('家属记录完成');
  await plan.click();
  expect((await demoState(page)).personalCarePlans[0].completed).toBe(false);
  await home.locator('[data-ui="checklist-add"]').click();
  await page.locator('#care-item [name="title"]').fill('准备材料 <清单>');
  await page.locator('button[form="care-item"]').click();
  await expect(home).toContainText('已完成 0 / 3');
  const task = home.locator('.care-item-row').filter({ hasText: '准备材料 <清单>' }).locator(toggle);
  await task.click();
  await page.reload();
  await expect(home).toContainText('已完成 1 / 3');
  await task.click();
  await home.locator('[data-val="observe"]').click();
  await expect(home).toContainText('已完成 1 / 3');
  await home.locator('[data-val="observe"]').click();
  await home.locator('[data-ui="go"][data-val="care-note"]').click();
  await expect(page.locator('#v-daily [name="date"]')).toHaveValue(today);
  await page.locator('#v-daily [name="detail"]').fill('今天有一次睁眼');
  await page.locator('[form="v-daily"]').click();
  await expect(page.locator('#dialog')).toContainText('今天有一次睁眼');
  await navigate(page, 'care-home');
  await expect(home).toContainText('已完成 1 / 3');
  await expect(home).toContainText('已保存 1 条观察记录');
  await expect(home.locator('[data-val="observe"]')).toHaveCount(0);
  await home.locator('[data-ui="note-history"]').click();
  await expect(page.locator('#dialog')).toContainText('今天有一次睁眼');
  await expect(page.locator('#dialog')).not.toContainText('别人的记录');
  await page.keyboard.press('Escape');
  page.once('dialog', (dialog) => dialog.accept());
  await home.locator('[data-ui="checklist-remove"]').click();
  await expect(home).toContainText('已完成 1 / 2');
  await expect(task).toHaveCount(0);
});

test('手机跨北京时间零点后防止误填，英文历史可查且不显示其他患者的记录', async ({ page }) => {
  await page.setViewportSize({ width: 390, height: 844 });
  const home = await setup(page);
  await home.locator('[data-val="plan-day-1"]').click();
  await home.locator('[data-ui="checklist-add"]').click();
  await page.locator('#care-item [name="title"]').fill('跨日草稿');
  await page.clock.setFixedTime(new Date('2026-12-26T16:01:00Z'));
  await page.locator('button[form="care-item"]').click();
  await expect(page.locator('#v-error')).toContainText('日期已更新');
  await page.keyboard.press('Escape');
  await expect(home).toContainText('2026-12-27');
  await expect(home).toContainText('查看新资料');
  await expect(home).not.toContainText('核对复诊材料');
  await page.locator('[data-ui="language"]').first().click();
  await expect(home).toContainText('0 / 2 done');
  expect(await page.evaluate(() => document.documentElement.scrollWidth <= innerWidth)).toBe(true);
  await home.getByRole('button', { name: 'Past checklists' }).click();
  const history = page.locator('#dialog .care-history');
  await expect(history.locator('.care-day').first()).toContainText('1 / 2 done');
  await expect(history).toContainText('核对复诊材料');
  await expect(history).not.toContainText('别人的清单');
  await expect(history).not.toContainText('跨日草稿');
  await expect(history.locator(toggle)).toHaveCount(0);
});

test('管理员可在家属预览查看以往清单，不能新增、完成或撤销', async ({ page }) => {
  const home = await setup(page, '900001');
  const before = await demoState(page);
  await expect(page.locator('.v-review')).toBeVisible();
  await expect(home.locator(toggle)).toHaveCount(0);
  await expect(home.locator('[data-ui="checklist-add"]')).toHaveCount(0);
  await home.locator('[data-ui="checklist-history"]').click();
  await expect(page.locator('#dialog')).toContainText('回看上次记录');
  expect(await demoState(page)).toEqual(before);
});
