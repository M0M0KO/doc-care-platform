import { test, expect, login, navigate, demoState } from './fixtures.js';
import { readFile } from 'node:fs/promises';

const action = (p, name, id) => p.locator(`[data-ui="${name}"]${id ? '[data-val="' + id + '"]' : ''}`);
const submit = (page, form) => page.locator(`button[form="${form}"]`).click();
const change = async (page, role) => {
  await page.locator('.family-profile summary').click();
  await action(page, 'logout').click();
  await expect(page.locator('#account-login')).toBeVisible();
  await login(page, role);
};
test.beforeEach(async ({ page }) => {
  await page.clock.setFixedTime(new Date('2026-12-26T02:00:00Z'));
});
test('随访日历添加计划，预计日期不会提前创建任务，完成后自动进入下一轮并可停止', async ({ page }) => {
  await login(page, 'staff');
  await navigate(page, 'work-calls');
  await page.setViewportSize({ width: 390, height: 844 });
  await page.locator('#call-calendar summary').click();
  await action(page, 'calendar-day', '2026-12-27').last().click();
  await action(page, 'calendar-add').click();
  const form = page.locator('#schedule-form');
  const input = (n) => form.locator(`[name="${n}"]`);
  await input('patient').selectOption('DOC-0001');
  await expect(input('nextContact')).toHaveValue('2026-12-27T10:00');
  await input('repeat').selectOption('custom');
  await input('interval').fill('7');
  await input('endDate').fill('2026-12-28');
  await submit(page, 'schedule-form');
  await expect(page.locator('#v-error')).toContainText('至少一次');
  await input('endDate').fill('2027-01-20');
  await submit(page, 'schedule-form');
  await expect(form).toBeHidden();
  await expect(page.locator('.day-agenda')).toContainText('王建国');
  await action(page, 'calendar-month', '1').click();
  await action(page, 'calendar-day', '2027-01-03').click();
  await expect(page.locator('.day-agenda')).toContainText('预计随访');
  const one = async () => (await demoState(page)).patients[0];
  expect((await one()).followUp.id).toEqual('FOLLOW-DOC-0001');
  expect(await page.evaluate(() => document.documentElement.scrollWidth <= innerWidth)).toBe(true);
  await page.locator('#lang, [data-ui="language"]').first().click();
  await expect(page.locator('#call-calendar')).toContainText('Follow-up calendar');
  expect(await page.evaluate(() => document.documentElement.scrollWidth <= innerWidth)).toBe(true);
  await page.locator('#lang, [data-ui="language"]').first().click();
  await page.locator('#v-task-search').fill('DOC-0001');
  await action(page, 'follow', 'DOC-0001').click();
  await page.locator('#followup-form label:has([value="contacted"])').click();
  await page.locator('#followup-form [name=notes]').fill('随访已完成');
  await submit(page, 'followup-form');
  await expect(page.locator('#dialog')).toBeHidden();
  const p = await one();
  expect(p.followUp.at).toBe('2027-01-03T10:00');
  expect(p.followUp.id).not.toBe('FOLLOW-DOC-0001');
  expect((await demoState(page)).taskAssignments[p.followUp.id].staffRef).toBe('team-lin');
  await page.reload();
  await action(page, 'schedule').first().click();
  await input('patient').selectOption('DOC-0001');
  page.once('dialog', (d) => d.accept());
  await action(page, 'stop-repeating', 'DOC-0001').click();
  await expect(form).toBeHidden();
  expect((await one()).recurrence).toBeUndefined();
  expect((await one()).followUp.at).toBe('2027-01-03T10:00');
});

test('两种工作统计均可按筛选下载汇总 CSV，不包含患者和原始记录', async ({ page }) => {
  await login(page, '900001');
  await navigate(page, 'admin-stats');
  for (const role of ['admin', 'staff']) {
    if (role === 'staff') {
      await change(page, 'staff');
      await page.locator('.rail-expand[data-val=work-history]').click();
      await page.locator('.rail-child[data-val=stats]').click();
    }
    await action(page, 'stats-period', '30').click();
    await expect(page.locator('#quality-metrics .metric')).toHaveCount(4);
    const download = page.waitForEvent('download');
    await action(page, 'stats-export').click();
    const file = await download;
    expect(file.suggestedFilename()).toBe('care-work-2026-11-27-2026-12-26.csv');
    const csv = await readFile(await file.path(), 'utf8');
    expect(csv).toContain('志愿者随访一次通过率');
    expect(csv).toContain('电话接通率');
    expect(csv).not.toMatch(/DOC-000|王建国|CRS-R/);
  }
});
test('请假人员暂停处理，归档患者不再出现于工作人员、志愿者和家属业务入口', async ({ page }) => {
  await login(page, '900001');
  await navigate(page, 'admin-team');
  await page.locator('.rail-child[data-val=members]').click();
  await action(page, 'leave-open', 'team-lin').click();
  await page.locator('#staff-leave [name="target"]').selectOption('team-zhou');
  await page.locator('#staff-leave [name="end"]').fill('2026-12-26T11:00');
  await page.locator('#staff-leave [name="reason"]').fill('临时替班');
  await submit(page, 'staff-leave');
  await change(page, 'staff');
  await expect(page.locator('#staff-away')).toContainText('周岚');
  await expect(action(page, 'claim')).toHaveCount(0);
  await page.clock.setFixedTime(new Date('2026-12-26T03:00:00Z'));
  await page.evaluate(() => window.dispatchEvent(new Event('focus')));
  await expect(page.locator('#staff-away')).toHaveCount(0);
  await change(page, '900001');
  await navigate(page, 'admin-patients');
  await action(page, 'patient-archive', 'DOC-0001').click();
  await page.locator('#patient-archive [name="reason"]').fill('演示结束');
  await submit(page, 'patient-archive');
  await change(page, 'staff');
  await navigate(page, 'work-patients');
  await expect(page.locator('#v-patients')).not.toContainText('DOC-0001');
  await navigate(page, 'work-reports');
  await expect(page.locator('#professional-patient option[value="DOC-0001"]')).toHaveCount(0);
  await change(page, 'volunteer');
  await action(page, 'vol-section', 'people').click();
  await expect(page.locator('#main')).not.toContainText('DOC-0001');
  await change(page, 'family');
  await expect(page.locator('#family-archived')).toBeVisible();
  await expect(page.locator('#care-checklist')).toHaveCount(0);
});
