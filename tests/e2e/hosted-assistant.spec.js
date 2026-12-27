import { bundle } from '../../scripts/offline.mjs';
import { test, expect, login, navigate } from './fixtures.js';

const entry = 'https://momokoyjt.top/doc-care-platform/';
const endpoint = 'https://uizilyuvkdossgfalyiv.supabase.co/functions/v1/care-ask';
const apiKey = 'fake-key-standin-for-hosted-e2e';
const token = 'opaque-token-only-for-hosted-e2e';
let html;

test.use({ serviceWorkers: 'block' });
test.beforeAll(async () => {
  html = await bundle('index.html', true);
});

// Intercept every page (including the second tab). No requests reach Pages, Supabase or providers.
function mockSite(address = entry) {
  const calls = [];
  const unexpected = [];
  let grant;
  const headers = {
    'Access-Control-Allow-Origin': new URL(entry).origin,
    'Access-Control-Allow-Headers': 'apikey, content-type',
    'Access-Control-Allow-Methods': 'POST, OPTIONS',
  };
  async function install(page) {
    await page.route('**/*', async (route) => {
      const req = route.request();
      if (req.isNavigationRequest() && req.method() === 'GET' && req.url().split('#')[0] === address) {
        return route.fulfill({ contentType: 'text/html; charset=utf-8', body: html });
      }
      if (req.url() === endpoint && req.method() === 'OPTIONS') {
        return route.fulfill({ status: 204, headers });
      }
      if (req.url() !== endpoint || req.method() !== 'POST') {
        if (req.method() !== 'GET' || ['fetch', 'xhr'].includes(req.resourceType())) {
          unexpected.push([req.method(), req.url()]);
        }
        return route.abort();
      }
      const body = req.postDataJSON();
      calls.push(body);
      const { op, data } = body;
      const respond = (json, status = 200) => route.fulfill({ json, headers, status });
      if (op === 'configure') {
        const { provider, model, expiresAt, limit, effort, maxTokens } = data;
        grant = {
          provider,
          model,
          expiresAt,
          limit,
          effort,
          maxTokens,
          host: 'api.openai.com',
          used: 0,
        };
      } else if (body.token !== token || !grant) {
        return respond({ ready: false }, 403);
      } else if (op === 'revoke') {
        grant = undefined;
        return respond({ ready: false, source: 'paused' });
      } else if (op === 'family' || op === 'ping') {
        if (body.ticket !== String(grant.used) || grant.used >= grant.limit) {
          return respond({ ready: false }, 409);
        }
        grant.used++;
      } else if (op !== 'status') {
        return respond({ ready: false }, 400);
      }
      return respond({
        ...(op === 'configure' && { token }),
        ...(op === 'family' && { text: '**报告变化：**最近两次 CRS-R 是 9 和 10 分。' }),
        ...(op === 'ping' && { text: 'OK' }),
        ready: grant.used < grant.limit,
        source: 'session',
        grant,
        ticket: String(grant.used),
        manageTicket: 'manage',
        host: grant.host,
        model: grant.model,
        elapsed: 100,
      });
    });
  }
  return { install, calls, unexpected };
}

async function expectNoSavedCredentials(page) {
  const saved = await page.evaluate(() =>
    JSON.stringify([
      localStorage,
      sessionStorage,
      document.cookie,
      location.href,
      document.body.innerText,
    ]),
  );
  for (const value of [apiKey, token]) expect(saved).not.toContain(value);
}

async function expectLocalOnly(page) {
  await navigate(page, 'care-assistant');
  await expect(page.locator('#family-ai-status')).toContainText('本标签页生成临时授权');
  await expect(page.locator('#family-ai-enabled')).toBeDisabled();
}

