import { assets } from '../../scripts/trial-assets.mjs';
import { defaultAgents } from '../../scripts/care-agents.mjs';
import { test, expect, login, navigate, demoState } from './fixtures.js';

const origin = 'http://127.0.0.1:5195';
const usage = (page) =>
  page.evaluate(() => JSON.parse(sessionStorage.getItem('care.agent-events.v1') || '[]'));

// Serve Vite's in-memory trial build and a synthetic gateway. No live grant,
// configuration file, patient database, model or network connection is used.
async function mount(page) {
  const grant = {
    host: 'example.test',
    model: 'default-model',
    limit: 8,
    used: 1,
    expiresAt: new Date(Date.now() + 3600000).toISOString(),
    agents: { family: { ...defaultAgents().family, model: 'family-model', scopes: ['care'], limit: 3 } },
    agentUsed: { family: 1 },
  };
  const attempts = [];
  await page.route('**/*', async (route) => {
    const request = route.request();
    const url = new URL(request.url());
    if (url.origin !== origin) return route.abort();
    const asset = assets.get(url.pathname);
    if (asset) return route.fulfill({ contentType: asset[0], body: asset[1] });
    if (url.pathname !== '/api/trial/family') return route.abort();
    const status = () => ({ grant, ticket: String(grant.used), ready: true });
    if (request.method() === 'GET') return route.fulfill({ json: status() });
    attempts.push(request.postDataJSON());
    grant.used++;
    grant.agentUsed.family++;
    const reply =
      attempts.length === 1
        ? { text: '模型回答只在消息中出现', model: 'family-model', elapsed: 89, tokens: 120 }
        : { error: 'HTTP 429 供应商详细错误', elapsed: 101 };
    return route.fulfill({ status: reply.error ? 502 : 200, json: { ...status(), ...reply } });
  });
  await login(page, 'family', origin + '/platform/');
  return { grant, attempts };
}
test('家属的发送预览、请求和聊天记录只含授权资料，成功和失败分别记一次用量', async ({ page }) => {
  const { attempts } = await mount(page);
  await navigate(page, 'care-assistant');
  const toggle = page.locator('#family-ai-enabled');
  const label = page.locator('#family-ai-target');
  await expect(label).toContainText('family-model · 剩余 2 次');
  await toggle.check();
  const preview = page.locator('#family-ai-context');
  await preview.locator('summary').click();
  await expect(preview).toContainText('36.6');
  await expect(preview).not.toContainText(/CRS-R|33\.1|报告与评估|手环/);
  await expect(page.locator('#family-ai-sample')).not.toContainText('三类');
  const send = async () => {
    await page.locator('#v-chat [name=question]').fill('上次日常观察记录了什么？');
    await page.locator('[form=v-chat]').click();
  };
  await send();
  await expect(page.locator('.v-thread .assistant-md').last()).toContainText('模型回答只在消息中出现');
  await expect(label).toContainText('family-model · 剩余 1 次');
  await expect(toggle).toBeChecked();
  expect(attempts).toHaveLength(1);
  const { context } = attempts[0];
  expect(context).toMatchObject({ report: [], watch: [] });
  expect(context.care.join(' ')).toContain('36.6');
  const messages = (await demoState(page)).companion.messages;
  expect(messages.at(-1).modelContext).toEqual(context);
  await send();
  await expect(label).toContainText('剩余 0 次');
  await expect(toggle).toBeDisabled();
  expect(attempts).toHaveLength(2);
  const records = await usage(page);
  expect(records).toEqual([
    expect.objectContaining({ id: 'family', model: 'family-model', elapsed: 101, reason: 'HTTP 429' }),
    expect.objectContaining({
      id: 'family',
      model: 'family-model',
      elapsed: 89,
      tokens: 120,
      reason: '',
    }),
  ]);
  expect(JSON.stringify(records)).not.toMatch(/上次日常观察|36\.6|模型回答|详细错误/);
});

test('禁用或缺少家属权限时不展示发送摘要，兼容旧授权和全局剩余额度', async ({ page }) => {
  const { grant, attempts } = await mount(page);
  grant.agents.family.enabled = false;
  await navigate(page, 'care-assistant');
  const toggle = page.locator('#family-ai-enabled');
  const preview = page.locator('#family-ai-context');
  const refresh = page.locator('#family-ai-refresh');
  await expect(page.locator('#family-ai-status')).toContainText('未启用家属助手');
  await expect(toggle).toBeDisabled();
  await expect(preview).toBeHidden();
  grant.agents = {};
  await refresh.click();
  await expect(refresh).toBeEnabled();
  await expect(toggle).toBeDisabled();
  await expect(preview).not.toContainText('36.6');
  delete grant.agents;
  await refresh.click();
  await expect(toggle).toBeEnabled();
  await expect(page.locator('#family-ai-target')).toContainText('default-model · 剩余 7 次');
  await preview.locator('summary').click();
  for (const value of ['CRS-R', '33.1', '36.6']) await expect(preview).toContainText(value);
  expect(attempts).toHaveLength(0);
  expect(await usage(page)).toEqual([]);
});
