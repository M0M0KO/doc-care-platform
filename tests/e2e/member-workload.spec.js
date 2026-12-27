import { test, expect, login, navigate, demoState } from './fixtures.js';

const member = (page, ref) =>
  page.locator(`#work-stats .stats-members [data-ui=stats-member][data-val="${ref}"]`);
const work = (page) => page.locator('#dialog .member-work');
const group = (page, key) => work(page).locator(`[data-member-group="${key}"]`);
const rows = (page, key) => group(page, key).locator('[data-patient-id]');
const patient = (page, id) => group(page, 'patients').locator(`[data-patient-id="${id}"]`);
const ids = async (page, key) =>
  rows(page, key).evaluateAll((items) => items.map((item) => item.dataset.patientId).sort());

async function expand(page, key) {
  const section = group(page, key);
  await expect(section).toBeVisible();
  if (!(await section.evaluate((el) => el.open))) await section.locator('summary').click();
}

async function open(page, ref, name) {
  const button = member(page, ref);
  await expect(button).toContainText(name);
  await button.click();
  await expect(work(page)).toBeVisible();
  await expect(page.locator('#dialog')).toContainText(name);
}

async function close(page) {
  await page.keyboard.press('Escape');
  await expect(page.locator('#dialog')).not.toBeVisible();
  await expect(page).toHaveURL(/#admin-stats\/workload$/);
}

test.beforeEach(async ({ page }) => {
  await page.clock.setFixedTime(new Date('2026-12-27T03:00:00Z'));
});

test('工作量按姓名查档案和任务，日期只改变期间办结与通话，查看不改业务数据', async ({ page }) => {
  await login(page, '900001');
  // A coordinator can be responsible for a patient even without a current task.
  await navigate(page, 'admin-patients');
  await page.locator('#admin-search [name=query]').fill('DOC-0024');
  await page.locator('[data-ui=group-edit][data-val=DOC-0024]').click();
  await page.locator('#patient-group [name=coordinator]').selectOption('team-lin');
  await page.locator('[form=patient-group]').click();
  await expect(page.locator('#dialog')).not.toBeVisible();
  await navigate(page, 'admin-stats/workload');
  await expect(member(page, 'team-lin')).toBeVisible();
  const before = await demoState(page);
  const closed = before.handledTasks.filter((r) => r.actedBy === 'team-lin');

  await open(page, 'team-lin', '林晓');
  await expand(page, 'patients');
  const patients = await ids(page, 'patients');
  expect(patients).toContain('DOC-0024');
  expect(patients).toHaveLength(new Set(patients).size);
  await expect(patient(page, 'DOC-0024').getByRole('button')).toBeVisible();
  await expand(page, 'open');
  const pending = await ids(page, 'open');
  expect(pending).toContain('DOC-0001');
  expect(pending).not.toContain('DOC-0006');
  expect(pending).not.toContain('DOC-0024');
  expect(await ids(page, 'incoming')).toEqual(['DOC-0007']);
  await expand(page, 'done');
  expect(await ids(page, 'done')).toEqual(
    closed
      .filter((r) => r.at >= '2026-12-21')
      .map((r) => r.patientId)
      .sort(),
  );
  await expand(page, 'calls');
  expect(await ids(page, 'calls')).toEqual(['DOC-0005', 'DOC-0013']);
  await expect(rows(page, 'calls').filter({ hasText: 'DOC-0005' })).toContainText('未接');
  await close(page);
  const handoff = page.locator('.stats-activity li').filter({ hasText: 'DOC-0005' });
  await handoff.locator('[data-ui=stats-member][data-val=team-zhou]').click();
  await expect(group(page, 'incoming')).toContainText('接手超时');
  expect(await ids(page, 'incoming')).toEqual(['DOC-0005']);
  await close(page);

  await page.locator('#work-stats [data-ui=stats-period][data-val="1"]').click();
  await open(page, 'team-lin', '林晓');
  expect(await ids(page, 'patients')).toEqual(patients);
  expect(await ids(page, 'open')).toEqual(pending);
  expect(await ids(page, 'done')).toEqual(['DOC-0003']);
  await expect(rows(page, 'calls')).toHaveCount(0);
  await close(page);

  await open(page, 'team-zhou', '周岚');
  expect(await ids(page, 'calls')).toEqual(['DOC-0006']);
  expect(await ids(page, 'open')).toContain('DOC-0002');
  await close(page);
  expect(await demoState(page)).toEqual(before);
});

test('窄屏的志愿者明细区分授权患者、本轮受派电话与上轮审核结果', async ({ page }) => {
  await page.setViewportSize({ width: 320, height: 780 });
  await login(page, '900001');
  await navigate(page, 'admin-stats/workload');
  await expect(member(page, 'call-xu')).toBeVisible();
  const before = await demoState(page);
  await open(page, 'call-xu', '许安');
  await expand(page, 'patients');
  expect(await ids(page, 'patients')).toEqual(['DOC-0001', 'DOC-0002']);
  await expect(patient(page, 'DOC-0001')).toContainText('可认领');
  await expect(patient(page, 'DOC-0002').getByRole('button')).toBeVisible();
  await expand(page, 'open');
  expect(await ids(page, 'open')).toEqual(['DOC-0002']);
  await expand(page, 'calls');
  expect(await ids(page, 'calls')).toEqual(['DOC-0001', 'DOC-0002']);
  for (const call of await rows(page, 'calls').all()) {
    await expect(call).toContainText(/通过|已审核/);
  }
  await expect(work(page)).not.toContainText(/DOC-0003|DOC-0006|DOC-0013/);
  for (const box of [page.locator('#dialog'), work(page)]) {
    expect(await box.evaluate((el) => el.scrollWidth - el.clientWidth)).toBeLessThanOrEqual(1);
  }
  expect(await demoState(page)).toEqual(before);
  await patient(page, 'DOC-0002').getByRole('button').click();
  await expect(page.locator('#dialog')).not.toBeVisible();
  await expect(page).toHaveURL(/#work-patient$/);
  await expect(page.locator('h1').first()).toContainText('DOC-0002');
  await expect(page.locator('.v-review')).toContainText('只读');
});

test('工作人员仍可查看汇总，不能打开管理员的成员明细', async ({ page }) => {
  await login(page, 'staff');
  await navigate(page, 'work-history/stats');
  await expect(page.locator('#work-stats .stats-members')).toContainText('林晓');
  await expect(page.locator('[data-ui=stats-member]')).toHaveCount(0);
  await expect(work(page)).toHaveCount(0);
});
