import { test, expect, login, navigate, demoState, revealAvailable } from './fixtures.js';
const action = (page, key, value) =>
  page.locator(`[data-ui="${key}"]${value ? '[data-val="' + value + '"]' : ''}`);
const row = (page, id) => page.locator(`#v-results [data-task-id="${id}"]`);
const submit = (page, id) => page.locator(`button[form="${id}"]`).click();
const timeline = async (page, id = 'DOC-0001') => {
  await navigate(page, 'work-patients');
  await action(page, 'timeline-open', id).click();
  await expect(page.locator('#timeline-events')).toBeVisible();
};
const logout = async (page) => {
  await page.locator('.family-profile summary').click();
  await action(page, 'logout').click();
  await expect(page.locator('#account-login')).toBeVisible();
};
const fixed = (page) => page.clock.setFixedTime(new Date('2026-12-26T02:00:00Z'));
test('工作人员认领后交接给同事，管理员可退回待分配并保留交接记录', async ({ page }) => {
  await login(page, 'staff');
  await expect(page.locator('.team-member')).toHaveText('林晓');
  const scope = (value) => action(page, 'task-scope', value).click();
  const id = 'FOLLOW-DOC-0003',
    item = row(page, id);
  await scope('unassigned');
  await item.locator('[data-ui="claim"]').click();
  await expect(item).toHaveCount(0);
  await scope('mine');
  await expect(item).toContainText('林晓');
  await item.locator('[data-ui="task"]').click();
  await expect(page.locator('#v-assign')).toHaveCount(0);
  await action(page.locator('#dialog'), 'team-transfer-one', id).click();
  const form = page.locator('#team-transfer');
  await expect(form.locator('option[value="pool"]')).toHaveCount(0);
  await form.locator('[name="target"]').selectOption('team-zhou');
  await form.locator('[name="reason"]').fill('午班接续随访');
  await submit(page, 'team-transfer');
  await expect(item).toContainText('林晓');
  expect((await demoState(page)).taskAssignments[id]).toMatchObject({
    staffRef: 'team-lin',
    handoff: { toRef: 'team-zhou', reason: '午班接续随访' },
  });
  await logout(page);
  await login(page, 'staff02');
  await page.reload();
  await expect(page.locator('.team-member')).toHaveText('周岚');
  await scope('mine');
  await expect(item).toHaveCount(0);
  await action(page, 'team-accept', id).click();
  await expect(item).toBeVisible();
  await scope('team');
  await page.locator('#v-task-search').fill('周岚');
  await expect(item).toHaveCount(1);
  const assigned = (await demoState(page)).taskAssignments;
  expect(assigned[id].operator).toBe('周岚');
  expect(assigned[id].history).toHaveLength(3);
  expect(assigned['FOLLOW-DOC-0001'].operator).toBe('林晓');
  await logout(page);
  await login(page, '900001');
  await navigate(page, 'admin-team/assign');
  await page.locator('#admin-search [name="query"]').fill('DOC-0003');
  await action(page, 'team-open', id).click();
  await form.locator('[name="target"]').selectOption('pool');
  await form.locator('[name="reason"]').fill('恢复待分配');
  await submit(page, 'team-transfer');
  await expect(page.locator(`[data-admin-task="${id}"]`)).toContainText('待分配');
  const reassigned = (await demoState(page)).taskAssignments[id];
  expect(reassigned.staffRef).toBe('');
  expect(reassigned.history.slice(1).map((entry) => entry.event)).toEqual([
    'offer',
    'accept',
    'reassign',
  ]);
  await logout(page);
  await login(page, 'staff');
  await scope('unassigned');
  await expect(item).toHaveCount(1);
  await item.locator('[data-ui="task"]').click();
  await page.locator('#dialog [data-ui="timeline-open"]').click();
  await expect(page.locator('#dialog')).toBeHidden();
  await action(page, 'timeline-filter', 'team').click();
  await expect(page.locator('[data-event="team"]').filter({ hasText: '电话随访' })).toHaveCount(4);
  await expect(page.locator('#timeline-events')).toContainText('林晓 → 周岚');
  await expect(page.locator('#timeline-events')).toContainText('恢复待分配');
});

