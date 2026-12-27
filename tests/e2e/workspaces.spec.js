import { test, expect, login, navigate, demoState, revealAvailable } from './fixtures.js';

test('家属首页、桌面导航和语言偏好', async ({ page }) => {
  await login(page, 'family');
  await expect(page.locator('.family-rail')).toBeVisible();
  await expect(page.locator('.rail-main[aria-current="page"]')).toHaveAttribute('data-val', 'care-home');
  await page.locator('.rail-main[data-val="my-info"]').click();
  const toggle = page.locator('.rail-toggle');
  await expect(toggle).toHaveAttribute('aria-expanded', 'true');
  await toggle.click();
  await expect(toggle).toHaveAttribute('aria-expanded', 'false');
  await toggle.click();
  await expect(page.locator('.family-rail')).toBeVisible();
  await page.locator('.v-lang').first().click();
  await expect(page.locator('html')).toHaveAttribute('lang', 'en');
  await page.reload();
  await expect(page.locator('html')).toHaveAttribute('lang', 'en');
  await navigate(page, 'work-patients', 'care-home');
  await expect(page.locator('#v-patients')).toHaveCount(0);
});

test('手机端可查看 CRS-R 分项与 SECONDs 行为变化', async ({ page }) => {
  await page.setViewportSize({ width: 390, height: 844 });
  await login(page, 'family');
  await navigate(page, 'my-info');
  await page.locator('[data-ui="brief"][data-val="CRS-R"]').first().click();
  const modal = page.locator('#dialog');
  await expect(modal.locator('[data-crs="total"] .crs-point b')).toHaveText(['7', '8', '7', '9', '10']);
  await expect(modal.locator('.crs-card')).toHaveCount(7);
  await expect(modal).toContainText('运动 2 → 3');
  await modal.locator('.dialog-header button').first().click();
  await page.locator('[data-ui="brief"][data-val="SECONDs"]').first().click();
  await expect(modal.locator('.sec-trend .crs-point b')).toHaveText(['3', '4']);
  await expect(modal.locator('.sec-change').first()).toContainText('视觉追踪');
  await expect(modal).not.toContainText('Index 未填');
  expect(await page.evaluate(() => document.documentElement.scrollWidth)).toBeLessThanOrEqual(390);
});

test('工作人员能按姓名、编号和待办筛选，支持切换每页人数', async ({ page }) => {
  await login(page, 'staff');
  await navigate(page, 'work-patients');
  const patients = page.locator('#v-patients .v-task');
  await page.locator('#pf-size').selectOption('5');
  await expect(patients).toHaveCount(5);
  await page.locator('#pf-size').selectOption('10');
  await expect(patients).toHaveCount(10);
  const search = page.locator('#v-patient-search');
  await search.fill('王建国');
  await expect(patients).toHaveCount(1);
  await expect(patients.first()).toContainText('DOC-0001');
  await search.fill('DOC-0002');
  await expect(patients.first()).toContainText('李秀兰');
  await page.locator('#pf-task').selectOption('no');
  await expect(patients).toHaveCount(0);
  await page.locator('[data-ui="all-patients"]').first().click();
  await expect(search).toHaveValue('');
  await page.locator('#v-patients [data-ui="patient"]').first().click();
  await expect(page).toHaveURL(/#work-patient$/);
  await expect(page.locator('#main')).toContainText('王建国');
  await navigate(page, 'account-settings', 'work-today');
});

test('管理员侧栏保留首页和八个业务入口，从全部患者查看报告，也可新增账号', async ({ page }) => {
  await login(page, '900001');
  const entries = page.locator('.family-rail .rail-main[data-ui="admin-view"]');
  await expect(entries).toHaveCount(9);
  await expect(entries.nth(1)).toHaveAttribute('data-val', 'manage');
  await expect(page.locator('#main [data-ui="admin-view"]')).toHaveCount(0);
  const before = await demoState(page);
  await expect(page.locator('.rail-main[data-val="reports"]')).toHaveCount(0);
  await page.locator('.rail-main[data-val="patients"]').click();
  await page.locator('.file-tabs [data-val=report]').click();
  await page.locator('[data-report-patient=DOC-0001] [data-ui=admin-view]').click();
  await expect(page.locator('.file-heading .v-tag').first()).toContainText('只读');
  await expect(page.locator('#main')).toContainText('综合报告');
  await navigate(page, 'accounts');
  await page.locator('.rail-main[data-val="manage"]').click();
  await expect(page).toHaveURL(/#account-settings$/);
  await page.locator('[data-ui="add-account"]').click();
  const kind = page.locator('#new-account [name="kind"]');
  await expect(kind.locator('option')).toHaveCount(3);
  await kind.selectOption('volunteer');
  await expect(kind).toHaveValue('volunteer');
  expect(await demoState(page)).toEqual(before);
  await page.locator('#new-account [name="alias"]').fill('测试随访员');
  await page.locator('#new-account [name="assigned"][value="DOC-0003"]').check();
  await page.locator('[form="new-account"]').click();
  await expect(page.locator('#dialog')).toContainText('账号已创建');
  const [id, code] = await page.locator('#dialog p b').allTextContents();
  await page.locator('#dialog .dialog-header button').first().click();
  await page.locator('.family-profile summary').click();
  await page.locator('[data-ui="logout"]').click();
  await page.locator('#account-login [name="account"]').fill(id);
  await page.locator('#account-login [name="code"]').fill(code);
  await page.locator('[form="account-login"]').click();
  await expect(page).toHaveURL(/#volunteer-calls$/);
  const calls = page.locator('#main [data-ui="vol-claim"]');
  await expect(calls).toHaveCount(1);
  await expect(calls).toHaveAttribute('data-val', 'DOC-0003');
});

test('志愿者仅看到被分配的编号，随访记录在刷新后仍可见', async ({ page }) => {
  await login(page, 'volunteer');
  const claims = page.locator('#main [data-ui="vol-claim"]');
  const notes = page.locator('#main [data-ui="vol-note"]');
  await expect(claims).toHaveCount(1);
  await expect(claims).toHaveAttribute('data-val', 'DOC-0001');
  await expect(notes).toHaveCount(1);
  await expect(notes).toHaveAttribute('data-val', 'DOC-0002');
  await expect(page.locator('#main')).not.toContainText('王建国');
  await navigate(page, 'work-reports', 'volunteer-calls');
  await revealAvailable(page);
  await claims.click();
  await page.locator('[data-ui=vol-note][data-val=DOC-0001]').click();
  await page.locator('#vol-note .v-choice').first().click();
  await page.locator('#vol-note [name="notes"]').fill('虚构随访记录');
  await page.locator('[form="vol-note"]').click();
  await expect(page.locator('#dialog')).not.toBeVisible();
  await page.reload();
  await page.locator('[data-ui="vol-section"][data-val="history"]').click();
  await expect(page.locator('#main')).toContainText('虚构随访记录');
  const records = await page.evaluate(() =>
    JSON.parse(sessionStorage.getItem('care.volunteer.calls.v1')),
  );
  expect(records).toHaveLength(1);
  expect(records[0].result).toBe('contacted');
});
