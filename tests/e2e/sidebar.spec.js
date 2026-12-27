import { test, expect, login, navigate } from './fixtures.js';

const nav = (page) => page.locator('.family-rail nav');
const main = (page, key) => nav(page).locator(`button.rail-main[data-val="${key}"]`);
const arrow = (page, key) => nav(page).locator(`.rail-expand[data-val="${key}"]`);
const child = (page, key) => nav(page).locator(`.rail-child[data-val="${key}"]`);

async function expectBranch(page, key) {
  await expect(nav(page).locator('.rail-expand[aria-expanded=true]')).toHaveCount(1);
  await expect(arrow(page, key)).toHaveAttribute('aria-expanded', 'true');
}

async function expectPage(page, route, parent = route.split('/')[0]) {
  await expect(page).toHaveURL(new RegExp('#' + route + '$'));
  await expect(nav(page).locator('.rail-main[aria-current=page]')).toHaveAttribute('data-val', parent);
  if (['work-today', 'work-requests'].includes(parent)) {
    await expect(arrow(page, parent)).toHaveCount(0);
  } else {
    await expectBranch(page, parent);
    await expect(nav(page).locator('.rail-child[aria-current=location]')).toHaveCount(1);
  }
  await expect(page.locator('#main .page-switcher')).toHaveCount(0);
}

test('桌面菜单使用对应页面的插图，常用中文标题和角标在窄桌面上保持单行', async ({ page }) => {
  await page.setViewportSize({ width: 1100, height: 768 });
  await login(page, 'staff');
  await expect(main(page, 'work-calls').locator('.art-call')).toBeVisible();
  await expect(main(page, 'work-reports').locator('.art-report')).toBeVisible();
  await expect(main(page, 'work-today')).toHaveAttribute('data-count', /\d+/);
  const wrapped = await nav(page)
    .locator('.rail-main > span:last-child')
    .evaluateAll((labels) =>
      labels
        .filter((label) => label.offsetHeight > parseFloat(getComputedStyle(label).lineHeight) + 1)
        .map((label) => label.innerText),
    );
  expect(wrapped).toEqual([]);
  await expect(page.locator('.rail-toggle')).toBeInViewport();
});

test('从不同页面直接进入采集、报告工作台、设备和工作统计，无需先展开页内按钮', async ({ page }) => {
  await login(page, 'staff');
  await expect(child(page, 'ask')).toHaveCount(0);
  for (const [parent, key, target] of [
    ['work-records', 'collection', '#collection-board'],
    ['work-reports', 'agents', '#agent-workspace'],
    ['work-watch', 'monitor', '#wearable-panel'],
    ['work-history', 'stats', '#work-stats'],
  ]) {
    await arrow(page, parent).click();
    await child(page, key).click();
    await expectPage(page, parent + '/' + key);
    await expect(child(page, key)).toHaveAttribute('aria-current', 'location');
    await expect(page.locator(target)).toBeVisible();
    await expect(page.locator('#v-results')).toHaveCount(0);
  }
});

