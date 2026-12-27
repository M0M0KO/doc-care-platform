import { test, expect, login, navigate, demoState } from './fixtures.js';

const action = (page, key, value = '') =>
  page.locator('[data-ui="' + key + '"]' + (value ? '[data-val="' + value + '"]' : ''));
const submit = (page, id) => page.locator('[form="' + id + '"]').click();
async function switchAccount(page, who) {
  await page.locator('.family-profile summary').click();
  await action(page, 'logout').click();
  await expect(page.locator('#account-login')).toBeVisible();
  await login(page, who);
}
const patient = async (page) => {
  await navigate(page, 'work-patients');
  await action(page, 'patient', 'DOC-0001').first().click();
  await page.locator('[data-ui=case-tab][data-val=care]').click();
  await expect(page.locator('#care-decisions')).toBeAttached();
};
const now = new Date('2026-12-26T02:00:00Z');
test('签发后复核、周期清单、指定下次复核，家属只见被明确分享的内容', async ({ page }) => {
  await page.clock.setFixedTime(now);
  await login(page, 'staff');
  await navigate(page, 'work-reports/agents');
  await action(page, 'agent-review').click();
  await page.locator('#agent-sign [name=physician]').fill('模拟审核');
  await page.locator('#agent-sign [name=brief]').fill('下次随访请带近期观察。');
  await page.locator('#agent-sign [name=confirm]').check();
  await submit(page, 'agent-sign');
  await action(page, 'agent-care').click();
  const form = page.locator('#care-decision-form');
  const field = (name) => form.locator('[name="' + name + '"]');
  await expect(field('basis')).toHaveValue('release:VIS-DOC-0001-01@1');
  await field('decision').selectOption('adjust');
  await field('title').fill('准备复诊资料');
  await field('time').fill('15:00');
  await field('repeat').selectOption('1');
  await field('until').fill('2026-12-28');
  await expect(form.locator('[data-repeat-count]')).toContainText('共 3 次');
  await field('reply').fill('请整理本周的记录。');
  await field('note').fill('内部复核原因 X');
  await field('nextReview').fill('2026-12-30');
  await field('confirmed').check();
  await submit(page, 'care-decision-form');
  await expect(form).toBeHidden();
  const d = await demoState(page);
  expect(d.personalCarePlans.filter((p) => p.title === '准备复诊资料')).toHaveLength(3);
  expect(d.patients[0].careDecisions[0].basis.version).toBe(1);
  await page
    .locator('details')
    .filter({ has: page.locator('summary').filter({ hasText: '签发记录与版本对比' }) })
    .last()
    .locator('summary')
    .first()
    .click();
  await action(page, 'agent-edition', '1').click();
  await page.locator('dialog [data-ui=agent-care]').click();
  await expect(form).toContainText('内部复核原因 X');
  await page.keyboard.press('Escape');
  await patient(page);
  await expect(page.locator('#care-decisions')).toContainText('2026-12-30');
  await expect(page.locator('#care-desk .care-series').first()).toContainText('共 3 次');
  await switchAccount(page, 'family');
  await navigate(page, 'care-home/checklist');
  await expect(page.locator('#care-checklist')).toContainText('请整理本周的记录。');
  await expect(page.locator('#main')).not.toContainText('内部复核原因 X');
  await page.clock.setFixedTime(new Date('2026-12-27T02:00:00Z'));
  await page.reload();
  await expect(page.locator('#care-checklist')).toContainText('请整理本周的记录。');
  await expect(page.locator('#care-checklist .care-series').first()).toContainText('共 3 次');
  await expect(page.locator('#main')).not.toContainText('内部复核原因 X');
  await navigate(page, 'my-report');
  await expect(page.locator('#agent-family')).toContainText('下次随访请带近期观察。');
  await expect(page.locator('#main')).not.toContainText('内部复核原因 X');
  await expect(action(page, 'agent-care')).toHaveCount(0);
});

test('有效手环时段作为复核依据，暂缓后继续核实，保留历史，英文窄屏可用', async ({ page }) => {
  await page.clock.setFixedTime(now);
  await login(page, 'staff');
  await patient(page);
  await page.setViewportSize({ width: 375, height: 812 });
  await action(page, 'care-decision').first().click();
  const form = page.locator('#care-decision-form');
  const field = (name) => form.locator('[name="' + name + '"]');
  const item = field('basis').locator('option').filter({ hasText: 'EEG' }).first();
  await expect(item).toContainText('15 / 30');
  const source = await item.getAttribute('value');
  await field('basis').selectOption(source);
  await field('decision').selectOption('defer');
  await expect(field('title')).toBeHidden();
  await field('nextReview').fill('2026-12-28');
  await field('note').fill('核实采集条件');
  await field('confirmed').check();
  await submit(page, 'care-decision-form');
  await expect(form).toBeHidden();
  await page.reload();
  const panel = page.locator('#care-decisions');
  await expect(panel).toContainText('暂缓调整');
  await action(page, 'language').first().click();
  await expect(panel).toContainText('Defer change');
  await panel.locator('[data-ui=care-decision]').filter({ hasText: 'Review again' }).click();
  await expect(field('basis')).toHaveValue(source);
  expect(await page.locator('dialog').evaluate((el) => el.scrollWidth <= el.clientWidth + 1)).toBe(true);
  await field('decision').selectOption('keep');
  await field('nextReview').fill('2027-01-03');
  await field('note').fill('已核实');
  await field('confirmed').check();
  await submit(page, 'care-decision-form');
  await expect(form).toBeHidden();
  await expect(panel).toContainText('Maintain care');
  const records = (await demoState(page)).patients[0].careDecisions;
  expect(records).toHaveLength(2);
  expect(records[1].previousId).toBe(records[0].id);
});