test('工作人员调整他人的随访计划时不能通过排期改派任务', async ({ page }) => {
  await fixed(page);
  await login(page, 'staff');
  const id = 'FOLLOW-DOC-0002';
  const before = (await demoState(page)).taskAssignments[id];
  expect(before.staffRef).toBe('team-zhou');
  expect(before.volunteer.ref).toBe('call-xu');
  await navigate(page, 'work-calls');
  await action(page, 'schedule').click();
  const form = page.locator('#schedule-form');
  await form.locator('[name="patient"]').selectOption('DOC-0002');
  await expect(form.locator('[name="staffRef"]')).toHaveCount(0);
  await expect(form).toContainText('周岚');
  await action(page, 'quick-slot', 'tomorrow').click();
  await submit(page, 'schedule-form');
  await expect(form).toBeHidden();
  const state = await demoState(page);
  expect(state.patients.find((p) => p.id === 'DOC-0002').followUp.at).toBe('2026-12-27T10:00');
  expect(state.taskAssignments[id]).toEqual(before);
});

test('预约、改约、取消和跨天到期只作用于一条随访，不能保存过去的时间', async ({ page }) => {
  await fixed(page);
  await login(page, 'staff');
  await navigate(page, 'work-calls');
  const id = 'FOLLOW-DOC-0001';
  const before = await demoState(page);
  const originalDue = before.patients.find((p) => p.id === 'DOC-0001').due;
  await action(page, 'schedule').click();
  const form = page.locator('#schedule-form');
  await form.locator('[name="patient"]').selectOption('DOC-0001');
  await form.locator('[name="kind"]').selectOption('callback');
  await form.locator('[name="agenda"]').fill('次日上午联系');
  await form.locator('[name="nextContact"]').fill('2026-12-26T09:59');
  await submit(page, 'schedule-form');
  await expect(form).toBeVisible();
  await action(page, 'quick-slot', 'tomorrow').click();
  await submit(page, 'schedule-form');
  await expect(form).toBeHidden();
  await navigate(page, 'work-today');
  await action(page, 'task-scope', 'mine').click();
  await expect(row(page, id)).toHaveCount(0);
  await action(page, 'upcoming').click();
  await expect(page.locator('#call-when')).toHaveValue('later');
  await expect(page.locator('#v-results .v-task')).toHaveCount(1);
  await expect(row(page, id)).toContainText('2026-12-27 10:00');
  await expect(row(page, id)).toContainText('次日上午联系');
  await timeline(page);
  await page.locator('.slot-overview [data-ui="schedule"]').click();
  await form.locator('[name="nextContact"]').fill('2026-12-27T10:30');
  await submit(page, 'schedule-form');
  await expect(page.locator('#timeline-events')).toContainText('10:00 → 2026-12-27 10:30');
  await navigate(page, 'work-today');
  await page.clock.setFixedTime(new Date('2026-12-27T01:59:00Z'));
  await page.evaluate(() => window.dispatchEvent(new Event('focus')));
  await expect(row(page, id)).toContainText('今天');
  await page.clock.setFixedTime(new Date('2026-12-27T02:31:00Z'));
  await page.evaluate(() => window.dispatchEvent(new Event('focus')));
  await expect(row(page, id)).toContainText('已逾期');
  await row(page, id).locator('[data-ui="task"]').click();
  await page.locator('#dialog [data-ui="schedule"]').click();
  page.once('dialog', (dialog) => dialog.accept());
  await action(page, 'cancel-slot').click();
  await expect(row(page, id)).toHaveCount(1);
  await expect(row(page, id)).toContainText(originalDue);
  const saved = await demoState(page);
  expect(saved.handledTasks).toEqual(before.handledTasks);
  expect(saved.patients.find((p) => p.id === 'DOC-0001').followUp).toBeUndefined();
});

