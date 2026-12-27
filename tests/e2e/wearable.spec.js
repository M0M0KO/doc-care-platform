import { test, expect, login, navigate, demoState } from './fixtures.js';

const panel = (page) => page.locator('#wearable-panel');
const action = (page, name, value = '') =>
  page.locator(`[data-ui="${name}"]` + (value ? `[data-val="${value}"]` : ''));
const submit = (page, name) => page.locator(`[form="${name}"]`).click();
const view = (page, value) => action(page, 'wearable-view', value).first().click();
const frozen = new Date('2026-12-26T12:00:00Z');
const fits = (page) => page.evaluate(() => document.documentElement.scrollWidth <= innerWidth);

test('手表提醒和设备列表各自保留搜索条件，从设备查看趋势时沿用对应患者', async ({ page }) => {
  await login(page, 'staff');
  await navigate(page, 'work-watch');
  const search = page.locator('#v-task-search');
  await search.fill('DOC-0012');
  await action(page, 'rail-child', 'devices').click();
  await expect(search).toHaveValue('');
  await search.fill('S-003');
  await expect(panel(page)).toHaveCount(0);
  await action(page, 'wearable-view', 'patient:DOC-0003').click();
  await expect(page).toHaveURL(/#work-watch\/monitor$/);
  await expect(panel(page)).toHaveAttribute('data-patient', 'DOC-0003');
  await expect(page.locator('#v-results')).toHaveCount(0);
  await page.goBack();
  await expect(search).toHaveValue('S-003');
  await page.locator('#branch-work-watch .rail-child[data-val=watch]').click();
  await expect(search).toHaveValue('DOC-0012');
  await navigate(page, 'work-records/collection');
  await expect(page.locator('#professional-patient')).toHaveValue('DOC-0003');
});

test('手环趋势按通道、日期和访视切换，补传去重保留其他缺口，支持中英文手机', async ({ page }) => {
  await page.clock.setFixedTime(frozen);
  await login(page, 'staff');
  await navigate(page, 'work-watch/monitor');
  const pane = panel(page);
  await expect(pane).toHaveAttribute('data-patient', 'DOC-0001');
  await expect(pane.locator('.wb-match')).toContainText('EEG');
  await expect(pane.locator('.wb-match')).toContainText('15 / 30');
  await view(page, 'range:week');
  await view(page, 'channel:ppg');
  await expect(pane.locator('.wb-pulse')).toContainText('25 Hz');
  await view(page, 'range:month');
  await view(page, 'channel:activity');
  await expect(pane.locator('.wb-plot')).toContainText('每天均值');
  await pane.locator('.wb-entries summary').click();
  await expect(pane.locator('.wb-entries-list')).toContainText('11-08');
  await view(page, 'channel:skin');
  await expect(pane.locator('.wb-plot')).toContainText('贴肤温度');
  await view(page, 'range:day');
  const before = await pane.locator('.wb-coverage progress').getAttribute('value');
  await action(page, 'wearable-sync').first().click();
  await expect(pane.locator('.wb-coverage progress')).toHaveAttribute(
    'value',
    String(Number(before) + 40),
  );
  await expect(pane.locator('.wb-gaps')).toContainText('已补传');
  await expect(pane.locator('.wb-gaps')).toContainText('充电');
  await expect(action(page, 'wearable-sync')).toHaveCount(0);
  await page.reload();
  await expect(pane.locator('.wb-gaps')).toContainText('已补传');
  await page.setViewportSize({ width: 375, height: 812 });
  expect(await fits(page)).toBe(true);
  await action(page, 'language').first().click();
  await expect(pane).toContainText('Wristband trends');
  expect(await fits(page)).toBe(true);
});

test('手环绑定、发放、更换、回收分别保留经办与模拟时段，未发放无数据', async ({ page }) => {
  await page.clock.setFixedTime(frozen);
  await login(page, 'staff');
  await navigate(page, 'work-watch/monitor');
  await page.locator('#wearable-patient').selectOption('DOC-0013');
  await expect(panel(page)).toHaveAttribute('data-patient', 'DOC-0013');
  const manage = async (op, serial) => {
    await action(page, 'wearable-manage', op).click();
    if (serial) await page.locator('#wearable-manage [name=deviceId]').fill(serial);
    await page.locator('#wearable-manage [name=note]').fill('测试流转 ' + op);
    await submit(page, 'wearable-manage');
  };
  await manage('bind', 'wb-test');
  await expect(panel(page)).toContainText('已绑定，待发放');
  await expect(panel(page).locator('.wb-plot')).toHaveCount(0);
  await manage('issue');
  await page.clock.setFixedTime(new Date('2026-12-26T13:00:00Z'));
  await manage('replace', 'WB-NEW');
  await expect(panel(page).locator('.wb-coverage')).toContainText('60 / 60');
  await action(page, 'wearable-gap').first().click();
  const gap = page.locator('#wearable-gap');
  await gap.locator('[name=kind]').selectOption('offline');
  await gap.locator('[name=start]').fill('2026-12-26T20:00');
  await gap.locator('[name=end]').fill('2026-12-26T20:20');
  await submit(page, 'wearable-gap');
  await expect(panel(page).locator('.wb-coverage')).toContainText('40 / 60');
  await action(page, 'wearable-sync').click();
  await expect(panel(page).locator('.wb-coverage')).toContainText('60 / 60');
  await page.clock.setFixedTime(new Date('2026-12-26T13:30:00Z'));
  await manage('return');
  const state = await demoState(page);
  const p = state.patients.find((p) => p.id === 'DOC-0013');
  expect(p.device).toBe('');
  expect(p.wearable.history.map((x) => x.operation)).toEqual(['bind', 'issue', 'replace', 'return']);
  expect(p.wearable.assignments.map((x) => x.deviceId)).toEqual(['WB-TEST', 'WB-NEW']);
  await expect(panel(page).locator('.wb-coverage')).toContainText('90 / 90');
});

test('家属只读本人趋势，管理员可只读预览，均不可改派、登记或补传', async ({ page }) => {
  await page.clock.setFixedTime(frozen);
  await login(page, 'family');
  await navigate(page, 'care-watch/monitor');
  await expect(panel(page)).toBeVisible();
  await expect(page.locator('#wearable-patient')).toHaveCount(0);
  await expect(panel(page)).not.toContainText('DOC-0002');
  await expect(action(page, 'wearable-manage')).toHaveCount(0);
  await expect(action(page, 'wearable-gap')).toHaveCount(0);
  await expect(action(page, 'wearable-sync')).toHaveCount(0);
  await view(page, 'range:week');
  await page.locator('.family-profile summary').click();
  await action(page, 'logout').click();
  await expect(page.locator('#account-login')).toBeVisible();
  await login(page, '900001');
  await navigate(page, 'work-watch/monitor');
  await expect(panel(page)).toBeVisible();
  const before = await demoState(page);
  await view(page, 'range:month');
  await expect(panel(page).locator('.wb-plot')).toContainText('每天均值');
  await expect(action(page, 'wearable-manage')).toHaveCount(0);
  await expect(action(page, 'wearable-gap')).toHaveCount(0);
  await expect(action(page, 'wearable-sync')).toHaveCount(0);
  expect(await demoState(page)).toEqual(before);
});

test('已核对时段进入手环独立报告与综合报告，快照电量不替代访视数据', async ({ page }) => {
  await page.clock.setFixedTime(frozen);
  await login(page, 'staff');
  await navigate(page, 'work-reports/agents');
  for (const key of ['wear', 'all']) {
    await action(page, 'agent-open', key).click();
    const report = page.locator('#dialog');
    await expect(report).toContainText('15 / 30');
    await expect(report).toContainText('10:15');
    await expect(report).toContainText('11:05');
    await expect(report).not.toContainText('剩余电量');
    await page.keyboard.press('Escape');
  }
});
