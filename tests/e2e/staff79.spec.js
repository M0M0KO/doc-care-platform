import { test, expect, login, navigate, revealAvailable } from './fixtures.js';

const action = (page, op, value) =>
  page.locator('[data-ui="' + op + '"]' + (value ? '[data-val="' + value + '"]' : ''));
const tab = (page, key) => action(page, 'case-tab', key).click();

test('从筛选后的患者行进时间轴，切换七个分区和独立工具时保留同一患者与访视', async ({ page }) => {
  await login(page, 'staff');
  await navigate(page, 'work-patients');
  await page.locator('#v-patient-search').fill('DOC-0003');
  await expect(page.locator('#v-patients .v-task')).toHaveCount(1);
  await expect(page.locator('#branch-work-patients [data-val=timeline]')).toHaveAttribute(
    'data-count',
    '1',
  );
  await action(page, 'timeline-open', 'DOC-0003').click();
  await expect(page.locator('#main h1')).toContainText('DOC-0003');
  await expect(page.locator('#timeline-events')).toBeVisible();
  await tab(page, 'data');
  const visit = page.locator('#professional-visit');
  const original = await visit.inputValue();
  await action(page, 'visit').click();
  await page.locator('#v-visit [name=date]').fill('2026-11-17');
  await page.locator('[form=v-visit]').click();
  await expect(visit).not.toHaveValue(original);
  await visit.selectOption(original);
  await tab(page, 'watch');
  await expect(page.locator('#wearable-panel')).toHaveAttribute('data-patient', 'DOC-0003');
  await expect(page.locator('#wearable-patient')).toHaveCount(0);
  await expect(page.locator('#wearable-visit')).toHaveValue(original);
  for (const [key, selector] of [
    ['care', '#care-desk'],
    ['followup', '#patient-recovery'],
    ['overview', '.file-owner'],
    ['report', '#agent-workspace'],
  ]) {
    await tab(page, key);
    await expect(page.locator('#main h1')).toContainText('DOC-0003');
    await expect(page.locator(selector)).toBeVisible();
  }
  await expect(visit).toHaveValue(original);
  await navigate(page, 'work-reports');
  await expect(page.locator('#professional-patient')).toHaveValue('DOC-0003');
  await page.locator('.rail-main[data-val=work-patients]').click();
  await action(page, 'timeline-open', 'DOC-0003').click();
  await tab(page, 'data');
  await expect(visit).toHaveValue(original);
  await navigate(page, 'work-patients');
  await expect(page.locator('#v-patient-search')).toHaveValue('DOC-0003');
});

