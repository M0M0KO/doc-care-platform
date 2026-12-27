import { test, expect, login, navigate, demoState } from './fixtures.js';

const act = (page, key, value) => page.locator(`[data-ui="${key}"][data-val="${value}"]`);
const id = 'SRV-9910';
const task = (page, key) => page.locator(`#v-results [data-task-id="${key}"]`);
const submit = (page, form) => page.locator(`button[form="${form}"]`).click();
const addExample = async (page) => {
  const data = await demoState(page);
  data.serviceRequests.push({
    patientId: 'DOC-0001',
    id,
    type: '照护问题',
    notes: '示例待回复问题',
    status: '待处理',
    createdAt: '2026-12-25T10:01',
    history: [],
  });
  data.patients
    .find((p) => p.id === 'DOC-0002')
    .records.push({
      patientId: 'DOC-0002',
      callId: 'CLOCK',
      volunteerRef: 'call-xu',
      operator: '许安',
      result: 'unreachable',
      notes: '示例未接通',
      date: '2026-12-25T08:00',
      review: { status: 'pending', history: [] },
    });
  data.taskAssignments[id] = {
    patientId: 'DOC-0001',
    operator: '林晓',
    staffRef: 'team-lin',
    history: [],
    handoff: {
      at: '2026-12-26T08:00',
      from: '林晓',
      to: '周岚',
      toRef: 'team-zhou',
      reason: '请跟进示例问题',
    },
  };
  await page.evaluate((d) => sessionStorage.setItem('care.demo.records', JSON.stringify(d)), data);
  await page.reload();
};
test.beforeEach(async ({ page }) => {
  await page.clock.setFixedTime(new Date('2026-12-26T02:00:00Z'));
});

test('今日待办可查看超时原因，交接确认后只保留求助提醒，审核通过后不再显示', async ({ page }) => {
  await login(page, 'staff02');
  await addExample(page);
  await act(page, 'filter', 'late').click();
  await act(page, 'filter', 'late-handover').click();
  await expect(task(page, id)).toContainText('接手超时');
  await expect(task(page, id)).toContainText('已等待 23 小时 59 分钟');
  await page.clock.setFixedTime(new Date('2026-12-26T02:01:00Z'));
  await page.evaluate(() => window.dispatchEvent(new Event('focus')));
  await expect(task(page, id)).toContainText('求助超时');
  await expect(task(page, id)).toHaveCount(1);
  await act(page, 'team-accept', id).click();
  await expect(task(page, id)).toHaveCount(0);
  await act(page, 'filter', 'late-reply').click();
  await expect(task(page, id)).not.toContainText('接手超时');
  await expect(task(page, id)).toContainText('求助超时');
  await act(page, 'filter', 'late-review').click();
  await expect(task(page, 'CHECK-CLOCK')).toContainText('审核超时');
  await navigate(page, 'work-calls');
  await page.locator('#call-when').selectOption('late');
  await expect(task(page, 'CHECK-CLOCK')).toHaveCount(0);
  await page.locator('.rail-child[data-val=reviews]').click();
  await act(page, 'filter', 'late').click();
  await act(page, 'read-volunteer', 'CHECK-CLOCK').click();
  await expect(page.locator('#call-check')).toContainText('审核超时');
  await page.locator('#call-check [name="decision"]').selectOption('approved');
  await submit(page, 'call-check');
  await expect(task(page, 'CHECK-CLOCK')).toHaveCount(0);
  await navigate(page, 'work-requests');
  await act(page, 'filter', 'late').click();
  await act(page, 'service', id).click();
  const reply = page.locator('#service-request-form');
  await reply.locator('[name="operator"]').fill('周岚');
  await reply.locator('[name="notes"]').fill('已收到示例问题');
  await reply.locator('[name="status"]').selectOption('已完成');
  await submit(page, 'service-request-form');
  await expect(task(page, id)).toHaveCount(0);
});

test('管理员可调整本地提醒时限，首页与团队按任务去重，预览只读', async ({ page }) => {
  await login(page, '900001');
  await addExample(page);
  await navigate(page, 'admin-settings/limits');
  const form = page.locator('#coord-settings');
  await expect(form.locator('[name="reviewHours"]')).toHaveValue('24');
  await expect(form.locator('[name="handoverHours"]')).toHaveValue('2');
  await form.locator('[name="replyHours"]').fill('6');
  await submit(page, 'coord-settings');
  await expect(form).toContainText('偏好已保存');
  await page.reload();
  await expect(form.locator('[name="replyHours"]')).toHaveValue('6');
  await navigate(page, 'accounts');
  const count = Number(await act(page, 'team-filter', 'late').locator('strong').textContent());
  await act(page, 'team-filter', 'late').click();
  await expect(page.locator('#admin-results [role="status"] b')).toHaveText('共 ' + count + ' 条');
  await act(page, 'team-filter', 'late-reply').click();
  const item = page.locator(`[data-admin-task="${id}"]`);
  await expect(item).toHaveCount(1);
  await expect(item).toContainText('求助超时');
  await expect(item).toContainText('接手超时');
  const before = await demoState(page);
  await page.locator('.management-nav .rail-main[data-val="home"]').click();
  await page.locator('[data-ui=role-demo]').click();
  await page.locator('#dialog [data-ui=admin-view][data-val=staff]').click();
  await page.locator('#review-section').selectOption('work-requests');
  await act(page, 'filter', 'late').click();
  await expect(task(page, id)).toContainText('时限 6 小时');
  await act(page, 'service', id).click();
  await expect(page.locator('button[form="service-request-form"]')).toBeDisabled();
  expect(await demoState(page)).toEqual(before);
});
