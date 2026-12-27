import { test, expect, login, navigate, demoState } from './fixtures.js';
import { readFile } from 'node:fs/promises';
const action = (page, k, id) => page.locator(`[data-ui="${k}"]` + (id ? `[data-val="${id}"]` : ''));
async function change(page, who) {
  await page.locator('.family-profile summary').click();
  await action(page, 'logout').click();
  await expect(page.locator('#account-login')).toBeVisible();
  await login(page, who);
}
test('预置分析按来源单独导出，医生审核后才给家属，志愿者隔离', async ({ page }) => {
  await login(page, 'staff');
  await navigate(page, 'work-reports/agents');
  await action(page, 'agent-open', 'eeg').click();
  const download = page.waitForEvent('download');
  await action(page, 'agent-download').click();
  const file = await download;
  expect(file.suggestedFilename()).toContain('-eeg-');
  const html = await readFile(await file.path(), 'utf8');
  expect(html).toContain('未运行原始数据分析');
  expect(html).not.toContain('多模态综合摘要');
  await page.keyboard.press('Escape');
  await action(page, 'agent-review').click();
  const f = page.locator('#agent-sign');
  await f.locator('[name=physician]').fill('林医生');
  await f.locator('[name=brief]').fill('复诊请携带上周的记录');
  await f.locator('[name=confirm]').check();
  await page.locator('[form="agent-sign"]').click();
  await expect(page.locator('#agent-workspace>summary')).toContainText('已签发');
  expect((await demoState(page)).patients[0].reportReleases).toHaveLength(1);
  await navigate(page, 'work-reports');
  await expect(page.locator('#agent-workspace')).toHaveCount(0);
  await navigate(page, 'work-reports/agents');
  await expect(page.locator('#agent-workspace')).toHaveJSProperty('open', true);
  await expect(action(page, 'agent-review')).toHaveCount(0);
  await change(page, 'family');
  await navigate(page, 'my-report');
  await expect(page.locator('#agent-family')).toContainText('复诊请携带上周的记录');
  await expect(page.locator('#agent-workspace')).toHaveCount(0);
  await change(page, 'volunteer');
  await expect(page.locator('#agent-workspace,#agent-family')).toHaveCount(0);
});
test('小屏管理员只读查看分析，不能签发或下载', async ({ page }) => {
  await page.setViewportSize({ width: 390, height: 844 });
  await login(page, '900001');
  await navigate(page, 'work-reports');
  await expect(page.locator('#agent-workspace')).toHaveCount(0);
  await navigate(page, 'work-reports/agents');
  await expect(page.locator('#agent-workspace')).toHaveJSProperty('open', true);
  await expect(action(page, 'agent-review')).toHaveCount(0);
  await action(page, 'agent-open', 'all').click();
  await expect(page.locator('#dialog')).toContainText('多模态综合摘要');
  await expect(action(page, 'agent-download')).toHaveCount(0);
  expect(await page.evaluate(() => document.body.scrollWidth <= innerWidth)).toBe(true);
});

test('第十位模拟患者各 MRI 序列有各自独立的示例，切换患者不会串用结果', async ({ page }) => {
  await login(page, 'staff');
  await navigate(page, 'work-reports/agents');
  const chooser = page.locator('#professional-patient');
  await chooser.selectOption('DOC-0010');
  for (const id of ['t1', 't2', 'diffusion', 'rest', 'asl']) {
    await action(page, 'agent-open', id).click();
    await expect(page.locator('#dialog')).toContainText('仅展示预置结果');
    await page.keyboard.press('Escape');
  }
  await chooser.selectOption('DOC-0009');
  await expect(action(page, 'agent-open', 'diffusion')).toHaveCount(0);
});
