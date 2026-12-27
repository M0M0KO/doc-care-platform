import { test, expect, login, navigate, demoState } from './fixtures.js';

const open = (page, id) => page.locator(`[data-admin-patient="${id}"] .admin-file-name`).click();
const tab = (page, key) => page.locator(`.file-tabs [data-val="${key}"]`).click();
test.beforeEach(async ({ page }) => {
  await page.clock.setFixedTime(new Date('2026-12-26T02:00:00Z'));
  await login(page, '900001');
  await navigate(page, 'admin-patients');
});

test('下一位患者沿筛选结果跨页，保留当前分区且只读，到末尾不跳出筛选', async ({ page }) => {
  const original = await demoState(page);
  const query = page.locator('#admin-search [name=query]');
  await query.fill('DOC-000');
  await page.locator('#admin-search [name=size]').selectOption('5');
  await open(page, 'DOC-0005');
  const next = page.locator('.file-heading [data-ui=review-next]');
  const title = page.locator('.file-heading h1');
  await expect(page.locator('.file-navigation')).toContainText('5 / 9');
  await tab(page, 'data');
  const visit = page.locator('#professional-visit');
  const first = await visit.inputValue();
  await next.click();
  await expect(page.locator('#admin-patient')).toHaveValue('DOC-0006');
  await expect(title).toContainText('DOC-0006');
  await expect(visit).not.toHaveValue(first);
  await expect(page.locator('.file-tabs [aria-pressed=true]')).toHaveAttribute('data-val', 'data');
  await tab(page, 'watch');
  await next.click();
  await expect(page.locator('#wearable-panel')).toHaveAttribute('data-patient', 'DOC-0007');
  await tab(page, 'care');
  await page.locator('#admin-patient').selectOption('DOC-0008');
  await expect(page.locator('#care-desk')).toBeVisible();
  await next.click();
  await expect(title).toContainText('DOC-0009');
  await expect(next).toBeDisabled();
  await expect(page.locator('.file-navigation')).toContainText('9 / 9');
  await expect(page.locator('#care-desk [data-ui=plan]')).toHaveCount(0);
  await page.locator('.rail-main[data-val=patients]').click();
  await expect(query).toHaveValue('DOC-000');
  await expect(page.locator('[data-admin-patient]').first()).toHaveAttribute(
    'data-admin-patient',
    'DOC-0006',
  );
  expect(await demoState(page)).toEqual(original);
});
test('报告只显示所选资料日期，刷新或前进后不跳到其他患者', async ({ page }) => {
  const data = await demoState(page);
  const patientId = 'DOC-0005';
  const first = data.informationReports.find((r) => r.patientId === patientId);
  const extra = { id: 'VIS-EMPTY-05', patientId, date: '2026-12-24', label: '复查' };
  data.imaging.visits.push(extra);
  await page.evaluate((d) => sessionStorage.setItem('care.demo.records', JSON.stringify(d)), data);
  await page.reload();
  const query = page.locator('#admin-search [name=query]');
  await query.fill('DOC-000');
  await page.locator('#admin-search [name=size]').selectOption('5');
  await open(page, patientId);
  const sections = page.locator('#branch-patients [data-ui=case-tab]');
  await expect(sections).toHaveText(['概况', '时间轴', '照护', '随访', '资料', '报告', '手环']);
  await tab(page, 'report');
  const visit = page.locator('#professional-visit');
  await visit.selectOption(extra.id);
  await expect(page.locator('#main')).toContainText('本次暂无已保存的报告');
  await expect(
    page.locator('#main [data-ui=summarize],#main [data-ui=visit],#main [data-ui=export]'),
  ).toHaveCount(0);
  await visit.selectOption(first.visitId);
  await page.reload();
  await expect(page.locator('.file-heading h1')).toContainText('刘明远');
  await expect(visit).toHaveValue(first.visitId);
  await expect(page.locator('#main')).toContainText('初步综合报告');
  await expect(page.locator('#branch-patients [aria-current=location]')).toHaveText('报告');
  await expect(page.locator('.file-navigation')).toContainText('5 / 9');
  await page.locator('[data-ui=review-next]').click();
  await page.goBack();
  await expect(query).toHaveValue('DOC-000');
  await expect(page.locator('[data-admin-patient]').first()).toHaveAttribute(
    'data-admin-patient',
    'DOC-0006',
  );
  await page.goForward();
  await expect(page.locator('.file-heading h1')).toContainText('DOC-0006');
  await expect(page.locator('.file-navigation')).toContainText('6 / 9');
  await expect(page.locator('#branch-patients [aria-current=location]')).toHaveText('报告');
});