test('工作人员在侧栏预览七个分区人数，患者行按分区展示摘要并保留本职操作', async ({ page }) => {
  await page.clock.setFixedTime(new Date('2026-12-26T02:00:00Z'));
  await login(page, 'staff');
  const branch = page.locator('#branch-work-patients');
  const section = (key) => branch.locator(`[data-val="${key}"]`);
  const rows = page.locator('#v-patients article[data-staff-patient]');
  await page.locator('.rail-expand[data-val=work-patients]').click();
  await expect(page).toHaveURL(/#work-today$/);
  const counts = { overview: 24, timeline: 24, care: 9, followup: 24, data: 9, report: 9, watch: 12 };
  await expect(branch.locator('.rail-child')).toHaveCount(7);
  for (const [key, number] of Object.entries(counts)) {
    await expect(section(key)).toHaveAttribute('data-count', String(number));
  }
  await section('report').click();
  await expect(page).toHaveURL(/#work-patients$/);
  await page.reload();
  await expect(section('report')).toHaveAttribute('aria-pressed', 'true');
  await expect(rows).toHaveCount(9);
  const first = rows.first();
  await expect(first.locator('.patient-summary')).toContainText('第 1 版');
  await expect(first.locator('.patient-summary')).toContainText('fMRI');
  await expect(first.locator('.patient-file-name')).toContainText('王建国');
  await expect(first.locator('[data-ui=patient]')).toBeVisible();
  await expect(first.locator('[data-ui=timeline-open]')).toBeVisible();
  await expect(page.locator('#batch-bar, [data-ui=patient-archive], [data-ui=group-edit]')).toHaveCount(
    0,
  );
  await page.locator('#pf-size').selectOption('5');
  await action(page, 'patients-page', '2').click();
  await expect(rows).toHaveCount(4);
  await expect(section('report')).toHaveAttribute('data-count', '9');
  await section('data').click();
  await expect(rows).toHaveCount(4);
  await expect(rows.last()).toHaveAttribute('data-staff-patient', 'DOC-0010');
  await expect(rows.last().locator('.patient-summary')).toContainText('MRI');
  await page.locator('#v-patient-search').fill('DOC-0010');
  await expect(section('report')).toHaveAttribute('data-count', '0');
  await expect(section('data')).toHaveAttribute('data-count', '1');
  await section('report').click();
  await expect(rows).toHaveCount(0);
  await expect(page.locator('#v-patient-search')).toHaveValue('DOC-0010');
  await section('data').click();
  await first.locator('.patient-file-name').click();
  await expect(page).toHaveURL(/#work-patient$/);
  await expect(page.locator('#main h1')).toContainText('DOC-0010');
  await expect(section('data')).toHaveAttribute('aria-pressed', 'true');
  await expect(page.locator('#collection-board')).toBeVisible();
});

test('手机患者列表使用同一套分区计数，筛选后打开档案直达所选分区', async ({ page }) => {
  await page.setViewportSize({ width: 390, height: 820 });
  await login(page, 'staff');
  await navigate(page, 'work-patients');
  const tabs = page.locator('#main .file-tabs');
  await expect(tabs.locator('button[data-count]')).toHaveCount(7);
  await page.locator('#v-patient-search').fill('DOC-0002');
  await page.locator('#pf-task').selectOption('no');
  await expect(tabs.locator('[data-count="0"]')).toHaveCount(7);
  await page.locator('#pf-task').selectOption('');
  await expect(tabs.locator('[data-val=care]')).toHaveAttribute('data-count', '1');
  await tabs.locator('[data-val=care]').click();
  const row = page.locator('#v-patients [data-staff-patient=DOC-0002]');
  await expect(row.locator('.patient-summary')).toContainText('照护记录');
  expect(await page.evaluate(() => document.documentElement.scrollWidth <= innerWidth + 1)).toBe(true);
  await row.locator('[data-ui=patient]').click();
  await expect(page.locator('#main h1')).toContainText('DOC-0002');
  await expect(page.locator('#care-desk')).toBeVisible();
});

test('家属求助的归属、状态和关键词可组合，离开再返回不重置', async ({ page }) => {
  await login(page, 'staff');
  await navigate(page, 'work-requests');
  await action(page, 'task-scope', 'mine').click();
  await action(page, 'filter', 'pending').click();
  const input = page.locator('#v-task-search');
  await input.fill('DOC-0001');
  await expect(page.locator('#v-results article')).toHaveCount(1);
  await action(page, 'task-scope', 'team').click();
  await expect(action(page, 'filter', 'pending')).toHaveAttribute('aria-pressed', 'true');
  await action(page, 'task-scope', 'mine').click();
  await navigate(page, 'work-calls');
  await navigate(page, 'work-requests');
  await expect(action(page, 'task-scope', 'mine')).toHaveAttribute('aria-pressed', 'true');
  await expect(input).toHaveValue('DOC-0001');
  await expect(page.locator('#v-results article')).toHaveCount(1);
  await expect(action(page, 'rail-child', 'pending')).toHaveCount(0);
});

test('志愿者审核与随访列表独立，切回列表保留原日期筛选', async ({ page }) => {
  await login(page, 'volunteer');
  await revealAvailable(page);
  await action(page, 'vol-claim', 'DOC-0001').click();
  await action(page, 'vol-transfer', 'DOC-0001').click();
  await page.locator('#vol-note [name=notes]').fill('已联系家属');
  await page.locator('#vol-note [name=question]').fill('请问复诊时间');
  await page.locator('[form=vol-note]').click();
  await expect(page.locator('#dialog')).toBeHidden();
  await page.locator('.family-profile summary').click();
  await action(page, 'logout').click();
  await expect(page.locator('#account-login')).toBeVisible();
  await login(page, 'staff');
  await navigate(page, 'work-calls');
  const when = page.locator('#call-when');
  await when.selectOption('later');
  await action(page, 'rail-child', 'reviews').click();
  await expect(when).toHaveCount(0);
  await expect(page.locator('#v-count')).toContainText('共 1 条');
  await expect(page.locator('#v-results [data-ui=read-volunteer]')).toBeVisible();
  await action(page, 'rail-child', 'calls').click();
  await expect(when).toHaveValue('later');
});

test('大字手机中英文可切换患者档案的所有分区，无页面横向溢出', async ({ page }) => {
  await page.setViewportSize({ width: 360, height: 780 });
  await login(page, 'staff');
  await page.locator('#reading-size').selectOption('large');
  await navigate(page, 'work-patients');
  await action(page, 'patient', 'DOC-0001').click();
  for (const lang of ['zh', 'en']) {
    if (lang === 'en') await page.locator('.v-lang').click();
    for (const key of ['overview', 'care', 'followup', 'timeline', 'data', 'report', 'watch']) {
      await tab(page, key);
      await expect(action(page, 'case-tab', key)).toHaveAttribute('aria-pressed', 'true');
      expect(
        await page.evaluate(() => document.documentElement.scrollWidth - innerWidth),
        lang + ' ' + key,
      ).toBeLessThanOrEqual(1);
    }
  }
});
