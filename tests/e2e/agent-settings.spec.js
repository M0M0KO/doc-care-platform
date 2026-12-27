import { once } from 'node:events';
import { createServer } from 'node:http';
import { createTrialServer } from '../../scripts/agent-trial.mjs';
import { test, expect, login, navigate } from './fixtures.js';

async function listen(server) {
  server.listen(0, '127.0.0.1');
  await once(server, 'listening');
  return 'http://127.0.0.1:' + server.address().port;
}

test('本地演示从系统设置授权，在智能体页原地管理，保留患者和资料日期', async ({ page }) => {
  const app = createTrialServer(
    () => {
      throw Error('不得读取本机配置');
    },
    Date.now,
    { platformRoot: true },
  );
  try {
    const base = (await listen(app)) + '/';
    await login(page, '900001', base);
    await page.locator('.rail-main[data-val=settings]').click();
    await page.locator('#branch-settings [data-val=api]').click();
    await expect(page).toHaveURL(base + '#admin-settings/api');
    const form = page.locator('#agent-settings');
    const key = form.locator('[name=apiKey]');
    const current = form.locator('#agent-current');
    await expect(key).toHaveAttribute('type', 'password');
    await expect(form.locator('[value=file], #agent-trial-link')).toHaveCount(0);
    await expect(current).toContainText('未配置');
    await form.locator('[name=model]').fill('test-demo-model');
    const sample = 'mock-only-demo-key';
    await key.fill(sample);
    await form.locator('#agent-configure').click();
    await expect(current).toContainText('剩余 10 / 10 次');
    await expect(key).toHaveValue('');
    expect(await page.evaluate(() => JSON.stringify([localStorage, sessionStorage]))).not.toContain(
      sample,
    );
    await navigate(page, 'admin-assistants');
    const patient = page.locator('#assistant-patient');
    const visit = page.locator('#assistant-visit');
    await patient.selectOption('DOC-0002');
    const selected = await visit.inputValue();
    const toggle = page.locator('#agent-open-key');
    await toggle.click();
    await expect(toggle).toHaveAttribute('aria-expanded', 'true');
    await expect(toggle).toContainText('收起配置');
    await expect(page.locator('#policy-test')).toBeDisabled();
    await expect(current).toContainText('test-demo-model');
    await expect(key).toHaveValue('');
    await form.locator('#agent-revoke').click();
    await expect(current).toContainText('已停用');
    await form.locator('#agent-agents').click();
    await expect(form).toHaveCount(0);
    await expect(toggle).toHaveAttribute('aria-expanded', 'false');
    await expect(page.locator('#policy-active')).toContainText('配置 API Key');
    await expect(patient).toHaveValue('DOC-0002');
    await expect(visit).toHaveValue(selected);
    await expect(page).toHaveURL(base + '#admin-assistants');
    expect((await page.goto(base + 'try.html')).ok()).toBe(true);
  } finally {
    app.close();
    app.closeAllConnections();
  }
});

test('静态本机预览说明如何开启模型配置，不接收 API Key', async ({ page }) => {
  await login(page, '900001');
  await navigate(page, 'admin-settings/api');
  await expect(page.locator('#main')).toContainText('npm run demo');
  await expect(page.locator('[name=apiKey]')).toHaveCount(0);
});

