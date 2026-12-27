import { test, expect, login, navigate, demoState } from './fixtures.js';

const sections = [
  ['work-today', '今日待办'],
  ['work-patients', '患者管理'],
  ['work-calls', '电话随访'],
  ['work-requests', '家属求助'],
  ['work-watch', '手表监测'],
  ['work-records', '资料管理'],
  ['work-reports', '综合报告'],
  ['work-history', '已处理记录'],
];
const task = (page, id) => page.locator('#v-results .v-task').filter({ hasText: id });
const choose = (page, category) => page.locator(`[data-ui="filter"][data-val="${category}"]`).click();
const submit = (page, form) => page.locator(`button[form="${form}"]`).click();

// One patient can have an earlier volunteer call and a separate staff action.
async function handledTask(page, id, title) {
  await page.locator('#v-task-search').fill(id);
  return task(page, id).filter({ has: page.getByRole('heading', { name: title, exact: true }) });
}

async function checkWidth(page) {
  const width = await page.evaluate(() => document.documentElement.scrollWidth);
  expect(width, page.url()).toBeLessThanOrEqual(page.viewportSize().width);
}

test('桌面侧栏和手机工作菜单均有八个入口，切换页面只高亮当前项', async ({ page }) => {
  await login(page, 'staff');
  const menu = page.locator('.staff-nav');
  const toggle = page.locator('.staff-menu-toggle');
  await expect(menu.locator('.rail-main')).toHaveText(sections.map(([, title]) => title));
  await expect(page.locator('[data-val="work-settings"]')).toHaveCount(0);
  await page.setViewportSize({ width: 1366, height: 768 });
  await expect(menu.locator('.rail-main').last()).toBeInViewport({ ratio: 0.99 });
  await expect(page.locator('.rail-toggle')).toBeInViewport();
  await page.locator('.rail-toggle').click();
  await expect(menu).toBeHidden();
  await page.locator('.rail-toggle').click();
  for (const width of [1366, 390]) {
    await page.setViewportSize({ width, height: 800 });
    for (const [key, title] of sections) {
      if (width < 1100) await toggle.click();
      await menu.locator(`.rail-main[data-val="${key}"]`).click();
      await expect(page).toHaveURL(new RegExp('#' + key + '$'));
      await expect(page.locator('#main h1').first()).toHaveText(title);
      await expect(menu.locator('[aria-current="page"]')).toHaveText(title);
      if (width < 1100) await expect(menu).toBeHidden();
      await checkWidth(page);
    }
  }
  await page.locator('.v-lang').click();
  for (const [key] of sections) {
    await navigate(page, key);
    await checkWidth(page);
  }
  for (const blocked of ['work-settings', 'work-agent-structure', 'admin-assistants', 'admin-settings'])
    await navigate(page, blocked, 'work-today');
  await expect(page.locator('#admin-rules')).toHaveCount(0);
});