test('域名版授权仅限本标签页，家属问答仅发送模拟摘要，刷新后不沿用', async ({ page }) => {
  const site = mockSite();
  await site.install(page);
  await login(page, '900001', entry);
  await navigate(page, 'admin-settings/api');
  const form = page.locator('#agent-settings');
  const provider = form.locator('[name=provider]');
  await expect(provider.locator('option')).toHaveText(['OpenAI', 'DeepSeek']);
  await provider.selectOption('deepseek');
  await expect(form.locator('[name=baseURL]')).toHaveValue('https://api.deepseek.com');
  await provider.selectOption('openai');
  await expect(form.locator('[name=baseURL]')).not.toBeEditable();
  await form.locator('[name=apiKey]').fill(apiKey);
  await form.locator('[name=limit]').fill('2');
  await form.locator('#agent-configure').click();
  await expect(form.locator('#agent-current')).toContainText('剩余 2 / 2 次');
  await expect(form.locator('[name=apiKey]')).toHaveValue('');
  expect(site.calls[0]).toMatchObject({
    op: 'configure',
    data: { apiKey, provider: 'openai', limit: 2 },
  });
  expect(site.calls[0].data).not.toHaveProperty('baseURL');
  await expectNoSavedCredentials(page);

  const other = await page.context().newPage();
  await site.install(other);
  await login(other, 'family', entry);
  await expectLocalOnly(other);
  await other.close();

  await navigate(page, 'accounts');
  await page.locator('[data-ui=role-demo]').click();
  await page.locator('#demo-identity').selectOption('family');
  await page.locator('#dialog [data-ui=try-role][data-val=family]').click();
  await navigate(page, 'care-assistant');
  const enabled = page.locator('#family-ai-enabled');
  await expect(enabled).toBeEnabled();
  await expect(enabled).not.toBeChecked();
  await enabled.check();
  const question = '请结合报告、手环和日常照护记录梳理最近的变化。';
  await page.locator('#v-chat [name=question]').fill(question);
  await page.locator('[form=v-chat]').click();
  await expect(page.locator('.v-thread .assistant-md strong').last()).toHaveText('报告变化：');
  await expect(page.locator('#family-ai-target')).toContainText('剩余 1 次');
  await expectNoSavedCredentials(page);
  const questions = site.calls.filter(({ op }) => op === 'family');
  expect(questions).toHaveLength(1);
  expect(questions[0]).toMatchObject({ token, ticket: '0', data: { question } });
  const payload = JSON.stringify(questions[0].data);
  for (const value of ['CRS-R', '33.1', '36.6']) expect(payload).toContain(value);
  expect(payload).not.toMatch(/王建国|李秀兰|DOC-\d+|REPORT-\d+/);
  expect(JSON.stringify(site.calls.slice(1))).not.toContain(apiKey);

  await page.reload();
  await expectLocalOnly(page);
  expect(site.unexpected).toEqual([]);
});

test('GPT 演示站按角色预览资料，主站登录后保留角色，链接不传患者信息', async ({ page }) => {
  const url = 'https://doc-care-platform-design.momokoyjt.chatgpt.site/doc-care-platform/';
  const mirror = mockSite(url);
  await mirror.install(page);
  await login(page, '900001', url);
  await navigate(page, 'admin-assistants/volunteer');
  await expect(page.locator('#agent-choice option')).toHaveCount(2);
  await page.locator('#assistant-patient').selectOption('DOC-0002');
  await page.locator('#policy-sources summary').click();
  await expect(page.locator('#policy-example')).toContainText('计划随访');
  await expect(page.locator('#agent-open-key, [name=apiKey]')).toHaveCount(0);
  await expect(page.locator('#policy-test')).toBeHidden();
  const link = page.locator('#agent-console a');
  const target = entry + '#admin-assistants/volunteer';
  await expect(link).toHaveAttribute('href', target);
  await expect(link).toHaveAttribute('rel', 'noopener noreferrer');
  expect(mirror.calls).toHaveLength(0);
  expect(mirror.unexpected).toEqual([]);
  const main = mockSite();
  await main.install(page);
  await page.goto(target);
  await page.locator('[data-ui=fill-demo]').click();
  await page.locator('[form=account-login]').click();
  await expect(page).toHaveURL(target);
  await expect(page.locator('#agent-open-key')).toBeVisible();
  await expect(page.locator('#assistant-patient')).toHaveValue('DOC-0001');
  expect(main.calls).toHaveLength(0);
});

test('同一构建部署到其他域名不显示密钥配置入口', async ({ page }) => {
  const mirror = 'https://example.invalid/doc-care-platform/';
  const site = mockSite(mirror);
  await site.install(page);
  await login(page, '900001', mirror);
  await navigate(page, 'admin-settings');
  await expect(page.locator('#admin-rules')).toBeVisible();
  await expect(page.locator('#agent-settings')).toHaveCount(0);
  expect(site.calls).toEqual([]);
  expect(site.unexpected).toEqual([]);
});
