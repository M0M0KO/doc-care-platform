import { test, expect, login } from './fixtures.js';

const nav = (page) => page.locator('.family-rail nav');
const main = (page, key) => nav(page).locator(`button.rail-main[data-val="${key}"]`);
const arrow = (page, key) => nav(page).locator(`.rail-expand[data-val="${key}"]`);
const child = (page, key) => nav(page).locator(`.rail-child[data-val="${key}"]`);

async function expectBranch(page, key) {
  await expect(nav(page).locator('.rail-expand[aria-expanded=true]')).toHaveCount(1);
  await expect(arrow(page, key)).toHaveAttribute('aria-expanded', 'true');
}

async function expectPage(page, route, parent = route) {
  await expect(page).toHaveURL(new RegExp('#' + route + '$'));
  await expect(nav(page).locator('.rail-main[aria-current=page]')).toHaveAttribute('data-val', parent);
  await expectBranch(page, parent);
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
    ['work-history', 'stats', 'details.work-stats'],
  ]) {
    await arrow(page, parent).click();
    await child(page, key).click();
    if (key === 'monitor') {
      await expect(page).toHaveURL(/#work-watch$/);
      await expect(main(page, parent)).toHaveAttribute('aria-current', 'page');
      await expect(page.locator('#main [data-ui=filter][data-val=monitor]')).toHaveAttribute(
        'aria-pressed',
        'true',
      );
    } else await expectPage(page, parent);
    await expect(page.locator(target)).toBeInViewport();
    if (key !== 'monitor') await expect(page.locator(target)).toHaveJSProperty('open', true);
  }
});

test('今日待办仅在列表切换归属，侧栏数量与当前列表一致', async ({ page }) => {
  await login(page, 'staff');
  await expectPage(page, 'work-today');
  await expect(nav(page).locator('.rail-main')).toHaveCount(8);
  await main(page, 'work-history').click();
  await expect(main(page, 'work-history')).toHaveAttribute('aria-current', 'page');
  await arrow(page, 'work-today').click();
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
  await child(page, 'schedule').click();
  await expect(page).toHaveURL(/#work-today$/);
  const patient = page.locator('#schedule-form select[name=patient]');
  await expect(patient).toBeVisible();
  await expect(patient).toHaveValue('');
  await page.locator('#dialog .dialog-header button').first().click();
  await child(page, 'calendar').click();
  await expectPage(page, 'work-calls');
  await expect(page.locator('#call-calendar')).toHaveJSProperty('open', true);
  await expect(page.locator('#call-month')).toBeVisible();
  await main(page, 'work-requests').click();
  await expect(main(page, 'work-requests')).toHaveAttribute('aria-current', 'page');
  await arrow(page, 'work-calls').click();
  await child(page, 'reviews').click();
  await expectPage(page, 'work-calls');
  await expect(page.locator('#main [data-ui=filter][data-val=checks]')).toHaveAttribute(
    'aria-pressed',
    'true',
  );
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
  await arrow(page, 'work-patients').click();
  await child(page, 'timeline').click();
  await expectPage(page, 'work-patient', 'work-patients');
  await expect(page.locator('#main h1')).toContainText('DOC-0003');
  await expect(page.locator('#main [data-ui=case-tab][data-val=timeline]')).toHaveAttribute(
    'aria-pressed',
    'true',
  );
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
  await expect(page.locator('#family-history')).toBeInViewport();
  await child(page, 'checklist').click();
  await expect(page.locator('#care-checklist')).toBeInViewport();
  await arrow(page, 'care-assistant').click();
  await child(page, 'learning').click();
  await expectPage(page, 'care-learning', 'care-assistant');
  await arrow(page, 'care-help').click();
  await child(page, 'inbox').click();
  await expectPage(page, 'care-help');
  await expect(page.locator('#family-inbox')).toBeInViewport();
  await arrow(page, 'care-home').click();
  await child(page, 'journey').click();
  await expectPage(page, 'care-home');
  await expect(page.locator('#family-history')).toBeInViewport();
});

test('管理员从首页跨页新建账号、筛选未分配任务并进入只读预览', async ({ page }) => {
  await page.setViewportSize({ width: 1366, height: 768 });
  await login(page, '900001');
  await expect(main(page, 'home')).toHaveAttribute('aria-current', 'page');
  await expect(child(page, 'api')).toHaveCount(0);
  await expect(nav(page).locator('.rail-main')).toHaveCount(10);
  await expect(arrow(page, 'manage')).toHaveCount(0);
  await main(page, 'manage').click();
  await expect(page.locator('#main .account-filters')).toBeVisible();
  await page.locator('#main [data-ui=add-account]').click();
  await expect(page.locator('#new-account')).toBeVisible();
  await page.locator('#dialog .dialog-header button').first().click();
  await arrow(page, 'team').click();
  await child(page, 'assign').click();
  await expectPage(page, 'admin-team', 'team');
  await page.locator('#main [data-ui=team-filter][data-val=none]').click();
  await expect(page.locator('#main [data-ui=team-filter][data-val=none]')).toHaveAttribute(
    'aria-pressed',
    'true',
  );
  await page.locator('.v-lang').click();
  await expect(main(page, 'team')).toContainText('Team');
  await expect(main(page, 'staff')).toHaveCount(0);
  await expect(main(page, 'reports')).toContainText('Read only');
  await main(page, 'home').click();
  await page.locator('[data-ui=role-demo]').click();
  await page.locator('#dialog [data-ui=admin-view][data-val=staff]').click();
  await expect(page.locator('.v-review')).toBeVisible();
  await expect(page.locator('.staff-nav')).toHaveCount(0);
  await expect(page.locator('.family-rail')).toHaveCount(1);
  await expect(child(page, 'schedule')).toHaveCount(0);
  await main(page, 'manage').click();
  await expect(main(page, 'manage')).toHaveAttribute('aria-current', 'page');
  await page.locator('#main [data-ui=account-filter][data-val=volunteer]').click();
  await expect(page.locator('#main [data-ui=account-filter][data-val=volunteer]')).toHaveAttribute(
    'aria-pressed',
    'true',
  );
  await expect(child(page, 'volunteers')).toHaveCount(0);
});