test('管理员配置的本机限额由连通测试与交班草稿共用，浏览器不留密钥', async ({ page }) => {
  const calls = [];
  const key = 'mock-settings-key-local-only';
  const model = 'mock-care-model';
  const upstream = createServer(async (req, res) => {
    req.setEncoding('utf8');
    let payload = '';
    for await (const chunk of req) payload += chunk;
    calls.push({
      path: req.url,
      authorization: req.headers.authorization,
      payload: JSON.parse(payload),
    });
    const content = calls.length === 1 ? 'OK' : '**已记录的变化：**运动分项有变化';
    res.writeHead(200, { 'Content-Type': 'application/json' });
    res.end(JSON.stringify({ choices: [{ message: { content } }] }));
  });
  const app = createTrialServer(() => ({}));
  try {
    const base = await listen(app);
    const url = (await listen(upstream)) + '/v1';
    await page.goto(base + '/platform/#admin-settings/api');
    await page.locator('[data-ui="fill-demo"]').click();
    await page.locator('[form="account-login"]').click();
    await expect(page).toHaveURL(/#admin-settings\/api$/);
    const form = page.locator('#agent-settings');
    const field = (name) => form.locator('[name="' + name + '"]');
    const current = page.locator('#agent-current');
    const ping = page.locator('#agent-ping');
    const checkSecret = async () => {
      await expect(field('apiKey')).toHaveValue('');
      expect(await page.content()).not.toContain(key);
      expect(await page.evaluate(() => JSON.stringify([localStorage, sessionStorage]))).not.toContain(
        key,
      );
    };
    await expect(field('provider')).toHaveValue('openai');
    await expect(field('baseURL')).toHaveValue('https://api.openai.com/v1');
    await field('apiKey').fill('discard-when-provider-changes');
    await field('provider').selectOption('compatible');
    await expect(field('apiKey')).toHaveValue('');
    await field('baseURL').fill(url);
    await field('model').fill(model);
    await expect(field('apiKey')).toHaveAttribute('type', 'password');
    await field('apiKey').fill(key);
    await field('limit').fill('2');
    await expect(field('expiresAt')).not.toHaveValue('');
    await page.locator('#agent-configure').click();
    await expect(current).toContainText(model);
    await expect(current).toContainText('剩余 2 / 2 次');
    await checkSecret();
    await page.reload();
    await expect(current).toContainText(model);
    await checkSecret();
    await expect(page.locator('#agent-trial-link')).toHaveAttribute('href', '/');
    expect(calls).toHaveLength(0);

    await ping.click();
    await expect(page.locator('#agent-status')).toContainText('已连通');
    await expect(current).toContainText('剩余 1 / 2 次');
    expect(calls).toHaveLength(1);
    const opened = page.context().waitForEvent('page');
    await page.locator('#agent-trial-link').click();
    const trial = await opened;
    await expect(trial).toHaveURL(base + '/');
    await trial.locator('#handoff').click();
    await trial.locator('#run').click();
    await expect(trial.locator('#draft strong')).toHaveText('已记录的变化：');
    await expect(trial.locator('#run')).toBeDisabled();
    await expect(trial.locator('#ping')).toBeDisabled();
    await trial.reload();
    await expect(trial.locator('#run')).toBeDisabled();
    await trial.close();
    expect(calls).toHaveLength(2);
    for (const call of calls) {
      expect(call.path).toBe('/v1/chat/completions');
      expect(call.authorization).toBe('Bearer ' + key);
      expect(call.payload.model).toBe(model);
      expect(JSON.stringify(call.payload)).not.toContain(key);
    }
    await page.locator('#agent-refresh').click();
    await expect(current).toContainText('剩余 0 / 2 次');
    await expect(ping).toBeDisabled();
    await page.locator('#agent-revoke').click();
    await expect(current).toContainText('已停用');
    await expect(current).not.toContainText(model);
    await checkSecret();
    expect(calls).toHaveLength(2);
  } finally {
    for (const server of [app, upstream]) {
      server.close();
      server.closeAllConnections();
    }
  }
});

test('已有本机文件可直接限次，失败照常计次，服务端按时拦截并保留已生成内容', async ({ page }) => {
  let now = Date.now();
  let calls = 0;
  const upstream = createServer((req, res) => {
    req.resume();
    calls++;
    if (calls === 1) res.writeHead(429).end();
    else res.end(JSON.stringify({ choices: [{ message: { content: '**待核对事项：**手环记录' } }] }));
  });
  const local = { baseURL: await listen(upstream), model: 'file-sample', apiKey: 'fake-file-test-only' };
  const service = createTrialServer(
    () => local,
    () => now,
  );
  try {
    const base = await listen(service);
    await login(page, '900001', base + '/platform/');
    await navigate(page, 'admin-settings/api');
    await expect(page.locator('#agent-settings [name=provider]')).toHaveValue('file');
    await expect(page.locator('#agent-settings [name=apiKey]')).toBeHidden();
    await page.locator('#agent-configure').click();
    await expect(page.locator('#agent-current')).toContainText('剩余 10 / 10 次');
    await page.goto(base);
    await page.locator('#ping').click();
    await expect(page.locator('#budget')).toContainText('剩余 9 / 10 次');
    await page.locator('#run').click();
    await expect(page.locator('#draft strong')).toHaveText('待核对事项：');
    await page.locator('#refresh').click();
    await expect(page.locator('#run')).toBeEnabled();
    await expect(page.locator('#draft strong')).toHaveText('待核对事项：');
    now += 3600001;
    await page.locator('#ping').click();
    await expect(page.locator('#pingStatus')).toContainText('已到期');
    await expect(page.locator('#run')).toBeDisabled();
    expect(calls).toBe(2);
  } finally {
    for (const server of [service, upstream]) {
      server.close();
      server.closeAllConnections();
    }
  }
});

test('工作人员无法进入管理员的本机模型配置', async ({ page }) => {
  const app = createTrialServer(() => ({}));
  try {
    await login(page, 'staff', (await listen(app)) + '/platform/');
    await navigate(page, 'admin-settings', 'work-today');
    await expect(page.locator('#agent-settings, #agent-configure, [name="apiKey"]')).toHaveCount(0);
  } finally {
    app.close();
    app.closeAllConnections();
  }
});
