import { test, expect, login, navigate } from './fixtures.js';

test('在日常记录与历史记录间往返保留草稿，手表记录体温仍会定位到输入框', async ({ page }) => {
  await login(page, 'family');
  await page.locator('.rail-main[data-val=care-note]').click();
  const details = page.locator('#v-daily [name=detail]');
  const temp = page.locator('#v-daily [name=temperature]');
  await details.fill('下午两点有一次睁眼');
  await temp.fill('36.5');
  await expect(page.locator('#family-notes, #care-checklist')).toHaveCount(0);
  await page.locator('#branch-care-note [data-val=notes]').click();
  await expect(page.locator('#family-notes')).toBeVisible();
  await expect(page.locator('#v-daily')).toHaveCount(0);
  await expect(page.locator('#family-notes')).not.toContainText('下午两点有一次睁眼');
  await page.goBack();
  await expect(details).toHaveValue('下午两点有一次睁眼');
  await page.locator('.rail-main[data-val=care-watch]').click();
  await expect(page.locator('.v-readings')).toBeVisible();
  await expect(page.locator('#wearable-panel')).toHaveCount(0);
  await page.locator('#branch-care-watch [data-val=monitor]').click();
  await expect(page.locator('#wearable-panel')).toBeVisible();
  await expect(page.locator('.v-readings, [data-ui=logtemp]')).toHaveCount(0);
  await page.locator('#branch-care-watch [data-val=watch]').click();
  await page.locator('[data-ui=logtemp]').click();
  await expect(temp).toBeFocused();
  await expect(temp).toHaveValue('36.5');
  await expect(details).toHaveValue('下午两点有一次睁眼');
});

test('复诊准备保留资料日期，和报告正文分开显示，刷新后仍可返回原报告', async ({ page }) => {
  await login(page, 'family');
  await page.locator('.rail-main[data-val=my-report]').click();
  const date = page.locator('#ux-family-visit');
  const visit = await date.inputValue();
  await expect(page.locator('#family-prepare')).toHaveCount(0);
  await expect(page.locator('#main')).not.toContainText('下次复诊，可以问医生什么');
  await page.locator('#branch-my-report [data-val=prepare]').click();
  await expect(page.locator('#family-prepare')).toContainText('下次复诊，可以问医生什么');
  await expect(page.locator('.v-report-state, [data-ui=summarize], [data-ui=export]')).toHaveCount(0);
  await page.reload();
  await expect(page.locator('#family-prepare')).toBeVisible();
  await expect(date).toHaveValue(visit);
  await page.locator('#branch-my-report [data-val=report]').click();
  await expect(date).toHaveValue(visit);
  await expect(page.locator('#family-prepare')).toHaveCount(0);
  await expect(page.locator('.v-report-state, [data-ui=summarize]').first()).toBeVisible();
});

test('手机英文照护助手与照护知识独立切页，保留未发送的问题', async ({ page }) => {
  await page.setViewportSize({ width: 375, height: 812 });
  await login(page, 'family');
  await navigate(page, 'care-assistant');
  await page.locator('[data-ui=language]:visible').first().click();
  const question = page.locator('#v-chat [name=question]');
  await question.fill('Where can I see the care plan?');
  await expect(page.locator('#lesson-seconds, [data-ui=topic]')).toHaveCount(0);
  await page.locator('.page-switcher [data-val=learning]').click();
  await expect(page.locator('#lesson-seconds')).toBeVisible();
  await expect(page.locator('[data-ui=topic]')).toHaveCount(6);
  await expect(page.locator('#v-chat, #main [data-ui=go][data-val=care-assistant]')).toHaveCount(0);
  await expect(page.locator('.page-switcher [aria-current=page]')).toContainText('Care topics');
  await page.locator('.page-switcher [data-val=chat]').click();
  await expect(question).toHaveValue('Where can I see the care plan?');
  await expect(page.locator('#lesson-seconds, [data-ui=topic]')).toHaveCount(0);
});
