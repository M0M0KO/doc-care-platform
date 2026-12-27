import { test, expect, login, demoState, revealAvailable } from './fixtures.js';

const first = 'DOC-0001';
const action = (page, key, value = first) => page.locator(`[data-ui="${key}"][data-val="${value}"]`);
const tab = (page, key) => action(page, 'vol-section', key);
const count = (page, key) => tab(page, key).locator('b');
const submit = (page) => page.locator('button[form="vol-note"]');
const row = (page, target) => page.locator(`[data-vol-target="${target}:${first}"]`);

test.beforeEach(async ({ page }) => {
  await page.clock.setFixedTime(new Date('2026-12-26T02:00:00Z'));
  await page.setViewportSize({ width: 390, height: 844 });
  await login(page, 'volunteer');
  await page.locator('#reading-size').selectOption('large');
});

test('待认领与后续预约不计入今日，名单能展开并定位相应的回拨', async ({ page }) => {
  const offers = page.locator('[data-vol-group=available]');
  const upcoming = page.locator('[data-vol-group=upcoming]');
  await expect(count(page, 'today')).toHaveText('1');
  await expect(count(page, 'people')).toHaveText('2');
  await expect(count(page, 'history')).toHaveText('2');
  await expect(action(page, 'vol-note', 'DOC-0002')).toBeVisible();
  await expect(offers.locator('summary')).toContainText('1');
  await expect(offers).toHaveJSProperty('open', false);
  await expect(action(page, 'vol-claim')).not.toBeVisible();
  await offers.locator('summary').click();
  await action(page, 'vol-claim').click();
  await expect(count(page, 'today')).toHaveText('2');
  await expect(offers).toHaveCount(0);
  await expect(row(page, 'round')).toContainText('已逾期');
  await action(page, 'vol-note').click();
  await page.locator('#vol-note label:has([name=result][value=retry])').click();
  await page.locator('#vol-note [name=nextContact]').fill('2026-12-28T10:10');
  await page.locator('#vol-note [name=notes]').fill('本人回拨记录');
  await submit(page).click();
  await expect(count(page, 'today')).toHaveText('1');
  await expect(count(page, 'history')).toHaveText('3');
  await expect(upcoming).toHaveJSProperty('open', false);
  await expect(upcoming.locator('summary')).toContainText('1');
  await tab(page, 'people').click();
  await expect(row(page, 'round')).toContainText('2026-12-28 10:10');
  await expect(row(page, 'round').locator('button')).toHaveCount(1);
  await expect(page.locator('#main')).not.toContainText(/本人回拨记录|DOC-0003|王建国/);
  await row(page, 'round').locator('button').click();
  await expect(upcoming).toHaveJSProperty('open', true);
  await expect(row(page, 'round')).toBeFocused();
  await expect(action(page, 'vol-note')).toBeVisible();
  await expect(tab(page, 'today')).toHaveAttribute('aria-pressed', 'true');
  await page.locator('.v-lang').click();
  await expect(upcoming.locator('summary')).toContainText('Upcoming calls');
  await expect(count(page, 'today')).toHaveText('1');
  await tab(page, 'history').click();
  await expect(row(page, 'history')).toHaveCount(2);
  await expect(row(page, 'history').filter({ hasText: '本人回拨记录' })).toContainText('Awaiting review');
  await expect(row(page, 'history').filter({ hasText: 'Approved' })).toHaveCount(1);
});

test('补交记录独立于下一通电话，退回说明只显示给本人', async ({ page }) => {
  await revealAvailable(page);
  await action(page, 'vol-claim').click();
  const data = await demoState(page);
  const p = data.patients.find((patient) => patient.id === first);
  p.due = '2026-12-30';
  for (const [ref, note] of [
    ['other', '他人退回说明'],
    ['call-xu', '本人退回说明'],
  ]) {
    p.records.push({
      volunteerRef: ref,
      patientId: first,
      callId: 'attempt-' + ref,
      date: '2026-12-25T10:00',
      result: 'unreachable',
      review: { status: 'returned', history: [{ status: 'returned', at: '2026-12-25T12:00', note }] },
    });
  }
  await page.evaluate((s) => sessionStorage.setItem('care.demo.records', JSON.stringify(s)), data);
  await page.reload();
  await expect(count(page, 'today')).toHaveText('2');
  await expect(count(page, 'history')).toHaveText('3');
  await expect(row(page, 'fix')).toContainText('本人退回说明');
  await expect(page.locator('#main')).not.toContainText('他人退回说明');
  await expect(row(page, 'round')).not.toBeVisible();
  await tab(page, 'people').click();
  await row(page, 'round').locator('button').click();
  await expect(row(page, 'fix')).toBeFocused();
  await row(page, 'fix').locator('button').click();
  await page.locator('#vol-note [name=addition]').fill('确认未接通');
  await submit(page).click();
  await expect(count(page, 'today')).toHaveText('1');
  await tab(page, 'history').click();
  await expect(row(page, 'history').filter({ hasText: '确认未接通' })).toContainText('待审核');
  await expect(page.locator('#main')).not.toContainText('他人退回说明');
});

test('转交问题与退回任务分开，手机大字下可切换并查看处理进度', async ({ page }) => {
  await page.setViewportSize({ width: 320, height: 640 });
  await revealAvailable(page);
  await action(page, 'vol-claim').click();
  await action(page, 'vol-transfer').click();
  await expect(submit(page)).toHaveText('提交记录并转交');
  await page.locator('#vol-note label:has([name=result][value=contacted])').click();
  await expect(submit(page)).toHaveText('提交记录');
  await expect(page.locator('#vol-referral')).toBeHidden();
  await page.locator('#vol-note label:has([name=result][value=transfer])').click();
  await page.locator('#vol-note [name=question]').fill('请解释上次检查。');
  await submit(page).click();
  await expect(count(page, 'today')).toHaveText('1');
  await tab(page, 'people').click();
  await expect(row(page, 'round')).toContainText('等待审核');
  await row(page, 'round').locator('button').click();
  const referral = row(page, 'history').filter({ hasText: '请解释上次检查。' });
  await expect(referral).toBeFocused();
  await expect(referral).toContainText('待接手');
  await expect(referral).toContainText('待审核');
  expect((await demoState(page)).taskAssignments['FOLLOW-' + first].volunteer.ref).toBe('call-xu');
  await page.evaluate(() =>
    document.documentElement.style.setProperty('font-size', '200%', 'important'),
  );
  for (const key of ['people', 'history', 'today']) {
    await tab(page, key).click();
    expect(await page.evaluate(() => document.documentElement.scrollWidth <= innerWidth + 1)).toBe(true);
  }
});