test('本轮完成并新约下一轮，旧随访只存一次，回拨未完成时不能漏掉时间', async ({ page }) => {
  await fixed(page);
  await login(page, 'staff');
  await navigate(page, 'work-calls');
  await page.locator('#v-task-search').fill('DOC-0001');
  const previous = (await demoState(page)).handledTasks;
  const form = page.locator('#followup-form');
  const call = async (result, notes) => {
    await page.locator('#v-results [data-ui="follow"]').click();
    await form.locator(`label:has([value="${result}"])`).click();
    await form.locator('[name="notes"]').fill(notes);
  };
  await call('contacted', '第一轮完成');
  await action(page, 'quick-slot', 'hour').click();
  await form.locator('[name="nextNote"]').fill('第二轮要点');
  await submit(page, 'followup-form');
  await expect(page.locator('#v-results')).toContainText('第二轮要点');
  const data = await demoState(page);
  expect(data.handledTasks[0].id).toBe('FOLLOW-DOC-0001');
  expect(data.handledTasks.slice(1)).toEqual(previous);
  const id = data.patients.find((p) => p.id === 'DOC-0001').followUp.id;
  expect(data.taskAssignments[id].staffRef).toBe('team-lin');
  expect(id).not.toBe('FOLLOW-DOC-0001');
  await call('unreachable', '第二轮未接通');
  await submit(page, 'followup-form');
  await expect(form).toBeVisible();
  await action(page, 'quick-slot', 'tomorrow').click();
  await submit(page, 'followup-form');
  await page.locator('#call-when').selectOption('callback');
  await expect(row(page, id)).toHaveCount(0);
  await page.locator('#call-when').selectOption('retry');
  await expect(row(page, id)).toContainText('上次未接通');
  await call('contacted', '第二轮电话完成');
  await submit(page, 'followup-form');
  await navigate(page, 'work-history');
  await page.reload();
  await page.locator('#v-task-search').fill('DOC-0001');
  await expect(page.locator('#v-results .v-task')).toHaveCount(3);
  await expect(page.locator('#v-results')).toContainText('已审核志愿者随访');
  await expect(page.locator('#v-results')).toContainText('第一轮完成');
  await expect(page.locator('#v-results')).toContainText('第二轮电话完成');
  await timeline(page);
  await action(page, 'timeline-filter', 'calls').click();
  await expect(page.locator('[data-event="calls"]')).toHaveCount(7);
  await expect(page.locator('#timeline-events')).toContainText('许安');
  await expect(page.locator('[data-day="2026-12-01"]')).toContainText('原档案仅记录了日期');
  await expect(page.locator('#timeline-events')).toContainText('第二轮未接通');
});

test('时间轴跨资料日期查看当时的报告和评估，查询与日期筛选不带到下一位患者', async ({ page }) => {
  await login(page, 'staff');
  await navigate(page, 'work-records');
  await page.locator('#professional-patient').selectOption('DOC-0001');
  await action(page, 'visit').click();
  await page.locator('#v-visit [name="date"]').fill('2026-12-10');
  await submit(page, 'v-visit');
  await action(page, 'entry', 'clinical').first().click();
  await page.locator('#v-entry [name="source"]').fill('登记演示');
  await page.locator('#v-entry [name="summary"]').fill('随访新资料 <示例>');
  await page.locator('#v-entry [name="confirmed"]').check();
  await submit(page, 'v-entry');
  await navigate(page, 'work-reports');
  await expect(page.locator('#v-report-result')).toContainText('随访新资料 <示例>');
  await timeline(page);
  await action(page, 'timeline-more').click();
  await expect(page.locator('#timeline-events [data-ui="old-report"]')).toHaveCount(2);
  await action(page, 'old-report', 'REPORT-0001').click();
  await expect(page.locator('#dialog')).toContainText('2026-11-08');
  await expect(page.locator('#dialog')).not.toContainText('随访新资料');
  await page.keyboard.press('Escape');
  await action(page, 'timeline-filter', 'scales').click();
  await page.locator('#timeline-start').fill('2026-11-08');
  await page.locator('#timeline-end').fill('2026-11-07');
  await expect(page.locator('#timeline-events [role="alert"]')).toBeVisible();
  await page.locator('#timeline-end').fill('2026-11-08');
  await expect(page.locator('[data-event="scales"]')).toHaveCount(2);
  await page.locator('#timeline-search').fill('SECONDs');
  await expect(page.locator('[data-event="scales"]')).toHaveCount(1);
  await page.locator('#timeline-events [data-ui="scale-detail"]').click();
  await expect(page.locator('#dialog')).toContainText('SECONDs');
  await page.keyboard.press('Escape');
  await timeline(page, 'DOC-0002');
  await expect(page.locator('#timeline-search')).toHaveValue('');
  await expect(page.locator('#timeline-start')).toHaveValue('');
  await expect(action(page, 'timeline-filter', 'all')).toHaveAttribute('aria-pressed', 'true');
  await expect(page.locator('#main')).not.toContainText('随访新资料');
});