test('患者资料先显示四种资料，随访与报告沿用统一的折叠图标', async ({ page }) => {
  await open(page, 'DOC-0001');
  await tab(page, 'data');
  await expect(page.locator('.v-exams .v-exam')).toHaveCount(4);
  await expect(page.locator('.v-exams + #collection-board')).toHaveCount(1);
  await expect(page.locator('#main')).not.toContainText('保存文字后自动整理');
  await tab(page, 'report');
  const agents = page.locator('#agent-workspace');
  await agents.locator('summary').first().click();
  await expect(agents).not.toContainText('仅演示预置样例');
  const marker = (locator) =>
    locator.evaluate((el) => {
      const style = getComputedStyle(el, '::after');
      return [style.content, style.borderRightWidth, style.transform];
    });
  const summary = agents.locator(':scope > summary');
  const opened = await marker(summary);
  await summary.click();
  expect(await marker(summary)).not.toEqual(opened);
  await tab(page, 'followup');
  const history = page.locator('#patient-recovery > summary');
  if (!(await page.locator('#patient-recovery').evaluate((el) => el.open))) await history.click();
  expect(await marker(history)).toEqual(opened);
  await page.setViewportSize({ width: 360, height: 790 });
  await page.locator('#reading-size').selectOption('large');
  await page.locator('.v-lang').first().click();
  await page.locator('.file-heading [data-ui=review-next]').click();
  await expect(page.locator('.file-heading h1')).toContainText('DOC-0002');
  await expect(page.locator('#patient-recovery')).toBeVisible();
  expect(await page.evaluate(() => document.documentElement.scrollWidth)).toBeLessThanOrEqual(360);
});

test('患者分区在侧栏与小屏之间移动，资料卡对齐且不重复显示文字状态', async ({ page }) => {
  await page.setViewportSize({ width: 1375, height: 850 });
  await open(page, 'DOC-0006');
  await tab(page, 'data');
  const branch = page.locator('#branch-patients.file-tabs [data-ui=case-tab]');
  await expect(branch).toHaveCount(7);
  await expect(page.locator('.v-exams')).not.toContainText('已有文字');
  const cards = page.locator('.v-exams .v-exam header');
  await expect(cards).toHaveCount(4);
  expect(
    new Set(
      await cards.evaluateAll((els) => els.map((el) => Math.round(el.getBoundingClientRect().bottom))),
    ).size,
  ).toBe(1);
  await page.locator('.rail-toggle').click();
  await expect(page.locator('#main .file-tabs')).toHaveCount(0);
  await expect(page.locator('.v-exams')).toBeVisible();
  await page.locator('.rail-toggle').click();
  await page.setViewportSize({ width: 375, height: 810 });
  await expect(page.locator('#main .file-tabs [aria-pressed=true]')).toHaveAttribute('data-val', 'data');
  await page.setViewportSize({ width: 1320, height: 850 });
  await expect(branch).toHaveCount(7);
  await expect(page.locator('.file-tabs [aria-current=location]')).toHaveAttribute('data-val', 'data');
  await expect(page.locator('#main .file-tabs')).toHaveCount(0);
});
