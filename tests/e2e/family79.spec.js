import { test, expect, login, navigate, demoState } from './fixtures.js';

test('家属桌面首页收起后不增加图块，提交求助直达表单', async ({ page }) => {
  await page.setViewportSize({ width: 1366, height: 768 });
  await login(page, 'family');
  await expect(page.locator('#care-summary')).toBeInViewport();
  await expect(page.locator('#care-checklist, #family-history, #patient-recovery')).toHaveCount(0);
  await expect(page.locator('.family-actions')).toBeHidden();
  const toggle = page.locator('.rail-toggle');
  await toggle.click();
  await expect(page.locator('.family-actions, .page-switcher').filter({ visible: true })).toHaveCount(0);
  await expect(page.locator('#care-summary')).toBeInViewport();
  await toggle.click();
  await page.locator('.rail-expand[data-val="care-help"]').click();
  await page.locator('.rail-child[data-val="request"]').click();
  const form = page.locator('#v-help');
  await expect(page).toHaveURL(/#care-help\/request$/);
  await expect(page.locator('#family-inbox')).toHaveCount(0);
  await expect(form.locator('h2')).toBeInViewport();
  await expect(page.locator('.family-request-link')).toBeHidden();
  await form.locator('[name=details]').fill('我方便在上午接听');
  await page.locator('#branch-care-help [data-val=inbox]').click();
  await expect(form).toHaveCount(0);
  await page.locator('.family-callback [data-ui="help-topic"]').click();
  await expect(form.locator('[name=preferred]')).toBeFocused();
  await expect(form.locator('[name=preferred]')).toBeInViewport();
  await expect(form.locator('[name=topic]:checked')).toHaveValue('希望工作人员联系我');
  await expect(form.locator('[name=details]')).toHaveValue('我方便在上午接听');
});

test('手机大字从首页预约直达时间，保留原求助的主题、问题和选择', async ({ page }) => {
  await page.setViewportSize({ width: 390, height: 844 });
  await login(page, 'family');
  await page.locator('#reading-size').selectOption('large');
  await page.locator('.family-actions [data-val=care-help]').click();
  await page.locator('.page-switcher [data-val=request]').click();
  await expect(page.locator('#v-help')).toBeInViewport();
  const topic = page.locator('#v-help .v-choice').nth(1);
  await topic.click();
  await page.locator('#v-help [name=details]').fill('手表如何查看上周的记录？');
  await page.locator('#v-help [name=includeContext]').check();
  await navigate(page, 'care-home');
  await page.locator('.family-callback [data-ui="help-topic"]').click();
  const time = page.locator('#v-help [name=preferred]');
  await expect(time).toBeFocused();
  await expect(time).toBeInViewport({ ratio: 1 });
  await expect(topic.locator('input')).toBeChecked();
  await expect(page.locator('#v-help [name=details]')).toHaveValue('手表如何查看上周的记录？');
  await expect(page.locator('#v-help [name=includeContext]')).toBeChecked();
  await expect(page.locator('#v-help .v-warn')).toBeInViewport();
  expect(await page.evaluate(() => document.documentElement.scrollWidth)).toBeLessThanOrEqual(390);
});

test('助手只展示消息入口，转交提问保留尚未提交的草稿，分享对话须主动勾选', async ({ page }) => {
  await login(page, 'family');
  await navigate(page, 'care-help/request');
  const notes = page.locator('#v-help [name=details]');
  await notes.fill('原来的问题');
  await navigate(page, 'care-assistant');
  await expect(page.locator('#family-inbox')).toHaveCount(0);
  await page.locator('.assistant-contact [data-ui=go]').click();
  await expect(page.locator('#family-inbox')).toBeVisible();
  await navigate(page, 'care-assistant');
  const input = page.locator('#v-chat [name=question]');
  await input.fill('想查看手表记录');
  await page.locator('[form=v-chat]').click();
  await page.locator('.v-thread [data-ui=handoff]').last().click();
  await expect(notes).toBeFocused();
  await expect(notes).toHaveValue('原来的问题\n想查看手表记录');
  await expect(page.locator('#v-help [name=includeContext]')).not.toBeChecked();
  await navigate(page, 'care-assistant');
  await input.fill('想知道在哪里看手表电量');
  await page.locator('.assistant-contact [data-ui=handoff]').click();
  await expect(notes).toHaveValue('原来的问题\n想查看手表记录\n想知道在哪里看手表电量');
  await page.locator('[form=v-help]').click();
  await expect(page).toHaveURL(/#care-help$/);
  await expect(page.locator('#dialog')).toBeVisible();
  await expect(page.locator('#family-inbox')).toContainText('想查看手表记录');
  expect((await demoState(page)).serviceRequests.at(-1)).toMatchObject({
    patientId: 'DOC-0001',
    details: '原来的问题\n想查看手表记录\n想知道在哪里看手表电量',
    contextSnapshot: null,
  });
});

test('助手的未读提示只展示数量，点开后筛选到当前患者的未读消息', async ({ page }) => {
  await login(page, 'family');
  const state = await demoState(page);
  state.serviceRequests.find((r) => r.patientId === 'DOC-0001').history = [
    { date: '2026-12-27T09:20', notes: '请带上近期的记录', status: '已完成' },
  ];
  await page.evaluate((s) => sessionStorage.setItem('care.demo.records', JSON.stringify(s)), state);
  await page.reload();
  await navigate(page, 'care-assistant');
  const unread = page.locator('.assistant-contact [data-ui=inbox-open]');
  await expect(unread).toContainText('1 条新消息');
  await expect(page.locator('#main')).not.toContainText('请带上近期的记录');
  await unread.click();
  await expect(page.locator('#family-inbox')).toHaveAttribute('data-unread', 'true');
  await expect(page.locator('#family-inbox')).toContainText('请带上近期的记录');
});
