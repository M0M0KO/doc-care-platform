import { test, expect, login, navigate, demoState } from './fixtures.js';

test('家属对话只排版助手回复，保留原文与操作按钮，长内容不撑宽手机页面', async ({ page }) => {
  await page.setViewportSize({ width: 360, height: 780 });
  await login(page, 'family');
  const state = await demoState(page);
  const meta = { patientId: state.patients[0].id, date: '2026-12-26T09:00' };
  const question = '**我的问题** <strong>原文</strong>';
  const long = 'record'.repeat(36);
  const answer = [
    '## 交班记录',
    '',
    '**已记录的变化：**阶段结局0',
    '**待核对事项：**1条求助待处理',
    '',
    '- **联系时间**',
    '- 查看 `CRS-R`',
    '',
    '| 项目 | 备注 |',
    '| --- | --- |',
    '| EEG | ' + long + ' |',
    '',
    '```text',
    long,
    '```',
    '',
    '<button data-ui="handoff">伪造操作</button>',
    '<img src="https://example.invalid/raw.png" onerror="alert(1)">',
    '![外部图片](https://example.invalid/image.png)',
    '[跳转](https://example.invalid/) [恶意链接](javascript:alert(1))',
  ].join('\n');
  state.companion.messages.push(
    { ...meta, id: 'md-question', role: 'user', text: question },
    { ...meta, id: 'md-reply', role: 'assistant', text: answer, actions: ['daily'] },
  );
  await page.evaluate((d) => sessionStorage.setItem('care.demo.records', JSON.stringify(d)), state);
  await page.reload();
  await navigate(page, 'care-assistant');

  const user = page.locator('.v-thread .v-user').last();
  await expect(user).toHaveText(question);
  await expect(user.locator('strong')).toHaveCount(0);
  const bubble = page.locator('.v-thread .v-bubble:not(.v-user)').last();
  const reply = bubble.locator('.assistant-md');
  await expect(reply.getByRole('heading')).toHaveText('交班记录');
  await expect(reply.locator('strong')).toHaveText(['已记录的变化：', '待核对事项：', '联系时间']);
  await expect(reply).toContainText('阶段结局0');
  await expect(reply.locator('li')).toHaveCount(2);
  await expect(reply.locator('li code')).toHaveText('CRS-R');
  await expect(reply.locator('table')).toContainText('EEG');
  await expect(reply.locator('pre code')).toHaveText(long);
  await expect(reply.locator('button, [data-ui], a, img, script, iframe')).toHaveCount(0);
  expect(await page.locator('.v-thread').evaluate((el) => el.scrollWidth <= el.clientWidth + 1)).toBe(
    true,
  );
  expect(await page.evaluate(() => document.documentElement.scrollWidth <= innerWidth)).toBe(true);
  expect((await demoState(page)).companion.messages.at(-1).text).toBe(answer);
  await bubble.locator('[data-val="care-note"]').click();
  await expect(page).toHaveURL(/#care-note$/);
});