test('管理员预览可以筛选时间轴，不能写入随访或认领待办', async ({ page }) => {
  await login(page, '900001');
  const before = await demoState(page);
  await navigate(page, 'work-patients');
  await expect(page.locator('.v-review')).toContainText('只读');
  await action(page, 'timeline-open', 'DOC-0001').click();
  await action(page, 'timeline-filter', 'requests').click();
  await page.locator('#timeline-search').fill('报告');
  await expect(page.locator('[data-event="requests"]')).toHaveCount(1);
  await expect(action(page, 'schedule')).toBeDisabled();
  await navigate(page, 'work-today');
  await expect(action(page, 'claim')).toHaveCount(0);
  await expect(action(page, 'task-scope')).toHaveCount(0);
  await page.locator('#v-task-search').fill('DOC-0001');
  await action(page, 'task', 'FOLLOW-DOC-0001').click();
  await expect(page.locator('#v-assign')).toHaveCount(0);
  await expect(page.locator('#dialog [data-ui="schedule"]')).toBeDisabled();
  expect(await demoState(page)).toEqual(before);
});

test('手表回拨的时间单独保存，今日隐藏未来联系，时间轴保留核实过程', async ({ page }) => {
  await fixed(page);
  await login(page, 'staff');
  await navigate(page, 'work-watch');
  const id = 'WEAR-S-012-1';
  await row(page, id).locator('[data-ui="contact"]').click();
  const form = page.locator('#care-contact-form');
  await form.locator('[name="reason"]').selectOption('unreachable');
  await form.locator('[name="operator"]').fill('林晓');
  await form.locator('[name="informant"]').fill('家属');
  await form.locator('[name="notes"]').fill('手表回拨练习');
  await submit(page, 'care-contact-form');
  await expect(form).toBeVisible();
  await action(page, 'quick-slot', 'tomorrow').click();
  await submit(page, 'care-contact-form');
  await expect(row(page, id)).toContainText('内部重试 2026-12-27 10:00');
  await navigate(page, 'work-today');
  await expect(row(page, id)).toHaveCount(0);
  await navigate(page, 'work-calls');
  await page.locator('#call-when').selectOption('callback');
  await expect(row(page, id)).toHaveCount(0);
  await page.locator('#call-when').selectOption('retry');
  await expect(row(page, id)).toHaveCount(1);
  await navigate(page, 'work-patients');
  await page.locator('#v-patient-search').fill('0012');
  await action(page, 'timeline-open', 'DOC-0012').click();
  await action(page, 'timeline-filter', 'watch').click();
  await expect(page.locator('#timeline-events')).toContainText('手表回拨练习');
});

test('志愿者只显示已分配的编号和本人通话，工作人员能接续约好的回拨', async ({ page }) => {
  await fixed(page);
  await login(page, 'volunteer');
  await revealAvailable(page);
  await action(page, 'vol-claim', 'DOC-0001').click();
  await action(page, 'vol-note', 'DOC-0001').click();
  const form = page.locator('#vol-note');
  await form.locator('label:has([value="retry"])').click();
  await form.locator('[name="notes"]').fill('志愿者已沟通时间');
  await submit(page, 'vol-note');
  await expect(form).toBeVisible();
  await form.locator('[name="nextContact"]').fill('2026-12-27T14:25');
  await submit(page, 'vol-note');
  await page.reload();
  await expect(page.locator('#main')).toContainText('2026-12-27 14:25');
  await expect(page.locator('#main')).not.toContainText('王建国');
  await expect(page.locator('#main')).not.toContainText('DOC-0003');
  await navigate(page, 'work-patient', 'volunteer-calls');
  await logout(page);
  await login(page, 'staff');
  await navigate(page, 'work-calls');
  await page.locator('#call-when').selectOption('callback');
  await expect(row(page, 'FOLLOW-DOC-0001')).toContainText('2026-12-27 14:25');
  await timeline(page);
  await expect(page.locator('#timeline-events')).toContainText('志愿者已沟通时间');
  await expect(page.locator('[data-event="calls"]')).toHaveCount(4);
});

