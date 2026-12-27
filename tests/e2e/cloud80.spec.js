import { bundle } from '../../scripts/offline.mjs';
import { projectUrl } from '../../src/services/demo-project.js';
import { test, expect, login, navigate } from './fixtures.js';

const entry = 'https://momokoyjt.top/doc-care-platform/';
const apiKey = 'fixture-key-cloud80';
const token = 'fixture-grant-cloud80';
const apiDefaults = {
  provider: 'deepseek',
  model: 'deepseek-chat',
  limit: 3,
  maxTokens: 512,
  effort: 'low',
};

test.use({ serviceWorkers: 'block' });

async function openFamilyAssistant(tab) {
  await navigate(tab, 'accounts');
  await tab.locator('[data-ui=role-demo]').click();
  await tab.locator('#demo-identity').selectOption('family');
  await tab.locator('#dialog [data-ui=try-role][data-val=family]').click();
  await expect(tab).toHaveURL(/#care-home$/);
  await navigate(tab, 'care-assistant');
}

test('同一模拟库跨标签读取照护、随访和模型默认值，仅授权标签可发起家属问答', async ({ page }) => {
  const html = await bundle('index.html', true);
  const headers = {
    'Access-Control-Allow-Origin': new URL(entry).origin,
    'Access-Control-Allow-Headers': 'apikey, authorization, content-type',
    'Access-Control-Allow-Methods': 'GET, POST, OPTIONS',
  };
  const writes = [];
  const calls = [];
  const unexpected = [];
  let revision = 1;
  let payload;
  let grant;
  // Both tabs use the Pages bundle, but every request is either fulfilled here or aborted.
  async function openAdmin(tab) {
    await tab.route('**/*', async (route) => {
      const req = route.request();
      const url = new URL(req.url());
      const reply = (json, status = 200) => route.fulfill({ json, status, headers });
      if (req.isNavigationRequest() && req.method() === 'GET' && req.url().split('#')[0] === entry)
        return route.fulfill({ body: html, contentType: 'text/html; charset=utf-8' });
      if (url.origin !== projectUrl) {
        if (['fetch', 'xhr'].includes(req.resourceType())) unexpected.push(req.url());
        return route.abort();
      }
      if (req.method() === 'OPTIONS') return route.fulfill({ status: 204, headers });
      if (url.pathname === '/auth/v1/token' && req.method() === 'POST')
        return reply({ access_token: 'mock-cloud-session' });
      if (url.pathname.startsWith('/rest/v1/')) {
        if (req.headers().authorization !== 'Bearer mock-cloud-session') return reply({}, 401);
        if (url.pathname === '/rest/v1/care_demo' && req.method() === 'GET')
          return reply([
            url.searchParams.get('select') === 'revision' ? { revision } : { revision, payload },
          ]);
        if (url.pathname === '/rest/v1/rpc/save_care_demo' && req.method() === 'POST') {
          const body = req.postDataJSON();
          writes.push(body);
          if (body.expected !== revision) return reply({}, 409);
          payload = body.snapshot;
          return reply(++revision);
        }
      }
      if (url.pathname === '/functions/v1/care-ask' && req.method() === 'POST') {
        const body = req.postDataJSON();
        const { op, data } = body;
        calls.push(body);
        if (op === 'configure') {
          grant = { ...apiDefaults, expiresAt: data.expiresAt, host: 'api.deepseek.com', used: 0 };
        } else if (!grant || body.token !== token) return reply({}, 403);
        else if (op === 'family' && body.ticket === String(grant.used)) grant.used++;
        else if (op !== 'status') return reply({}, 400);
        return reply({
          ...(op === 'configure' && { token }),
          ...(op === 'family' && { text: '**模拟答复**' }),
          ready: grant.used < grant.limit,
          source: 'session',
          grant,
          ticket: String(grant.used),
          manageTicket: 'manage',
          host: grant.host,
          model: grant.model,
        });
      }
      unexpected.push(req.url());
      return route.abort();
    });
    await login(tab, '900001', entry);
    await navigate(tab, 'admin-settings/sync');
    await tab.locator('#cloud-mail').fill('admin@example.invalid');
    await tab.locator('#cloud-pass').fill('fixture-password');
    await tab.locator('#cloud-on').click();
    await expect(tab.locator('#cloud-off')).toBeVisible();
  }

  const second = await page.context().newPage();
  await openAdmin(page);
  await openAdmin(second);
  await navigate(page, 'admin-settings');
  await page.locator('#admin-rules [name=missingMinutes]').fill('23');
  await page.locator('[form=admin-rules]').click();
  await expect.poll(() => payload?.sharedSettings?.careRules?.missingMinutes).toBe(23);
  await navigate(page, 'admin-settings/limits');
  await page.locator('#coord-settings [name=callback]').fill('14:35');
  await page.locator('#coord-settings [name=reviewHours]').fill('17');
  await page.locator('[form=coord-settings]').click();
  await expect
    .poll(() => payload.sharedSettings.preferences)
    .toMatchObject({
      callback: '14:35',
      waitHours: { review: 17 },
    });
  await navigate(page, 'admin-settings/api');
  const form = page.locator('#agent-settings');
  await form.locator('[name=provider]').selectOption(apiDefaults.provider);
  await form.locator('[name=apiKey]').fill(apiKey);
  await form.locator('[name=model]').fill(apiKey);
  await form.locator('#agent-save-defaults').click();
  await expect(form.locator('#agent-defaults-status')).toContainText('密钥');
  expect(payload.sharedSettings.apiDefaults).toBeUndefined();
  await form.locator('[name=model]').fill(apiDefaults.model);
  await form.locator('[name=limit]').fill('3');
  await form.locator('#agent-fields details > summary').click();
  await form.locator('[name=effort]').selectOption(apiDefaults.effort);
  await form.locator('[name=maxTokens]').fill('512');
  await form.locator('#agent-save-defaults').click();
  await expect.poll(() => payload.sharedSettings.apiDefaults).toEqual(apiDefaults);
  expect(calls).toEqual([]);

  await second.bringToFront();
  await second.evaluate(() => window.dispatchEvent(new Event('focus')));
  await second.locator('#cloud-read').click();
  await expect(second.locator('#cloud-read')).toBeHidden();
  await navigate(second, 'admin-settings');
  await expect(second.locator('#admin-rules [name=missingMinutes]')).toHaveValue('23');
  await navigate(second, 'admin-settings/limits');
  await expect(second.locator('#coord-settings [name=callback]')).toHaveValue('14:35');
  await expect(second.locator('#coord-settings [name=reviewHours]')).toHaveValue('17');
  await navigate(second, 'admin-settings/api');
  const restored = second.locator('#agent-settings');
  for (const [field, value] of Object.entries(apiDefaults))
    await expect(restored.locator('[name=' + field + ']')).toHaveValue(String(value));
  await expect(restored.locator('[name=apiKey]')).toHaveValue('');
  await restored.locator('[name=apiKey]').fill(apiKey);
  await restored.locator('#agent-configure').click();
  await expect(restored.locator('#agent-current')).toContainText('剩余 3 / 3 次');
  expect(calls[0]).toMatchObject({ op: 'configure', data: { ...apiDefaults, apiKey } });
  await openFamilyAssistant(page);
  await expect(page.locator('#family-ai-status')).toContainText('本标签页生成临时授权');
  await expect(page.locator('#family-ai-enabled')).toBeDisabled();

  // Force a new shared write while a private grant is live.
  await navigate(second, 'admin-settings');
  await second.locator('#admin-rules [name=missingMinutes]').fill('25');
  await second.locator('[form=admin-rules]').click();
  await expect.poll(() => payload.sharedSettings.careRules.missingMinutes).toBe(25);
  await openFamilyAssistant(second);
  const enabled = second.locator('#family-ai-enabled');
  await expect(enabled).toBeEnabled();
  await enabled.check();
  await second.locator('#v-chat [name=question]').fill('本次报告有哪些记录？');
  await second.locator('[form=v-chat]').click();
  await expect(second.locator('.v-thread .assistant-md strong').last()).toHaveText('模拟答复');
  expect(calls.filter(({ op }) => op === 'family')).toHaveLength(1);
  expect(JSON.stringify(calls.slice(1))).not.toContain(apiKey);
  expect(payload.sharedSettings.apiDefaults).toEqual(apiDefaults);
  expect(writes.map(({ expected }) => expected)).toEqual(writes.map((_, i) => i + 1));
  const saved = await second.evaluate(() => JSON.stringify([localStorage, sessionStorage]));
  for (const secret of [apiKey, token, 'fixture-password']) {
    expect(JSON.stringify(writes)).not.toContain(secret);
    expect(saved).not.toContain(secret);
  }
  expect(unexpected).toEqual([]);
  await second.close();
});