test('电话未接通仍在待办，已核对的通话只记一次，跨页筛选相互独立', async ({ page }) => {
  await login(page, 'staff');
  await navigate(page, 'work-calls');
  await choose(page, 'regular');
  await page.locator('#task-size').selectOption('5');
  await expect(page.locator('#v-results .v-task')).toHaveCount(5);
  await page.locator('[data-ui="tasks-page"][data-val="2"]').click();
  await expect(task(page, 'DOC-0006')).toBeVisible();
  await page.locator('#v-task-search').fill('王建国');
  const row = task(page, 'DOC-0001');
  const call = async (status, note) => {
    await row.locator('[data-ui="follow"]').click();
    await page.locator(`#followup-form label:has([value="${status}"])`).click();
    await page.locator('#followup-form [name="notes"]').fill(note);
    if (status !== 'contacted') await page.locator('#followup-form [data-val="hour"]').click();
    await submit(page, 'followup-form');
  };
  await call('unreachable', '演示未接通');
  await expect(row).toContainText('上次未接通');
  await call('incomplete', '演示需要补资料');
  await expect(row).toContainText('待补资料');
  await expect(row).not.toContainText('上次未接通');
  await navigate(page, 'work-history');
  await expect(page.locator('#v-task-search')).toHaveValue('');
  const completed = await handledTask(page, 'DOC-0001', '电话随访已完成');
  await expect(completed).toHaveCount(0);
  await expect(row).toHaveCount(1);
  await expect(row).toContainText('已审核志愿者随访');
  await navigate(page, 'work-calls');
  await expect(page.locator('#v-task-search')).toHaveValue('王建国');
  await call('contacted', '演示已完成电话随访');
  await expect(row).toHaveCount(0);
  await navigate(page, 'work-today');
  await expect(page.locator('[data-val="FOLLOW-DOC-0001"]')).toHaveCount(0);
  await navigate(page, 'work-history');
  await page.reload();
  await page.locator('#v-task-search').fill('DOC-0001');
  await expect(row).toHaveCount(2);
  await expect(completed).toHaveCount(1);
  await expect(completed).toContainText('演示已完成电话随访');
  await completed.locator('[data-ui="patient"]').click();
  await expect(page).toHaveURL(/#work-patient$/);
  await page.locator('[data-ui=case-tab][data-val=followup]').click();
  await expect(page.locator('#main')).toContainText('演示未接通');
});

test('求助回复可跟进、办结、归档，家属看到同一份进度', async ({ page }) => {
  await login(page, 'staff');
  await navigate(page, 'work-requests');
  const row = task(page, 'DOC-0001');
  const reply = async (status, note) => {
    await row.locator('[data-ui="service"]').click();
    await page.locator('#service-request-form [name="operator"]').fill('演示人员');
    await page.locator('#service-request-form [name="status"]').selectOption(status);
    await page.locator('#service-request-form [name="notes"]').fill(note);
    await submit(page, 'service-request-form');
  };
  await choose(page, 'pending');
  await reply('已联系', '已收到分项对照问题');
  await expect(row).toHaveCount(0);
  await choose(page, 'progress');
  await expect(row).toContainText('已联系');
  await reply('已完成', '可以打开评分变化查看分项');
  await expect(row).toHaveCount(0);
  await navigate(page, 'work-history');
  const request = await handledTask(page, 'DOC-0001', '请帮我看报告');
  await expect(request).toHaveCount(1);
  await request.locator('summary').click();
  await expect(request).toContainText('已收到分项对照问题');
  await expect(request).toContainText('可以打开评分变化查看分项');
  await page.locator('.family-profile summary').click();
  await page.locator('[data-ui="logout"]').click();
  await page.waitForURL(/#login$/);
  await login(page, 'family');
  await navigate(page, 'care-help');
  const replies = page.locator('.family-reply');
  await expect(replies).toHaveCount(2);
  await expect(replies.filter({ hasText: '已完成' })).toContainText('可以打开评分变化查看分项');
});

test('佩戴登记产生同一条手表待办，从随访核实后跨页归档', async ({ page }) => {
  await login(page, 'staff');
  await navigate(page, 'work-watch');
  await page.locator('#main [data-ui="simulate"]').first().click();
  const device = page.locator('#simulate-wear-form [name="device"]');
  await expect(device).toHaveValue('');
  await page.locator('#dialog .dialog-header button').first().click();
  await page.locator('.rail-child[data-val=devices]').click();
  await page.locator('#v-task-search').fill('S-001');
  const row = task(page, 'DOC-0001');
  await row.locator('[data-ui="simulate"]').click();
  await expect(device).toHaveValue('S-001');
  await page.locator('#simulate-wear-form label:has([value="removed"])').click();
  await page.locator('#simulate-wear-form [name="minutes"]').fill('70');
  await submit(page, 'simulate-wear-form');
  await expect(row).toContainText('已摘下');
  await page.locator('#branch-work-watch .rail-child[data-val=watch]').click();
  await expect(row).toHaveCount(1);
  await navigate(page, 'work-calls');
  await choose(page, 'watch');
  await row.locator('[data-ui="contact"]').click();
  await page.locator('#care-contact-form [name="reason"]').selectOption('removed');
  await page.locator('#care-contact-form [name="operator"]').fill('演示人员');
  await page.locator('#care-contact-form [name="informant"]').fill('家属');
  await page.locator('#care-contact-form [name="notes"]').fill('已核实手表充电');
  await submit(page, 'care-contact-form');
  await expect(row).toHaveCount(0);
  await navigate(page, 'work-watch');
  await expect(row).toHaveCount(0);
  await navigate(page, 'work-history');
  const checked = await handledTask(page, 'DOC-0001', '手表情况已核实');
  await expect(checked).toHaveCount(1);
  await expect(checked).toContainText('已核实手表充电');
});

test('资料登记、导入、报告和分析准备沿用同一位患者和资料日期', async ({ page }) => {
  await login(page, 'staff');
  await navigate(page, 'work-records');
  const patient = page.locator('#professional-patient');
  const visit = page.locator('#professional-visit');
  await patient.selectOption('DOC-0002');
  await page.locator('[data-ui="visit"]').click();
  await page.locator('#v-visit [name="date"]').fill('2026-10-15');
  await submit(page, 'v-visit');
  const visitId = await visit.inputValue();
  await page.locator('[data-ui="entry"][data-val="clinical"]').first().click();
  await page.locator('#v-entry [name="source"]').fill('已授权演示记录');
  await page.locator('#v-entry [name="summary"]').fill('模拟资料录入测试');
  await page.locator('#v-entry [name="confirmed"]').check();
  await submit(page, 'v-entry');
  await expect(page.locator('dialog')).not.toBeVisible();
  await expect(page).toHaveURL(/#work-records$/);
  for (const key of [
    'work-database',
    'work-records',
    'work-reports',
    'work-integrations',
    'work-reports',
  ]) {
    const shortcut = { 'work-database': 'import', 'work-integrations': 'analysis' }[key];
    if (shortcut) await page.locator(`.rail-child[data-val="${shortcut}"]`).click();
    else await page.locator(`.rail-main[data-val="${key}"]`).click();
    await expect(page).toHaveURL(new RegExp('#' + key + '$'));
    await expect(patient).toHaveValue('DOC-0002');
    await expect(visit).toHaveValue(visitId);
  }
  await expect(page.locator('#v-report-result')).toContainText('模拟资料录入测试');
});

test('提醒规则只有管理员可以保存，预览工作台仍然只读', async ({ page }) => {
  await login(page, '900001');
  await page.locator('.rail-main[data-val="assistants"]').click();
  await expect(page.locator('#assistant-work')).toContainText('本次资料核对');
  await expect(page.locator('#assistant-patient')).toBeVisible();
  await page.locator('.management-nav .rail-main[data-val="settings"]').click();
  const rules = page.locator('#admin-rules');
  await expect(rules).toBeVisible();
  const before = await demoState(page);
  await rules.locator('[name="callMinutes"]').fill('2');
  await submit(page, 'admin-rules');
  await expect(rules.locator('[role="alert"]')).toContainText('不能短于');
  expect((await demoState(page)).careRules).toEqual(before.careRules);
  await rules.locator('[name="callMinutes"]').fill('80');
  await submit(page, 'admin-rules');
  await page.reload();
  await expect(rules.locator('[name="callMinutes"]')).toHaveValue('80');
  const after = await demoState(page);
  await navigate(page, 'work-requests');
  await expect(page.locator('.v-review')).toContainText('只读');
  await page.locator('#main [data-ui="service"]').first().click();
  await expect(page.locator('button[form="service-request-form"]')).toBeDisabled();
  await page.locator('#dialog .dialog-header button').first().click();
  await page.locator('.management-nav .rail-main[data-val="settings"]').click();
  await expect(rules.locator('[name="callMinutes"]')).toHaveValue('80');
  expect(await demoState(page)).toEqual(after);
});