test('模拟两站共享一份随访计划和分工，未上传账号，旧版姓名待确认', async ({ page }) => {
  await fixed(page);
  await login(page, 'staff');
  const seed = await demoState(page);
  const id = 'FOLLOW-DOC-0003';
  seed.taskAssignments[id] = { operator: '林晓', updatedAt: '2026/12/1 12:00:00' };
  let revision = 1;
  let payload = { ...seed, visits: seed.imaging.visits };
  const writes = [];
  await page.route('https://*.supabase.co/rest/v1/**', async (route) => {
    if (route.request().method() === 'POST') {
      const body = route.request().postDataJSON();
      writes.push(body);
      payload = body.snapshot;
      await route.fulfill({ json: ++revision });
    } else await route.fulfill({ json: [{ revision, payload }] });
  });
  await page.evaluate((seed) => {
    sessionStorage.setItem('care.issued.current', 'staff02');
    sessionStorage.setItem('care.cloud.auth', JSON.stringify({ token: 'fixture', revision: 1 }));
    sessionStorage.setItem('care.cloud.workspace', JSON.stringify(seed));
  }, seed);
  await page.reload();
  await expect(page.locator('.team-member')).toHaveText('周岚');
  await action(page, 'task-scope', 'mine').click();
  await expect(row(page, id)).toHaveCount(0);
  await action(page, 'task-scope', 'unassigned').click();
  await expect(row(page, id)).toContainText('林晓 · 待确认');
  await row(page, id).locator('[data-ui="task"]').click();
  await page.locator('#dialog [data-ui="schedule"]').click();
  const form = page.locator('#schedule-form');
  await expect(form.locator('[name="staffRef"]')).toHaveCount(0);
  await expect(form).toContainText('保存后由我负责 · 周岚');
  await form.locator('[name="agenda"]').fill('已与家属确认');
  await action(page, 'quick-slot', 'tomorrow').click();
  await submit(page, 'schedule-form');
  await expect.poll(() => writes.length).toBe(1);
  expect(writes[0].expected).toBe(1);
  expect(payload.taskAssignments[id].staffRef).toBe('team-zhou');
  expect(payload.patients.find((p) => p.id === 'DOC-0003').followUp.at).toBe('2026-12-27T10:00');
  expect(payload).not.toHaveProperty('accounts');
  expect(JSON.stringify(payload.taskAssignments)).not.toMatch(/staff02|123456|care\.issued/);
  await expect(page.locator('body')).toContainText('仅限虚构资料 · 修订号 2');
  await page.evaluate((seed) => {
    sessionStorage.setItem('care.cloud.auth', JSON.stringify({ token: 'other-site', revision: 1 }));
    sessionStorage.setItem('care.cloud.workspace', JSON.stringify(seed));
    sessionStorage.setItem('care.issued.current', 'staff02');
  }, seed);
  await page.reload();
  await page.evaluate(() => window.dispatchEvent(new Event('focus')));
  await page.locator('#cloud-read').click();
  await expect(page.locator('body')).toContainText('仅限虚构资料 · 修订号 2');
  await navigate(page, 'work-calls');
  await action(page, 'task-scope', 'mine').click();
  await expect(row(page, id)).toContainText('已与家属确认');
  await timeline(page, 'DOC-0003');
  await expect(page.locator('#timeline-events')).toContainText('林晓 → 周岚');
  expect(writes).toHaveLength(1);
});

