import { test, expect, login, navigate } from './fixtures.js';

test('只剩清单反馈的患者进入待办，回复后入历史和家属消息', async ({ page }) => {
  await page.clock.setFixedTime(new Date('2026-12-26T02:00:00Z'));
  const loc = (s) => page.locator(s),
    act = (x, id) => loc('[data-ui="' + x + '"]' + (id ? '[data-val="' + id + '"]' : '')),
    nav = (p) => navigate(page, p),
    switchTo = async (who) => {
      await loc('.family-profile summary').click();
      await act('logout').click();
      await loc('#account-login').waitFor();
      await login(page, who);
    };
  await login(page, '900001');
  await nav('account-settings');
  await act('add-account').click();
  await loc('#new-account [name="patient"]').selectOption('DOC-0010');
  await loc('#new-account [name="alias"]').fill('流程走查');
  await loc('[form=new-account]').click();
  await loc('#dialog p b').first().waitFor();
  const [fid, fc] = await loc('#dialog p b').allTextContents();
  await loc('#dialog .dialog-header button').first().click();
  await switchTo('staff');
  await nav('work-patients');
  await loc('#pf-task').selectOption('no');
  await act('patient', 'DOC-0010').first().click();
  await page.locator('[data-ui=case-tab][data-val=care]').click();
  await act('plan').click();
  const f = (k) => loc('#care-plan-review [name=' + k + ']');
  await f('source').fill('测试场景');
  await f('time').fill('13:15');
  await f('title').fill('整理复诊问题');
  await loc('[form=care-plan-review]').click();
  await loc('#care-desk')
    .getByText('整理复诊问题', { exact: false })
    .first()
    .waitFor({ state: 'attached' });
  await loc('.family-profile summary').click();
  await act('logout').click();
  await loc('#account-login [name=account]').fill(fid);
  await loc('#account-login [name=code]').fill(fc);
  await loc('[form=account-login]').click();
  await expect(loc('#care-summary')).toBeVisible();
  await nav('care-home/checklist');
  const item = loc('.care-item-row').filter({ hasText: '整理复诊问题' });
  await item.locator('[data-ui=care-feedback]').click();
  await loc('#care-feedback [name=text]').fill('能改到下午四点吗？');
  await loc('[form=care-feedback]').click();
  await expect(item).toContainText('待回复');
  await switchTo('staff');
  await nav('work-patients');
  await loc('#v-patient-search').fill('DOC-0010');
  await loc('#pf-task').selectOption('yes');
  await act('patient', 'DOC-0010').first().waitFor();
  await loc('#pf-task').selectOption('no');
  if (await act('patient', 'DOC-0010').count()) throw Error('feedback skipped');
  await nav('work-today');
  await loc('#v-task-search').fill('DOC-0010');
  const row = loc('[data-task-id^="FEED-"]');
  await row.locator('[data-ui=care-task]').click();
  await loc('#care-plan-review').waitFor();
  await f('decision').selectOption('adjust');
  await f('time').fill('16:00');
  await f('reply').fill('已经调整到下午四点');
  await loc('[form=care-plan-review]').click();
  await nav('work-history');
  await loc('#main').getByText('回复照护反馈', { exact: true }).first().waitFor();
  await loc('.family-profile summary').click();
  await act('logout').click();
  await loc('#account-login [name=account]').fill(fid);
  await loc('#account-login [name=code]').fill(fc);
  await loc('[form=account-login]').click();
  await loc('.family-inbox-banner').getByRole('button').first().click();
  await expect(page).toHaveURL(/#care-help$/);
  const box = loc('#family-inbox');
  await box
    .getByText(/已经调整到下午四点/)
    .first()
    .waitFor();
  if ((await box.innerText()).includes('测试场景')) throw Error('internal data exposed');
  await box.locator('[data-ui=update-open]').first().click();
  await expect(page).toHaveURL(/#care-home\/checklist$/);
  await expect(item).toContainText('16:00');
});
