import { test, expect, login, demoState } from './fixtures.js';

test('跨日自动进入待办的阶段随访首个操作即办结，写入一次本人已处理', async ({ page }) => {
  await page.clock.setFixedTime(new Date('2026-12-26T15:59:00Z'));
  await login(page, 'staff');
  const data = await demoState(page),
    patient = data.patients[0];
  patient.phasePlan = {
    id: 'midnight',
    base: '2026-11-27',
    anchor: 'custom',
    periods: ['month1'],
    window: 0,
    owner: 'team-lin',
    revision: 1,
  };
  await page.evaluate((d) => sessionStorage.setItem('care.demo.records', JSON.stringify(d)), data);
  await page.reload();
  const stage = patient.id + '-midnight-1',
    key = 'PHASE-CHECK-' + stage;
  const task = page.locator('[data-ui=task][data-val="' + key + '"]');
  const search = page.locator('#v-task-search');
  await search.fill(patient.id);
  await expect(task).toHaveCount(0);
  await search.blur();

  // Keep the same page open. A reload here would hide the stale task snapshot.
  await page.clock.setFixedTime(new Date('2026-12-26T16:01:00Z'));
  await page.evaluate(() => window.dispatchEvent(new Event('focus')));
  await expect(task).toBeVisible();
  await task.click();
  await page.locator('dialog [data-ui=care-task]').click();
  const field = (n) => page.locator('#milestone-form [name="' + n + '"]');
  await field('assistance').selectOption('full');
  await field('source').fill('随访登记');
  await field('note').fill('已询问日常照护情况');
  await field('confirm').check();
  await page.locator('[form=milestone-form]').click();
  await expect(page.locator('#milestone-form')).toBeHidden();
  const saved = await demoState(page);
  expect(saved.patients[0].milestones.filter((r) => r.stageId === stage)).toHaveLength(1);
  const handled = (saved.handledTasks || []).filter((r) => r.id === key);
  expect(handled).toHaveLength(1);
  expect(handled[0]).toMatchObject({ careKind: 'phase', patientId: patient.id, actedBy: 'team-lin' });
  await page.reload();
  expect((await demoState(page)).handledTasks.filter((r) => r.id === key)).toHaveLength(1);
});
