import { once } from 'node:events';
import { createServer } from 'node:http';
import { createTrialServer } from '../../scripts/agent-trial.mjs';
import { test as base, expect, login, navigate, demoState } from './fixtures.js';

const isFamilyPost = (req) => req.method() === 'POST' && req.url().endsWith('/api/trial/family');

async function listen(server) {
  server.listen(0, '127.0.0.1');
  await once(server, 'listening');
  return 'http://127.0.0.1:' + server.address().port;
}

const test = base.extend({
  assistant: async ({ page: admin }, use) => {
    const calls = [];
    const upstream = createServer(async (req, res) => {
      req.setEncoding('utf8');
      let body = '';
      for await (const chunk of req) body += chunk;
      calls.push({
        body: JSON.parse(body),
        reply(content, status = 200) {
          res.writeHead(status).end(JSON.stringify({ choices: [{ message: { content } }] }));
        },
      });
    });
    const baseURL = await listen(upstream);
    const app = createTrialServer(() => ({ baseURL, apiKey: 'fake-local-test', model: 'dummy' }));
    const page = await admin.context().newPage();
    const errors = [];
    page.on('pageerror', (error) => errors.push(error.message));
    await page.route('https://**/*', (route) => route.abort());
    try {
      const entry = (await listen(app)) + '/platform/';
      await login(admin, '900001', entry);
      await navigate(admin, 'admin-settings/api');
      await expect(admin.locator('#agent-settings [name=provider]')).toHaveValue('file');
      await admin.locator('#agent-settings [name=limit]').fill('2');
      await admin.locator('#agent-configure').click();
      await expect(admin.locator('#agent-current')).toContainText('剩余 2 / 2 次');

      await login(page, 'family', entry);
      await navigate(page, 'care-assistant');
      const enabled = page.locator('#family-ai-enabled');
      await expect(enabled).toBeEnabled();
      await expect(enabled).not.toBeChecked();
      const send = async (question) => {
        await page.locator('#v-chat [name=question]').fill(question);
        await page.locator('[form=v-chat]').click();
      };
      await use({ page, enabled, send, calls, answer: page.locator('.v-thread .assistant-md').last() });
      expect(errors).toEqual([]);
    } finally {
      await page.close();
      for (const server of [app, upstream]) {
        server.close();
        server.closeAllConnections();
      }
    }
  },
});

test('家属明确启用后仅发送当前问题和三类记录，移动端显示 Markdown 并共用管理员额度', async ({
  page: admin,
  assistant,
}) => {
  const { page, enabled, send, calls, answer } = assistant;
  await page.setViewportSize({ width: 360, height: 780 });
  await send('上次私聊只留本地，今天有照护计划吗？');
  await expect(answer).toBeVisible();
  await enabled.check();
  const preview = page.locator('#family-ai-context');
  await preview.locator('summary').click();
  for (const value of ['CRS-R', '33.1', '36.6']) await expect(preview).toContainText(value);
  expect(calls).toHaveLength(0);
  const question = '请结合报告、手环和日常照护记录梳理最近的变化。';
  await send(question);
  await expect.poll(() => calls.length).toBe(1);
  const payload = JSON.stringify(calls[0].body);
  expect(calls[0].body.model).toBe('dummy');
  for (const value of [question, 'CRS-R', '33.1', '36.6']) expect(payload).toContain(value);
  expect(payload).not.toMatch(/王建国|李秀兰|DOC-\d+|REPORT-\d+|fake-local-test|上次私聊/);
  calls[0].reply('**报告变化：**最近两次 CRS-R 是 9 和 10 分。');
  await expect(answer.locator('strong')).toHaveText('报告变化：');
  expect(await page.evaluate(() => document.documentElement.scrollWidth)).toBeLessThanOrEqual(360);
  await admin.locator('#agent-refresh').click();
  await expect(admin.locator('#agent-current')).toContainText('剩余 1 / 2 次');
  expect(calls).toHaveLength(1);
});

