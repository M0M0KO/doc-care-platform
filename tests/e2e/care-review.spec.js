import { test, expect, login, navigate, demoState } from './fixtures.js';

const action = (page, name, id = '') =>
  page.locator(`[data-ui="${name}"]` + (id ? `[data-val="${id}"]` : ''));
async function changeRole(page, account) {
  await page.locator('.family-profile summary').click();
  await action(page, 'logout').click();
  await expect(page.locator('#account-login')).toBeVisible();
  await login(page, account);
}
const openPatient = async (page) => {
  await navigate(page, 'work-patients');
  await action(page, 'patient', 'DOC-0001').click();
  await page.locator('[data-ui=case-tab][data-val=care]').click();
  await expect(page.locator('h1')).toContainText('DOC-0001');
};

test('工作人员复核后建立照护计划，家属反馈和答复可见，调整替换原安排且仅展示家属内容', async ({
  page,
}) => {
  await page.clock.setFixedTime(new Date('2026-12-26T02:00:00Z'));
  await login(page, 'staff');
  await openPatient(page);
  await action(page, 'plan').click();
  const form = page.locator('#care-plan-review');
  const field = (name) => form.locator(`[name="${name}"]`);
  const submit = page.locator('[form="care-plan-review"]');
  await expect(field('basis').locator('option').filter({ hasText: 'CRS-R' }).first()).toBeAttached();
  await field('source').fill('工作人员核实编号 Z010');
  await field('time').fill('13:15');
  await field('title').fill('整理复诊问题');
  await submit.click();
  const desk = page.locator('#care-desk');
  await expect(desk).toContainText('工作人员核实编号 Z010');
  await changeRole(page, 'family');
  await navigate(page, 'care-home/checklist');
  await page.setViewportSize({ width: 375, height: 812 });
  const list = page.locator('#care-checklist');
  const item = list.locator('.care-item-row').filter({ hasText: '整理复诊问题' });
  await expect(item).toContainText('13:15');
  await expect(list).not.toContainText('Z010');
  await item.locator('[data-ui="care-feedback"]').click();
  await page.locator('#care-feedback [name="text"]').fill('能换到下午四点吗？');
  await page.locator('[form="care-feedback"]').click();
  await expect(item).toContainText('待回复');
  await expect(item.locator('[data-ui="care-feedback"]')).toHaveCount(0);
  await page.setViewportSize({ width: 1330, height: 860 });
  await changeRole(page, 'staff');
  await openPatient(page);
  await expect(desk).toContainText('能换到下午四点吗？');
  await desk
    .locator('.care-plan-row')
    .filter({ hasText: '整理复诊问题' })
    .locator('[data-ui="care-review"]')
    .click();
  await expect(field('basis')).toHaveValue(/^feedback:/);
  await field('decision').selectOption('adjust');
  await field('time').fill('16:00');
  await field('reply').fill('已按您的时间调整');
  await submit.click();
  await expect(desk).toContainText('已按您的时间调整');
  await action(page, 'case-tab', 'timeline').click();
  await expect(page.locator('#main')).toContainText('调整照护计划');
  await changeRole(page, 'family');
  await navigate(page, 'care-home/checklist');
  await page.setViewportSize({ width: 375, height: 812 });
  await expect(item).toHaveCount(1);
  await expect(item).toContainText('已按您的时间调整');
  await expect(item).toContainText('13:15');
  await expect(item).toContainText('16:00');
  await expect(item).not.toContainText('待回复');
  await action(page, 'language').first().click();
  await expect(item).toContainText('Plan updated');
  expect(await page.evaluate(() => document.documentElement.scrollWidth <= innerWidth)).toBe(true);
  const plans = (await demoState(page)).personalCarePlans.filter(
    (p) => p.title === '整理复诊问题' && p.patientId === 'DOC-0001',
  );
  expect(plans).toHaveLength(1);
  expect(plans[0].reviews.at(-1).before.time).toBe('13:15');
});