test('手机端中英文待办、预约和时间轴不会撑开页面', async ({ page }) => {
  await page.setViewportSize({ width: 390, height: 844 });
  await login(page, 'staff');
  const check = async () => {
    for (const width of [320, 390, 760, 1024]) {
      await page.setViewportSize({ width, height: 844 });
      const overflow = await page.evaluate(() =>
        Math.max(
          document.documentElement.scrollWidth - innerWidth,
          ...[
            ...document.querySelectorAll('dialog[open],.team-bar,.event-search,.slot-overview,.v-tabs'),
          ].map((node) => node.scrollWidth - node.clientWidth),
        ),
      );
      expect(overflow, page.url() + ' · ' + width).toBeLessThanOrEqual(1);
    }
  };
  for (const en of [false, true]) {
    await navigate(page, 'work-today');
    if (en) await page.locator('.v-lang').first().click();
    await check();
    await navigate(page, 'work-calls');
    await check();
    await action(page, 'schedule').click();
    await page.locator('#schedule-form [name="patient"]').selectOption('DOC-0001');
    await check();
    await page.keyboard.press('Escape');
    await timeline(page);
    await check();
  }
});

test('新增的工作人员可以接手任务，账号停用后任务回到待分配而保留原负责人', async ({ page }) => {
  await login(page, '900001');
  await page.locator('.rail-main[data-ui="admin-view"][data-val="manage"]').click();
  await action(page, 'add-account').click();
  await page.locator('#new-account [name="kind"]').selectOption('staff');
  await page.locator('#new-account [name="alias"]').fill('交接测试员');
  await submit(page, 'new-account');
  await expect(page.locator('#dialog')).toContainText('账号已创建');
  const [id, code] = await page.locator('#dialog p b').allTextContents();
  await page.keyboard.press('Escape');
  await navigate(page, 'admin-team/assign');
  await page.locator('#admin-search [name="query"]').fill('DOC-0003');
  const taskId = 'FOLLOW-DOC-0003';
  const item = row(page, taskId);
  await action(page, 'team-open', taskId).click();
  await page.locator('#team-transfer [name="target"]').selectOption({ label: '交接测试员' });
  await page.locator('#team-transfer [name="reason"]').fill('由新同事接班');
  await submit(page, 'team-transfer');
  await expect(page.locator(`[data-admin-task="${taskId}"]`)).toContainText('交接测试员');
  const assignment = (await demoState(page)).taskAssignments[taskId];
  expect(assignment.staffRef).not.toBe(id);
  expect(assignment).not.toHaveProperty('code');
  await logout(page);
  await page.locator('#account-login [name="account"]').fill(id);
  await page.locator('#account-login [name="code"]').fill(code);
  await submit(page, 'account-login');
  await action(page, 'task-scope', 'mine').click();
  await expect(page.locator('#v-results .v-task')).toHaveCount(1);
  await expect(item).toContainText('交接测试员');
  await logout(page);
  await login(page, '900001');
  await page.locator('.rail-main[data-ui="admin-view"][data-val="manage"]').click();
  page.once('dialog', (dialog) => dialog.accept());
  await action(page, 'toggle-issued', id).click();
  await logout(page);
  await login(page, 'staff');
  await action(page, 'task-scope', 'unassigned').click();
  await expect(item).toContainText('交接测试员 · 待确认');
  await item.locator('[data-ui="claim"]').click();
  const handed = (await demoState(page)).taskAssignments[taskId];
  expect(handed.history.at(-1).from).toBe('交接测试员');
  expect(handed.operator).toBe('林晓');
});

test('旧 HTTP 入口可以保存回拨并在刷新后找回通话记录', async ({ page }) => {
  const entry = 'http://care-demo.test/doc-care-platform/';
  await page.route(entry, (route) =>
    route.fulfill({ path: 'offline/index.html', contentType: 'text/html; charset=utf-8' }),
  );
  await fixed(page);
  await login(page, 'volunteer', entry);
  expect(await page.evaluate(() => window.isSecureContext)).toBe(false);
  await expect(action(page, 'vol-claim', 'DOC-0002')).toHaveCount(0);
  await action(page, 'vol-note', 'DOC-0002').click();
  const form = page.locator('#vol-note');
  await form.locator('label:has([value="unreachable"])').click();
  await form.locator('[name="nextContact"]').fill('2026-12-27T13:10');
  await form.locator('[name="notes"]').fill('演示回拨记录');
  await submit(page, 'vol-note');
  await expect(page.locator('dialog')).not.toBeVisible();
  await page.reload();
  await expect(page.locator('#main')).toContainText('2026-12-27 13:10');
  await action(page, 'vol-section', 'history').click();
  await expect(page.locator('#main')).toContainText('演示回拨记录');
});
