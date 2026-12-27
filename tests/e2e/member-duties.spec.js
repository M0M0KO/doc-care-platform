import { test, expect, login, navigate, demoState } from './fixtures.js';

const edit = (page, ref) => page.locator(`[data-ui=edit-duties][data-val="${ref}"]`);
const select = (page, key) => page.locator(`#member-duties [name=duty][value="${key}"]`);
const save = (page) => page.locator('[form=member-duties]').click();

test('分工按人保存，联动成员和交接选项，不改任务、不向业务记录或日志写入自定义内容', async ({
  page,
}) => {
  await login(page, '900001');
  await navigate(page, 'account-settings');
  const before = await demoState(page);
  const custom = '周末 <值班>';
  await edit(page, 'team-lin').click();
  await select(page, 'watch').uncheck();
  await select(page, 'scores').check();
  await page.locator('#member-duties [name=custom]').fill(custom);
  await save(page);
  const card = page.locator('.admin-accounts .v-box').filter({ has: edit(page, 'team-lin') });
  await expect(card.locator('.member-duties')).toContainText(custom);
  await expect(card.locator('.member-duties')).toContainText('量表核对');
  await expect(card.locator('.member-duties')).not.toContainText('手表核实');
  await page.reload();
  await navigate(page, 'admin-team');
  const member = page.locator('.team-roster .v-line').filter({ has: edit(page, 'team-lin') });
  await expect(member.locator('.member-duties')).toContainText(custom);
  await expect(
    page.locator('.team-roster .v-line').filter({ has: edit(page, 'team-zhou') }),
  ).not.toContainText(custom);
  await page.locator('[data-ui=team-hand][data-val=team-zhou]').click();
  await expect(page.locator('#team-transfer option[value=team-lin]')).toContainText(custom);
  await page.keyboard.press('Escape');
  expect(await demoState(page)).toEqual(before);
  await navigate(page, 'admin-log');
  await page.locator('#coord-log [data-val=team]').click();
  await expect(page.locator('#coord-log')).toContainText('更新成员分工');
  await expect(page.locator('#coord-log')).not.toContainText(custom);
  await page.locator('#coord-log [data-val=access]').click();
  await expect(page.locator('#coord-log')).not.toContainText('更新成员分工');
});

test('志愿者分工仅提供协作事项，在窄屏英文界面可修改且保留患者授权', async ({ page }) => {
  await page.setViewportSize({ width: 320, height: 760 });
  await login(page, '900001');
  await navigate(page, 'admin-team');
  await page.locator('#reading-size').selectOption('large');
  await page.locator('.v-lang').first().click();
  const initial = await demoState(page);
  await edit(page, 'call-xu').click();
  await expect(select(page, 'scores')).toHaveCount(0);
  await expect(select(page, 'records')).toHaveCount(0);
  await select(page, 'relay').check();
  await expect(page.locator('#member-duties')).toContainText('Relay family questions');
  expect(
    await page.locator('#dialog').evaluate((el) => el.scrollWidth - el.clientWidth),
  ).toBeLessThanOrEqual(1);
  await save(page);
  await navigate(page, 'account-settings');
  const card = page.locator('.admin-accounts .v-box').filter({ has: edit(page, 'call-xu') });
  await expect(card.locator('.member-duties')).toContainText('Relay family questions');
  await expect(card).toContainText('DOC-0001、DOC-0002');
  await expect(
    page
      .locator('.admin-accounts .v-box')
      .filter({ hasText: 'DOC-0009' })
      .locator('[data-ui=edit-duties]'),
  ).toHaveCount(0);
  expect(await demoState(page)).toEqual(initial);
});
