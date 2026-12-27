import { test, expect, login, navigate, demoState } from './fixtures.js';

const action = (page, key) => page.locator('[data-ui="' + key + '"]');
const submit = (page, id) => page.locator('[form="' + id + '"]').click();
const fit = (page) => page.evaluate(() => document.documentElement.scrollWidth <= innerWidth);
async function open(page) {
  await page.clock.setFixedTime(new Date('2026-12-26T12:00:00Z'));
  await login(page, 'staff');
  await navigate(page, 'work-watch');
  await page.locator('[data-ui=filter][data-val=monitor]').click();
  const panel = page.locator('#wearable-panel');
  await expect(panel).toHaveAttribute('data-patient', 'DOC-0001');
  return panel;
}

test('手环核实按需创建，补传与办结分离，随访带入时段，家属看不到内部问题与结果', async ({ page }) => {
  const panel = await open(page);
  const before = await demoState(page);
  const gap = panel.locator('.wb-gaps .wb-row').filter({ has: action(page, 'wearable-sync') });
  await expect(panel.locator('.wb-snapshot')).toContainText('不计入访视覆盖率');
  await expect(
    panel.locator('.wb-gaps .wb-row').filter({ hasText: '充电' }).locator('[data-ui=band-request]'),
  ).toHaveCount(0);
  await gap.locator('[data-ui=band-request]').click();
  const form = page.locator('#band-request');
  await form.locator('[name=reason]').fill('内部原因 713');
  await form.locator('[name=share]').check();
  await submit(page, 'band-request');
  await expect(panel.locator('.wb-check-list')).toContainText('内部原因 713');
  await expect(gap.locator('[data-ui=band-request]')).toHaveCount(0);
  let data = await demoState(page);
  const check = data.patients[0].wearable.checks[0];
  expect(check.share).toBe(true);
  expect(data.patients[0].followUp).toEqual(before.patients[0].followUp);
  expect(data.careAlerts).toEqual(before.careAlerts);
  await gap.locator('[data-ui=wearable-sync]').click();
  await expect(panel.locator('.wb-check-list')).toContainText('已补传，待确认');
  await page.reload();
  const trigger = panel.locator('[data-ui=band-check]');
  await trigger.click();
  await action(page, 'band-call').click();
  await expect(page.locator('#schedule-form [name=agenda]')).toHaveValue(/2026-11-08 18:00/);
  await expect(page.locator('#schedule-form [name=agenda]')).not.toHaveValue(/713/);
  await page.keyboard.press('Escape');
  await navigate(page, 'work-today');
  await page.locator('#v-task-search').fill('内部原因 713');
  const task = page.locator('article.v-task').filter({ hasText: '内部原因 713' });
  await task.locator('[data-ui=task]').click();
  await page.locator('#dialog [data-ui=care-task]').click();
  await page.locator('#band-check [name=result]').fill('内部结论 819 已补传');
  await submit(page, 'band-check');
  await expect(task).toHaveCount(0);
  await navigate(page, 'work-watch');
  await page.locator('[data-ui=filter][data-val=monitor]').click();
  await expect(trigger).toHaveCount(0);
  await expect(panel.locator('.wb-gaps')).toContainText('内部结论 819');
  data = await demoState(page);
  expect(data.patients[0].wearable.checks[0].status).toBe('done');
  expect(data.handledTasks.filter((r) => r.id === 'BAND-CHECK-' + check.id)).toHaveLength(1);
  await page.locator('.family-profile summary').click();
  await action(page, 'logout').click();
  await expect(page.locator('#account-login')).toBeVisible();
  await login(page, 'family');
  await navigate(page, 'care-watch');
  await expect(panel.locator('.wb-gaps')).toContainText('已核实');
  await expect(panel).not.toContainText('内部结论');
  await expect(panel).not.toContainText('内部原因');
  await expect(action(page, 'band-check')).toHaveCount(0);
  await expect(action(page, 'band-request')).toHaveCount(0);
});

test('新登记缺测不会强制回拨，手机可选择负责人，非本人只能核实任务详情', async ({ page }) => {
  await page.setViewportSize({ width: 375, height: 812 });
  const panel = await open(page);
  const before = await demoState(page);
  await action(page, 'wearable-gap').first().click();
  const input = (k) => page.locator('#wearable-gap [name=' + k + ']');
  await input('kind').selectOption('missing');
  await input('start').fill('2026-11-08T05:00');
  await input('end').fill('2026-11-08T07:00');
  await submit(page, 'wearable-gap');
  await expect(panel.locator('.wb-coverage')).toContainText('1228 / 1440');
  await expect(panel.locator('.wb-check-list')).toHaveCount(0);
  await panel
    .locator('.wb-gaps .wb-row')
    .filter({ hasText: '05:00' })
    .locator('[data-ui=band-request]')
    .click();
  const form = page.locator('#band-request');
  await form.locator('[name=owner]').selectOption('team-zhou');
  await form.locator('[name=reason]').fill('核对当天佩戴情况');
  await submit(page, 'band-request');
  await expect(panel.locator('.wb-check-list')).toContainText('周岚');
  const d = await demoState(page);
  expect(d.careAlerts).toEqual(before.careAlerts);
  expect(d.patients[0].wearable.checks[0].share).toBe(false);
  await panel.locator('[data-ui=band-check]').click();
  await expect(page.locator('#dialog')).toContainText('当前负责人');
  await expect(page.locator('[form=band-check]')).toHaveCount(0);
  await page.keyboard.press('Escape');
  await action(page, 'language').first().click();
  await expect(panel.locator('.wb-check-list')).toContainText('Intervals to verify');
  expect(await fit(page)).toBeTruthy();
});