test('今日待办仅在列表切换归属，侧栏数量与当前列表一致', async ({ page }) => {
  await login(page, 'staff');
  await expectPage(page, 'work-today');
  await expect(nav(page).locator('.rail-main')).toHaveCount(8);
  await main(page, 'work-history').click();
  await expect(main(page, 'work-history')).toHaveAttribute('aria-current', 'page');
  await expect(arrow(page, 'work-today')).toHaveCount(0);
  await expect(page).toHaveURL(/#work-history$/);
  await main(page, 'work-today').click();
  for (const scope of ['mine', 'unassigned', 'team']) {
    await expect(child(page, scope)).toHaveCount(0);
    const selected = page.locator(`#main [data-ui="task-scope"][data-val="${scope}"]`);
    await selected.click();
    await expectPage(page, 'work-today');
    await expect(selected).toHaveAttribute('aria-pressed', 'true');
    const count = await selected.locator('b').innerText();
    await expect(main(page, 'work-today')).toHaveAttribute('data-count', count);
  }
});

test('随访可直接安排、展开日历或跨页进入志愿者审核', async ({ page }) => {
  await login(page, 'staff');
  await arrow(page, 'work-calls').click();
  await expectBranch(page, 'work-calls');
  await expect(child(page, 'schedule')).toHaveCount(0);
  await child(page, 'calls').click();
  await expectPage(page, 'work-calls');
  await page.locator('#main [data-ui=schedule]').first().click();
  const patient = page.locator('#schedule-form select[name=patient]');
  await expect(patient).toBeVisible();
  await expect(patient).toHaveValue('');
  await page.locator('#dialog .dialog-header button').first().click();
  await child(page, 'calendar').click();
  await expectPage(page, 'work-calls/calendar');
  await expect(page.locator('#v-results')).toHaveCount(0);
  await expect(page.locator('#call-month')).toBeVisible();
  await main(page, 'work-requests').click();
  await expect(main(page, 'work-requests')).toHaveAttribute('aria-current', 'page');
  await arrow(page, 'work-calls').click();
  await child(page, 'reviews').click();
  await expectPage(page, 'work-calls/reviews');
  await expect(page.locator('#call-calendar, #main [data-ui=filter][data-val=checks]')).toHaveCount(0);
  await expect(page.locator('#v-results')).toBeVisible();
  await page.reload();
  await expectPage(page, 'work-calls/reviews');
  await page.goBack();
  await expectPage(page, 'work-requests');
});

test('导入、分析和时间轴沿用所选患者，子页高亮对应的主入口', async ({ page }) => {
  await login(page, 'staff');
  await main(page, 'work-records').click();
  await expectPage(page, 'work-records');
  const patient = page.locator('#professional-patient');
  const visit = page.locator('#professional-visit');
  await patient.selectOption('DOC-0003');
  const selectedVisit = await visit.inputValue();
  await child(page, 'import').click();
  await expectPage(page, 'work-database', 'work-records');
  await expect(patient).toHaveValue('DOC-0003');
  await expect(visit).toHaveValue(selectedVisit);
  await arrow(page, 'work-reports').click();
  await child(page, 'analysis').click();
  await expectPage(page, 'work-integrations', 'work-reports');
  await expect(patient).toHaveValue('DOC-0003');
  await expect(visit).toHaveValue(selectedVisit);
  await expect(arrow(page, 'work-patients')).toHaveAttribute('aria-expanded', 'false');
  await main(page, 'work-patients').click();
  await expectPage(page, 'work-patients');
  await page.locator('#v-patient-search').fill('DOC-0003');
  await page.locator('#v-patients [data-ui=timeline-open][data-val="DOC-0003"]').click();
  await expectPage(page, 'work-patient', 'work-patients');
  await expect(page.locator('#main h1')).toContainText('DOC-0003');
  await expect(
    page.locator('#branch-work-patients [data-ui=case-tab][data-val=timeline]'),
  ).toHaveAttribute('aria-pressed', 'true');
});

test('家属切换分支和折叠侧栏时保留当前页面与未保存记录', async ({ page }) => {
  await login(page, 'family');
  await expectPage(page, 'care-home');
  await expect(page.locator('.family-rail')).toHaveCount(1);
  await expect(page.locator('.rail-styles')).toHaveCount(0);
  await expect(main(page, 'care-help').locator('span:last-child')).toHaveJSProperty(
    'offsetHeight',
    await main(page, 'care-note')
      .locator('span:last-child')
      .evaluate((el) => el.offsetHeight),
  );
  await main(page, 'care-note').click();
  const detail = page.locator('#v-daily [name=detail]');
  await detail.fill('今天上午有一次睁眼');
  await arrow(page, 'care-home').click();
  await expectBranch(page, 'care-home');
  await expect(child(page, 'checklist')).toBeVisible();
  await arrow(page, 'care-help').click();
  await expectBranch(page, 'care-help');
  await expect(arrow(page, 'care-home')).toHaveAttribute('aria-expanded', 'false');
  await expect(child(page, 'checklist')).toBeHidden();
  await expect(child(page, 'inbox')).toBeVisible();
  await arrow(page, 'care-help').click();
  await expect(arrow(page, 'care-help')).toHaveAttribute('aria-expanded', 'false');
  await expect(child(page, 'inbox')).toBeHidden();
  await expect(page).toHaveURL(/#care-note$/);
  await expect(main(page, 'care-note')).toHaveAttribute('aria-current', 'page');
  await expect(detail).toHaveValue('今天上午有一次睁眼');
  await page.locator('.rail-toggle').click();
  await expect(page.locator('.family-rail')).toBeHidden();
  await page.locator('.rail-toggle').click();
  await expect(nav(page)).toBeVisible();
  await expect(detail).toHaveValue('今天上午有一次睁眼');
});

test('家属从首页定位清单与照护历程，并跨页打开知识和消息中心', async ({ page }) => {
  await login(page, 'family');
  await child(page, 'journey').click();
  await expectPage(page, 'care-home/journey');
  await expect(page.locator('#family-history')).toBeVisible();
  await expect(page.locator('#care-checklist, #care-summary')).toHaveCount(0);
  await child(page, 'checklist').click();
  await expectPage(page, 'care-home/checklist');
  await expect(page.locator('#care-checklist')).toBeVisible();
  await expect(page.locator('#family-history, #care-summary')).toHaveCount(0);
  await arrow(page, 'care-assistant').click();
  await child(page, 'learning').click();
  await expectPage(page, 'care-learning', 'care-assistant');
  await arrow(page, 'care-help').click();
  await child(page, 'inbox').click();
  await expectPage(page, 'care-help');
  await expect(page.locator('#family-inbox')).toBeInViewport();
  await arrow(page, 'care-home').click();
  await child(page, 'journey').click();
  await expectPage(page, 'care-home/journey');
  await expect(page.locator('#family-history')).toBeVisible();
});

test('管理员从首页跨页新建账号、筛选未分配任务并进入只读预览', async ({ page }) => {
  await page.setViewportSize({ width: 1366, height: 768 });
  await login(page, '900001');
  await expect(main(page, 'home')).toHaveAttribute('aria-current', 'page');
  await expect(child(page, 'api')).toHaveText('模型与 API Key');
  await expect(child(page, 'api')).toBeHidden();
  await expect(nav(page).locator('.rail-main')).toHaveCount(9);
  await expect(arrow(page, 'manage')).toHaveAttribute('aria-expanded', 'false');
  await main(page, 'manage').click();
  await expectBranch(page, 'manage');
  await expect(page.locator('#main .account-filters')).toBeHidden();
  await page.locator('#main [data-ui=add-account]').click();
  await expect(page.locator('#new-account')).toBeVisible();
  await page.locator('#dialog .dialog-header button').first().click();
  await arrow(page, 'team').click();
  await child(page, 'assign').click();
  await expectPage(page, 'admin-team/assign', 'team');
  await page.locator('#main [data-ui=team-filter][data-val=none]').click();
  await expect(page.locator('#main [data-ui=team-filter][data-val=none]')).toHaveAttribute(
    'aria-pressed',
    'true',
  );
  await page.locator('.v-lang').click();
  await expect(main(page, 'team')).toContainText('Team');
  await expect(main(page, 'staff')).toHaveCount(0);
  await expect(main(page, 'reports')).toHaveCount(0);
  await navigate(page, 'work-today');
  await expect(page.locator('.v-review')).toBeVisible();
  await expect(page.locator('.staff-nav')).toHaveCount(0);
  await expect(page.locator('.family-rail')).toHaveCount(1);
  await expect(child(page, 'schedule')).toHaveCount(0);
  await main(page, 'manage').click();
  await expect(main(page, 'manage')).toHaveAttribute('aria-current', 'page');
  const volunteers = nav(page).locator('#branch-manage .rail-child[data-val=volunteer]');
  await volunteers.click();
  await expect(volunteers).toHaveAttribute('aria-current', 'location');
  await expect(page.locator('.admin-accounts [data-ui=volAssign]')).toBeVisible();
  await expect(child(page, 'volunteers')).toHaveCount(0);
});

test('收起导航或切换屏幕宽度时只保留一套分区入口，并保留当前页面', async ({ page }) => {
  await login(page, 'staff');
  await main(page, 'work-calls').click();
  await child(page, 'calendar').click();
  await expect(page.locator('#call-calendar')).toBeVisible();
  await expect(page.locator('#v-results')).toHaveCount(0);
  const switcher = page.locator('#main .page-switcher');
  await page.locator('.rail-toggle').click();
  await expect(switcher).toHaveCount(0);
  await expect(page.locator('#call-calendar')).toBeVisible();
  await page.locator('.rail-toggle').click();
  await child(page, 'reviews').click();
  await expect(page.locator('#v-results')).toBeVisible();
  await expect(page.locator('#call-calendar, #call-when')).toHaveCount(0);
  await page.reload();
  await expectPage(page, 'work-calls/reviews');
  await page.setViewportSize({ width: 390, height: 800 });
  await expect(switcher.locator('[aria-current=page]')).toHaveAttribute('data-val', 'reviews');
  await switcher.locator('[data-val=calls]').click();
  await expect(page.locator('#call-when')).toBeVisible();
  await page.setViewportSize({ width: 1290, height: 800 });
  await expectPage(page, 'work-calls');
  await navigate(page, 'work-reports/ask', 'work-reports');
  await expect(child(page, 'reports')).toHaveAttribute('aria-current', 'location');
});

test('家属手机清单、历程和概览独立展示，保留唯一的返回概览入口', async ({ page }) => {
  await page.setViewportSize({ width: 375, height: 800 });
  await login(page, 'family');
  const switcher = page.locator('#main .page-switcher');
  await expect(page.locator('#care-summary')).toBeVisible();
  await switcher.locator('[data-val=checklist]').click();
  await expect(page.locator('#care-checklist')).toBeVisible();
  await expect(page.locator('#care-summary, .family-nav [data-val=care-home]')).toHaveCount(0);
  await switcher.locator('[data-val=journey]').click();
  await expect(page).toHaveURL(/#care-home\/journey$/);
  await expect(page.locator('#care-summary, #care-checklist')).toHaveCount(0);
  await switcher.locator('[data-val=today]').click();
  await expect(page.locator('#care-summary')).toBeVisible();
});

test('非演示管理员只读查看家属与工作分区，个人统计和患者问答不开放', async ({ page }) => {
  // Browser-only account fixture, separate from the role-switching demo.
  await page.goto('./');
  await page.locator('#account-login [name=account]').fill('485192');
  await page.locator('#account-login [name=code]').fill('729406');
  await page.locator('[form=account-login]').click();
  await expect(page.locator('[data-ui=role-demo]')).toHaveAccessibleName('只读查看');
  await page.locator('[data-ui=role-demo]').click();
  await page.locator('#demo-identity').selectOption('family');
  await expect(page.locator('#dialog [data-ui=try-role]')).toHaveCount(0);
  await page.locator('#demo-actions [data-ui=admin-view]').click();
  await expect(page.locator('.v-review')).toContainText('家属视图');
  await page.locator('#admin-patient').selectOption('DOC-0004');
  await expect(page.locator('#admin-patient')).toHaveValue('DOC-0004');
  await page.locator('.v-review [data-val=home]').click();
  await page.locator('[data-ui=role-demo]').click();
  await expect(page.locator('#dialog [data-ui=try-role]')).toHaveCount(0);
  await page.locator('#dialog [data-ui=admin-view][data-val=staff]').click();
  await page.locator('#review-section').selectOption('work-calls');
  await page.locator('.page-switcher [data-val=calendar]').click();
  await expect(page.locator('#call-calendar')).toBeVisible();
  await navigate(page, 'work-history/stats', 'work-history');
  await expect(page.locator('#work-stats, #main .page-switcher')).toHaveCount(0);
  await navigate(page, 'work-reports/ask', 'work-reports');
  await expect(page.locator('#staff-task, .page-switcher [data-val=ask]')).toHaveCount(0);
  await navigate(page, 'work-watch/monitor');
  await page.locator('#admin-patient').selectOption('DOC-0002');
  await expect(page.locator('#admin-patient')).toHaveValue('DOC-0002');
  await expect(page).toHaveURL(/#work-watch\/monitor$/);
});
