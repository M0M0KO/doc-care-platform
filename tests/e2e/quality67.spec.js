import { test, expect, login, navigate, demoState } from './fixtures.js';
const metric = (page, key) => page.locator('#quality67 [data-quality-metric="' + key + '"]');

test('管理员按最新状态展开质量名单，科研阶段仅显示编号，只读查看不改变业务数据', async ({ page }) => {
  await page.clock.setFixedTime(new Date('2026-12-26T02:00:00Z'));
  await login(page, '900001');
  const data = await demoState(page);
  const p = data.patients[0];
  p.phasePlan = {
    id: 'p',
    revision: 1,
    owner: 'team-lin',
    anchor: 'enrolled',
    base: p.enrolled,
    window: 3,
    periods: ['month1', 'month3'],
  };
  data.personalCarePlans.push({
    id: 'fixture',
    patientId: p.id,
    date: '2026-12-26',
    time: '09:00',
    title: '准备记录',
    feedback: [{ id: 'f', at: '2026-12-26T09:00', text: '家属隐私原文' }],
  });
  await page.evaluate((d) => sessionStorage.setItem('care.demo.records', JSON.stringify(d)), data);
  await page.reload();
  await navigate(page, 'admin-stats/current');
  const dash = page.locator('#quality67');
  await expect(dash).toContainText('待跟进清单');
  await expect(dash).not.toContainText('上方报表');
  await expect(page.locator('#work-stats,[data-ui=stats-period],[data-ui=stats-export]')).toHaveCount(0);
  await expect(dash.locator('[data-quality-panel]')).toHaveCount(4);
  await expect(dash).not.toContainText('家属隐私原文');
  await expect(dash.locator('[data-ui*=export],[data-ui*=research]')).toHaveCount(0);
  const month = metric(page, 'month1');
  await month.locator('summary').click();
  const other = month.locator('li').filter({ hasText: 'DOC-0001' });
  await expect(other).toBeVisible();
  await expect(other).toContainText('DOC-0001');
  await expect(other).not.toContainText('王建国');
  await expect(other).toContainText('逾期未确认');
  await expect(metric(page, 'month3')).toContainText('0 / 1');
  await navigate(page, 'admin-stats');
  await page.locator('[data-ui="stats-period"][data-val="1"]').click();
  await expect(dash).toHaveCount(0);
  await navigate(page, 'admin-stats/current');
  await month.locator('summary').click();
  await expect(other).toContainText('逾期未确认');
  const feedback = metric(page, 'feedback');
  await feedback.locator('summary').click();
  await expect(feedback).toContainText('DOC-0001');
  await feedback.locator('[data-ui="admin-view"][data-val="file:DOC-0001"]').click();
  await expect(page).toHaveURL(/#work-patient$/);
  await expect(page.locator('.v-review')).toContainText('只读');
  await expect(page.locator('#care-decisions [data-ui=care-decision]')).toHaveCount(0);
  await expect(dash).toHaveCount(0);
});

test('窄屏英文展开有效心率记录和各阶段分母，首选语言不影响覆盖率', async ({ page }) => {
  await page.clock.setFixedTime(new Date('2026-12-26T02:00:00Z'));
  await page.setViewportSize({ width: 360, height: 812 });
  await login(page, '900001');
  await navigate(page, 'admin-stats/current');
  const heart = metric(page, 'heart');
  const rate = await heart.locator('strong').textContent();
  await page.locator('[data-ui="language"]').first().click();
  await expect(heart).toContainText('Heart rate coverage');
  await expect(heart.locator('strong')).toHaveText(rate);
  await heart.locator('summary').click();
  await expect(heart.locator('li').first()).toBeVisible();
  await expect(heart.locator('li').first()).toContainText('min');
  for (const el of await page
    .locator('#quality67 details:not([data-quality-metric=heart]) > summary')
    .all())
    await el.click();
  expect(await page.evaluate(() => document.documentElement.scrollWidth <= innerWidth + 1)).toBeTruthy();
});

test('管理指标和名单不进入工作人员、家属或志愿者页面', async ({ page }) => {
  for (const [role, start] of [
    ['staff', 'work-today'],
    ['family', 'care-home'],
    ['volunteer', 'volunteer-calls'],
  ]) {
    await login(page, role);
    await navigate(page, 'admin-stats', start);
    await expect(page.locator('#quality67,[data-quality-metric]')).toHaveCount(0);
    await navigate(page, 'admin-stats/current', start);
    await expect(page.locator('#quality67,[data-quality-metric]')).toHaveCount(0);
    await navigate(page, 'admin-stats/workload', start);
    await expect(page.locator('#work-stats')).toHaveCount(0);
    if (role === 'staff') {
      await page.locator('.rail-expand[data-val=work-history]').click();
      await page.locator('.rail-child[data-val=stats]').click();
      await expect(page.locator('#work-stats')).toBeVisible();
      await expect(page.locator('#quality67')).toHaveCount(0);
    }
    await page.evaluate(() => sessionStorage.clear());
  }
});
