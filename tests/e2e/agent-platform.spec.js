import { once } from 'node:events';
import { createServer } from 'node:http';
import { createTrialServer } from '../../scripts/agent-trial.mjs';
import { test, expect, login, navigate, revealAvailable } from './fixtures.js';

async function listen(server) {
  server.listen(0, '127.0.0.1');
  await once(server, 'listening');
  return 'http://127.0.0.1:' + server.address().port;
}

for (const [account, branch, entry, target] of [
  ['900001', 'settings', 'api', '#agent-settings'],
  ['staff', 'work-reports', 'ask', '#staff-assistant'],
]) {
  test(`本地测试版从侧栏直达 ${target}，不触发模型生成`, async ({ page }) => {
    const app = createTrialServer(() => ({}));
    try {
      await login(page, account, (await listen(app)) + '/platform/');
      await page.locator(`.rail-expand[data-val="${branch}"]`).click();
      await page.locator(`.rail-child[data-val="${entry}"]`).click();
      await expect(page.locator(target)).toBeInViewport();
      if (entry === 'ask') await expect(page.locator(target)).toHaveJSProperty('open', true);
    } finally {
      app.close();
    }
  });
}

test('按角色分配智能体权限、对比患者摘要并记录失败，志愿者只使用本人任务和本次选项', async ({
  page,
}) => {
  const calls = [];
  const upstream = createServer(async (req, res) => {
    let raw = '';
    req.setEncoding('utf8');
    for await (const chunk of req) raw += chunk;
    const body = JSON.parse(raw);
    calls.push(body);
    const fail = body.model === 'mock-failure';
    res.writeHead(fail ? 429 : 200, { 'Content-Type': 'application/json' });
    res.end(
      JSON.stringify(
        fail
          ? { error: { message: 'provider-internal' } }
          : {
              choices: [{ message: { content: '**待核对** 第' + calls.length + '份' } }],
              usage: { total_tokens: 37 },
            },
      ),
    );
  });
  const baseURL = (await listen(upstream)) + '/v1';
  const app = createTrialServer(() => ({
    baseURL,
    model: 'mock-default',
    apiKey: 'mock-demo-only-key',
  }));
  try {
    const base = (await listen(app)) + '/platform/';
    await login(page, '900001', base);
    await navigate(page, 'admin-assistants');
    await page.setViewportSize({ width: 360, height: 780 });
    await page.locator('#reading-size').selectOption('large');
    const choice = page.locator('#agent-choice');
    const form = page.locator('#policy-editor');
    const field = (name) => form.locator('[name=' + name + ']');
    const save = async () => {
      await form.locator('[type=submit]').click();
      await expect(page.locator('#policy-status')).toContainText('已保存');
    };
    const editor = page.locator('details:has(#policy-editor) > summary');
    const patient = page.locator('#assistant-patient');
    await expect(choice.locator('option')).toHaveCount(13);
    await expect(patient.locator('option')).toHaveCount(24);
    await choice.selectOption('clinical');
    await editor.click();
    await field('model').fill('mock-brief');
    await patient.selectOption('DOC-0002');
    await expect(field('model')).toHaveValue('mock-brief');
    await patient.selectOption('DOC-0001');
    await field('effort').selectOption('low');
    await field('prompt').fill('请按时间排列');
    await field('limit').fill('2');
    await field('maxTokens').fill('256');
    await form.locator('[value=followup]').uncheck();
    await save();
    await page.locator('.admin-tabs-assistants [data-val="assistants:volunteer"]').click();
    await expect(choice.locator('option')).toHaveCount(2);
    await choice.selectOption('callnote');
    await editor.click();
    await form.locator('[value=notes]').uncheck();
    await save();
    await page.locator('.admin-tabs-assistants [data-val="assistants:staff"]').click();
    await choice.selectOption('eeg');
    await editor.click();
    await field('enabled').uncheck();
    await save();
    await choice.selectOption('pet');
    await field('model').fill('mock-failure');
    await save();
    await page.locator('#agent-open-key').click();
    await expect(page).toHaveURL(/#admin-assistants$/);
    await expect(page.locator('#agent-settings [name=provider]')).toHaveValue('file');
    await page.locator('#agent-configure').click();
    await expect(page.locator('#agent-status')).toContainText('已生成');
    await page.locator('#agent-agents').click();
    await expect(page).toHaveURL(/#admin-assistants$/);
    await expect(page.locator('#agent-settings')).toHaveCount(0);
    await expect(choice).toHaveValue('pet');
    await choice.selectOption('eeg');
    const run = page.locator('#policy-test');
    await expect(run).toBeDisabled();
    await expect(page.locator('#policy-active')).toContainText('未启用');
    await choice.selectOption('clinical');
    await expect(field('model')).toHaveValue('mock-brief');
    await expect(run).toBeEnabled();
    const preview = await page.locator('#policy-example p').allTextContents();
    expect(preview.join(' ')).not.toMatch(/DOC-\d+|王建国|李秀兰/);
    expect(calls).toHaveLength(0);
    await run.click();
    await expect(page.locator('#policy-comparison article')).toHaveCount(1);
    await run.click();
    await expect(page.locator('#policy-comparison article')).toHaveCount(2);
    await expect(page.locator('#policy-active')).toContainText('用完');
    await expect(run).toBeDisabled();
    expect(calls[0]).toMatchObject({ model: 'mock-brief', reasoning_effort: 'low' });
    expect(calls[0].max_completion_tokens ?? calls[0].max_tokens).toBe(256);
    const payload = JSON.parse(calls[0].messages[1].content);
    expect(payload.formatPreference).toBe('请按时间排列');
    expect(Object.keys(payload.records).sort()).toEqual(['care', 'clinical']);
    expect(preview).toEqual(Object.values(payload.records).flat());
    expect(calls[0].messages[1].content).not.toMatch(/DOC-\d+|王建国|李秀兰/);
    expect(await page.evaluate(() => document.documentElement.scrollWidth <= innerWidth)).toBeTruthy();
    await choice.selectOption('pet');
    await run.click();
    await expect(page.locator('#policy-feedback')).toContainText('未自动重试');
    await page.locator('#agent-console details:has(#policy-log) > summary').click();
    await expect(page.locator('#policy-log')).toContainText('37 tokens');
    await expect(page.locator('#policy-log')).toContainText('429');
    await expect(page.locator('#policy-log')).not.toContainText(/provider-internal|请按时间排列|第1份/);
    await page.locator('[data-ui=logout]').click();
    await expect(page.locator('#account-login')).toBeVisible();
    await login(page, 'volunteer', base);
    const task = '[data-val=DOC-0001]';
    await revealAvailable(page);
    await page.locator('[data-ui=vol-claim]' + task).click();
    await page.locator('[data-ui=vol-call]' + task).click();
    await page.locator('#vol-outline summary').click();
    await page.locator('#vol-generate-outline').click();
    await expect(page.locator('#vol-outline .assistant-md')).toContainText('第4份');
    await page.locator('#dialog [data-ui=vol-note]').click();
    const note = page.locator('#vol-note');
    await note.locator('label:has([name=result][value=transfer])').click();
    await note.locator('[name=contact]').selectOption('family');
    await note.locator('[name=question]').fill('给工作人员的转交内容');
    await note.locator('[name=notes]').fill('仅供工作人员核对');
    await note.locator('.vol-ai summary').click();
    await note.locator('#vol-generate-callnote').click();
    await expect(note.locator('.assistant-md')).toContainText('第5份');
    expect(calls).toHaveLength(5);
    const messages = calls.slice(3).map((x) => x.messages[1].content);
    expect(Object.keys(JSON.parse(messages[0]).records)).toEqual(['prompts']);
    expect(Object.keys(JSON.parse(messages[1]).records)).toEqual(['survey']);
    expect(messages[1]).toContain('接听人');
    expect(messages.join('')).not.toMatch(/DOC-|王建国|EEG|CRS-R|转交内容|仅供工作人员核对/);
    await note.locator('#vol-append').click();
    await expect(note.locator('[name=notes]')).toHaveValue(/仅供工作人员核对[\s\S]*第5份/);
    await expect(note.locator('[name=question]')).toHaveValue('给工作人员的转交内容');
    await expect(note).toBeVisible();
  } finally {
    app.close();
    upstream.close();
  }
});