test('开启模型后，急救和调整药量问题仍在本地处理', async ({ assistant }) => {
  const { page, enabled, send, answer, calls } = assistant;
  const attempts = [];
  page.on('request', (req) => {
    if (isFamilyPost(req)) attempts.push(req.url());
  });
  await enabled.check();
  await send('突然呼吸困难怎么办？');
  await expect(answer).toContainText('急救');
  await enabled.check();
  await send('现在可以调整药量吗？');
  await expect(answer).toContainText('医生');
  expect(attempts).toHaveLength(0);
  expect(calls).toHaveLength(0);
});

test('家属问答失败只计一次，不自动重试或展示供应商错误正文', async ({ page: admin, assistant }) => {
  const { page, enabled, send, calls } = assistant;
  await enabled.check();
  const response = page.waitForResponse((res) => isFamilyPost(res.request()));
  await send('手环最近有什么记录？');
  await expect.poll(() => calls.length).toBe(1);
  calls[0].reply('上游响应不得展示', 429);
  expect((await response).ok()).toBe(false);
  await expect(page.locator('#family-ai-status')).toContainText(/失败|受限|无法|未能|出错/);
  await expect(page.locator('body')).not.toContainText('上游响应不得展示');
  await admin.locator('#agent-refresh').click();
  await expect(admin.locator('#agent-current')).toContainText('剩余 1 / 2 次');
  expect(calls).toHaveLength(1);
});

test('管理员可直接体验，输入身份信息时先拦截，连续两问用尽授权后回到本地', async ({
  page: admin,
  assistant,
}) => {
  const { page, enabled, send, calls, answer } = assistant;
  await navigate(admin, 'accounts');
  await admin.locator('[data-ui=role-demo]').click();
  await admin.locator('#demo-identity').selectOption('family');
  await admin.locator('#dialog [data-ui=try-role][data-val=family]').click();
  await navigate(admin, 'care-assistant');
  await expect(admin).toHaveURL(/#care-assistant$/);
  await expect(admin.locator('#family-ai-enabled')).toBeEnabled();
  await enabled.check();
  await send('王建国今天的手环记录？');
  await expect(page.locator('#family-ai-status')).toContainText('删去姓名');
  expect(calls).toHaveLength(0);
  await send('最近两次量表有变化吗？');
  await expect.poll(() => calls.length).toBe(1);
  calls[0].reply('第一条回答');
  await expect(answer).toHaveText('第一条回答');
  await expect(enabled).toBeChecked();
  await send('手环有温度吗？');
  await expect.poll(() => calls.length).toBe(2);
  expect(JSON.stringify(calls[1].body)).not.toMatch(/第一条回答|最近两次量表有变化吗/);
  calls[1].reply('第二条回答');
  await expect(answer).toHaveText('第二条回答');
  await expect(page.locator('#family-ai-status')).toContainText('授权已结束');
  await expect(enabled).toBeDisabled();
  await send('手表怎么了？');
  await expect(answer).toContainText('33.1');
  expect(calls).toHaveLength(2);
});

test('发送后离开助手，迟到的模型回复不得写入家属会话', async ({ assistant }) => {
  const { page, enabled, send, calls } = assistant;
  await enabled.check();
  const settled = new Promise((resolve) => {
    const done = (req) => {
      if (isFamilyPost(req)) resolve();
    };
    page.on('requestfinished', done);
    page.on('requestfailed', done);
  });
  await send('最近的评估分数如何？');
  await expect.poll(() => calls.length).toBe(1);
  await navigate(page, 'care-home');
  await expect(enabled).toHaveCount(0);
  calls[0].reply('迟到的回复不应保存');
  await settled;
  await navigate(page, 'care-assistant');
  await expect(enabled).toBeVisible();
  await expect(page.locator('body')).not.toContainText('迟到的回复不应保存');
  expect(JSON.stringify((await demoState(page)).companion.messages)).not.toContain('迟到的回复');
});
