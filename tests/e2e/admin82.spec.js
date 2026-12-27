import { test, expect, login, navigate, demoState } from './fixtures.js';

test.beforeEach(async ({ page }) => {
  await page.clock.setFixedTime(new Date('2026-12-26T02:00:00Z'));
  await login(page, '900001');
});

test('首页成员待办直达对应分工，电话随访筛选不混入手表异常', async ({ page }) => {
  const member = page.locator('.member-load[data-val=team-lin]');
  const count = (await member.locator('b').innerText()).match(/\d+/)[0];
  await member.click();
  await expect(page).toHaveURL(/#admin-team\/assign$/);
  await expect(page.locator('#admin-search [name=member]')).toHaveValue('team-lin');
  await expect(page.locator('#admin-results [role=status]')).toContainText('共 ' + count + ' 条');
  await expect(page.locator('#admin-results .art-watch').first()).toBeVisible();
  await page.locator('#main [data-ui=team-filter][data-val=calls]').click();
  await expect(page.locator('#admin-results .art-watch')).toHaveCount(0);
  await expect(page.locator('[data-admin-task^="FOLLOW-"]').first()).toBeVisible();
  await page.locator('.rail-main[data-val=team]').click();
  await expect(page.locator('.team-roster')).toBeVisible();
});

async function selectReports(page) {
  await navigate(page, 'admin-patients');
  const tab = page.locator('.file-tabs [data-val=report]');
  await expect(tab).toHaveText('报告');
  await tab.click();
  await expect(tab).toHaveAttribute('aria-pressed', 'true');
  await expect(page.locator('#with-reports, #admin-results .patient-open-hint')).toHaveCount(0);
}

async function expectReportList(page) {
  await expect(page.locator('.patient-list-head b')).toHaveText('共 9 位患者');
  await expect(page.locator('.patient-list-head')).toContainText('报告');
  await expect(page.locator('.file-tabs [data-val=report]')).toHaveAttribute('data-count', '9');
  await expect(page.locator('[data-report-patient]')).toHaveCount(9);
  await expect(page.locator('[data-admin-patient]:not([data-report-patient])')).toHaveCount(0);
}

test('报告只列出已有报告的患者，切换分区保留搜索条件并恢复其他患者', async ({ page }) => {
  await selectReports(page);
  await expectReportList(page);
  const query = page.locator('#admin-search [name=query]');
  await query.fill('DOC-0010');
  await expect(page.locator('[data-admin-patient]')).toHaveCount(0);
  await expect(page.locator('.file-tabs [data-val=report]')).toHaveAttribute('data-count', '0');
  await expect(page.locator('.file-tabs [data-val=data]')).toHaveAttribute('data-count', '1');
  await page.locator('.file-tabs [data-val=followup]').click();
  await expect(query).toHaveValue('DOC-0010');
  await expect(page.locator('.patient-list-head')).toContainText('随访');
  await expect(page.locator('[data-admin-patient=DOC-0010]')).toBeVisible();
  await query.clear();
  await expect(page.locator('.patient-list-head b')).toHaveText('共 24 位患者');
  await page.locator('.file-tabs [data-val=report]').click();
  await expectReportList(page);
});

async function expectReport(page, id) {
  await expect(page).toHaveURL(/#work-patient$/);
  await expect(page.locator('.file-heading h1')).toContainText(id);
  await expect(page.locator('.file-heading')).toContainText('只读');
  await expect(page.locator('#v-report-result')).toBeVisible();
  await expect(page.locator('#main [data-ui=summarize],#main [data-ui=export]')).toHaveCount(0);
}

for (const route of ['admin-reports', 'admin-report']) {
  test(`旧链接 ${route} 打开报告分区，刷新后仍仅显示有报告的患者`, async ({ page }) => {
    await navigate(page, route, 'admin-patients');
    await expect(page.locator('.file-tabs [data-val=report]')).toHaveAttribute('aria-pressed', 'true');
    await expectReportList(page);
    await page.reload();
    await expectReportList(page);
  });
}

test('患者列表预选报告后可搜索、分页与返回，报告正文保持只读', async ({ page }) => {
  const initial = await demoState(page);
  await selectReports(page);
  await expect(
    page.locator('#v-report-result,#professional-patient,#admin-patient,.page-switcher'),
  ).toHaveCount(0);
  const search = page.locator('#admin-search [name=query]');
  await search.fill('无人匹配');
  await expect(page.locator('.patient-list-head b')).toHaveText('共 0 位患者');
  await search.fill('王建国');
  await expect(page.locator('[data-report-patient]')).toHaveCount(1);
  const summary = page.locator('[data-report-patient=DOC-0001] .patient-summary');
  await expect(summary.locator('.report-contents')).toContainText('fMRI');
  await expect(summary).toContainText('第 1 版');
  await expect(summary).toContainText('2026-11-08');
  await page.locator('[data-ui=team-clear]').click();
  await expect(search).toHaveValue('');
  await expectReportList(page);
  await search.fill('DOC-000');
  const size = page.locator('#admin-search [name=size]');
  await size.selectOption('5');
  await page.locator('[data-ui=team-page][data-val=next]').click();
  const first = page.locator('[data-report-patient]').first();
  const id = await first.getAttribute('data-report-patient');
  await first.locator('.admin-file-name').click();
  await expectReport(page, id);
  await page.goBack();
  await expect(page).toHaveURL(/#admin-patients$/);
  await expect(page.locator('.file-tabs [data-val=report]')).toHaveAttribute('aria-pressed', 'true');
  await expect(search).toHaveValue('DOC-000');
  await expect(size).toHaveValue('5');
  await expect(page.locator('#admin-results [role=status]')).toContainText('2 / 2');
  await expect(first).toHaveAttribute('data-report-patient', id);
  await page.goForward();
  await expectReport(page, id);
  await page.reload();
  await expectReport(page, id);
  expect(await demoState(page)).toEqual(initial);
});

test('报告列表进档案定位已保存的资料日期，后续空访视不覆盖旧报告', async ({ page }) => {
  const data = await demoState(page);
  const patientId = 'DOC-0005';
  const saved = data.informationReports.find((r) => r.patientId === patientId);
  const extra = { id: 'VIS-EMPTY-88', patientId, date: '2026-12-24', label: '复查' };
  data.imaging.visits.push(extra);
  await page.evaluate((d) => sessionStorage.setItem('care.demo.records', JSON.stringify(d)), data);
  await page.reload();
  await selectReports(page);
  await page.locator('[data-report-patient=DOC-0005] .admin-file-name').click();
  await expectReport(page, patientId);
  const visit = page.locator('#professional-visit');
  await expect(visit).toHaveValue(saved.visitId);
  await expect(visit.locator('option:checked')).toContainText('有报告');
  await visit.selectOption(extra.id);
  await expect(page.locator('#v-report-result')).toHaveCount(0);
  await expect(page.locator('#main')).toContainText('本次暂无已保存的报告');
  await visit.selectOption(saved.visitId);
  await expectReport(page, patientId);
});

test('患者列表只列最新版本，历史版只展示保存时的行为记录', async ({ page }) => {
  const data = await demoState(page);
  const first = data.informationReports.find((r) => r.patientId === 'DOC-0001');
  const second = structuredClone(first);
  second.id = 'REPORT-0082';
  second.version = 2;
  second.update = { previousReportId: first.id };
  data.informationReports.push(second);
  first.assessmentSnapshot.find((a) => a.type === 'SECONDs').seconds.summary = '首版保存时的行为明细';
  await page.evaluate((d) => sessionStorage.setItem('care.demo.records', JSON.stringify(d)), data);
  await page.reload();
  await selectReports(page);
  const row = page.locator('[data-report-patient=DOC-0001]');
  await expectReportList(page);
  await expect(row).toHaveCount(1);
  await expect(row).toContainText('第 2 版');
  await expect(row).toContainText('历史报告 1 份');
  await row.locator('.admin-file-name').click();
  await expectReport(page, 'DOC-0001');
  const choice = page.locator('#report-edition');
  await expect(choice).toBeEnabled();
  await expect(choice).toHaveValue(second.id);
  await choice.selectOption(first.id);
  await expect(page.locator('.admin-editions')).toContainText('历史版本');
  await expect(page.locator('#v-report-result')).toContainText('首版保存时的行为明细');
  await page.reload();
  await expect(choice).toHaveValue(first.id);
  await choice.selectOption(second.id);
  await expect(page.locator('#v-report-result')).not.toContainText('首版保存时的行为明细');
  await page.goBack();
  await expect(row).toContainText('第 2 版');
});

test('报告按当前筛选跨页看下一位，返回列表定位对应页且不修改业务记录', async ({ page }) => {
  const before = await demoState(page);
  await selectReports(page);
  const search = page.locator('#admin-search [name=query]');
  await search.fill('DOC-00');
  const rows = page.locator('[data-report-patient]');
  const order = await rows.evaluateAll((els) => els.map((el) => el.dataset.reportPatient));
  expect(order).toHaveLength(9);
  const size = page.locator('#admin-search [name=size]');
  await size.selectOption('5');
  await rows.nth(4).locator('.admin-file-name').click();
  expect(
    await page
      .locator('#admin-patient option')
      .evaluateAll((options) => options.map((option) => option.value)),
  ).toEqual(order);
  const next = page.locator('[data-ui=review-next]');
  await expect(page.locator('.file-navigation')).toContainText('5 / ' + order.length);
  await next.click();
  await expectReport(page, order[5]);
  await page.reload();
  await expectReport(page, order[5]);
  await expect(page.locator('.file-navigation')).toContainText('6 / ' + order.length);
  await page.goBack();
  await expect(page.locator('.file-tabs [data-val=report]')).toHaveAttribute('aria-pressed', 'true');
  await expect(search).toHaveValue('DOC-00');
  await expect(size).toHaveValue('5');
  await expect(rows.first()).toHaveAttribute('data-report-patient', order[5]);
  await rows.last().locator('.admin-file-name').click();
  await expect(next).toBeDisabled();
  await page.reload();
  await expect(next).toBeDisabled();
  expect(await demoState(page)).toEqual(before);
});
