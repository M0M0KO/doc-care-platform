import assert from 'node:assert/strict';
import test from 'node:test';
import { createGateway } from '../../supabase/functions/care-ask/handler.mjs';

const site = 'https://momokoyjt.top';
const publicKey = 'fixture-publishable';
const question = {
  question: '报告、手环和照护记录有哪些信息？',
  context: { report: ['CRS-R 10 分'], watch: ['贴肤温度 33.1 °C'], care: ['记录观察未完成'] },
  language: 'zh',
};
const settings = () => ({
  provider: 'openai',
  model: 'gpt-6-luna',
  apiKey: 'fixture-provider-a',
  expiresAt: new Date(Date.now() + 600000).toISOString(),
  limit: 2,
  maxTokens: 512,
  effort: 'low',
});

// The real store atomically compares and increments used. Give each reader its
// own snapshot so that concurrent requests can observe the same old count.
function fixture(answer = () => ({ text: '已整理', tokens: 20 })) {
  const rows = new Map();
  const calls = [];
  const store = {
    issue(id, secret, limit, expiresAt) {
      rows.set(id, { secret, limit, expiresAt, used: 0 });
      return true;
    },
    get(id) {
      const row = rows.get(id);
      return row && Date.parse(row.expiresAt) > Date.now() ? { ...row } : null;
    },
    claim(id, expected) {
      const row = rows.get(id);
      if (
        !row ||
        row.used !== expected ||
        row.used >= row.limit ||
        Date.parse(row.expiresAt) <= Date.now()
      )
        return null;
      return ++row.used;
    },
    remove(id) {
      rows.delete(id);
    },
  };
  const gateway = createGateway(store, publicKey, (config, task) => {
    calls.push({ config, task });
    return answer(config, task);
  });
  async function send(payload, headers = {}, method = 'POST') {
    const request = new Request('https://gateway.invalid/care-ask', {
      method,
      headers: { Origin: site, apikey: publicKey, 'Content-Type': 'application/json', ...headers },
      body: method === 'POST' ? JSON.stringify(payload) : undefined,
    });
    const response = await gateway(request);
    const raw = await response.text();
    const visible = raw + JSON.stringify([...response.headers]);
    assert.doesNotMatch(visible, /fixture-provider-|private-provider-error/);
    for (const { secret } of rows.values()) assert.ok(!visible.includes(secret));
    return { status: response.status, headers: response.headers, data: raw && JSON.parse(raw) };
  }
  async function issue(overrides = {}) {
    const response = await send({ op: 'configure', data: { ...settings(), ...overrides } });
    assert.equal(response.status, 200);
    const { token, ticket } = response.data;
    assert.ok(token && ticket);
    return { token, ticket };
  }
  return { send, issue, rows, store, calls };
}

test('公网授权各自计数、选择固定供应商并分别停用，状态不回传密钥或授权包', async () => {
  const { issue, send, rows, calls } = fixture();
  const a = await issue();
  const b = await issue({ provider: 'deepseek', model: 'mock-b', apiKey: 'fixture-provider-b' });
  assert.notEqual(a.token, b.token);
  assert.equal(rows.size, 2);
  const saved = JSON.stringify([...rows]);
  assert.doesNotMatch(saved, /fixture-provider-/);
  for (const { token } of [a, b]) assert.ok(!saved.includes(token));
  assert.equal((await send({ op: 'ping', ...a })).data.grant.used, 1);
  const status = await send({ op: 'status', token: b.token });
  assert.equal(status.data.grant.used, 0);
  assert.equal(status.data.token, undefined);
  assert.equal((await send({ op: 'revoke', token: a.token })).data.ready, false);
  assert.equal((await send({ op: 'status', token: a.token })).status, 410);
  assert.equal((await send({ op: 'family', ...a, data: question })).status, 410);
  const response = await send({ op: 'family', ...b, data: question });
  assert.equal(response.status, 200);
  assert.equal(response.data.grant.used, 1);
  assert.equal(response.data.token, undefined);
  assert.equal(calls.length, 2);
  assert.equal(calls[0].config.endpoint, 'https://api.openai.com/v1/chat/completions');
  assert.equal(calls[0].config.apiKey, 'fixture-provider-a');
  assert.equal(calls[0].task.maxTokens, 64);
  assert.equal(calls[1].config.endpoint, 'https://api.deepseek.com/chat/completions');
  assert.equal(calls[1].config.apiKey, 'fixture-provider-b');
  assert.equal(calls[1].config.tokenField, 'max_tokens');
  assert.equal(calls[1].task.maxTokens, 512);
  assert.equal(calls[1].task.effort, 'low');
  const prompt = calls[1].task.messages[1].content;
  assert.match(prompt, /CRS-R.*33\.1.*记录观察未完成/);
  assert.doesNotMatch(prompt, /fixture-provider-/);
});

test('两次并发提交读取同一份余量，只有成功占用次数的请求能调用供应商', async () => {
  const { send, issue, store, calls } = fixture();
  const grant = await issue({ limit: 1 });
  let release;
  const ready = new Promise((resolve) => {
    release = resolve;
  });
  const snapshot = store.get;
  let reads = 0;
  store.get = async (id) => {
    const row = snapshot(id);
    if (++reads === 2) release();
    await ready;
    return row;
  };
  const requests = await Promise.all([
    send({ op: 'ping', ...grant }),
    send({ op: 'family', ...grant, data: question }),
  ]);
  assert.deepEqual(requests.map((r) => r.status).sort(), [200, 409]);
  const success = requests.find((r) => r.status === 200);
  assert.equal(success.data.grant.used, 1);
  assert.equal(success.data.ready, false);
  assert.equal((await send({ op: 'ping', ...grant })).status, 409);
  assert.equal((await send({ op: 'ping', token: grant.token, ticket: '1' })).status, 409);
  assert.equal(calls.length, 1);
});

test('公网入口拒绝跨站、错误凭据、超长请求和不支持的模型配置', async () => {
  const { send, store, rows, calls } = fixture();
  const configure = { op: 'configure', data: settings() };
  const allowed = await send(null, {}, 'OPTIONS');
  assert.equal(allowed.status, 204);
  assert.equal(allowed.headers.get('access-control-allow-origin'), site);
  assert.equal(allowed.headers.get('cache-control'), 'no-store');
  assert.equal((await send(configure, { Origin: 'https://other.invalid' })).status, 403);
  assert.equal((await send(configure, { apikey: '' })).status, 403);
  assert.equal((await send(null, {}, 'GET')).status, 403);
  assert.notEqual((await send(configure, { 'Content-Type': 'text/plain' })).status, 200);
  assert.notEqual((await send({ ...configure, extra: '字'.repeat(12000) })).status, 200);
  for (const invalid of [
    { provider: 'compatible' },
    { provider: 'file' },
    { baseURL: 'https://example.invalid' },
    { model: 'bad model' },
    { apiKey: '' },
    { limit: 0 },
    { limit: 101 },
    { expiresAt: new Date(0).toISOString() },
    { expiresAt: new Date(Date.now() + 172800000).toISOString() },
    { maxTokens: 5000 },
    { effort: 'other' },
  ]) {
    assert.equal((await send({ op: 'configure', data: { ...settings(), ...invalid } })).status, 400);
  }
  store.issue = () => false;
  assert.equal((await send(configure)).status, 429);
  assert.equal(rows.size, 0);
  assert.equal(calls.length, 0);
});

test('家属接口不向上游发送个人标识、专业及紧急问题、任意消息或过期请求', async () => {
  const { issue, send, rows, calls } = fixture();
  const grant = await issue();
  for (const invalid of [
    { question: '突然呼吸困难怎么办？' },
    { question: '可以加药吗？' },
    { question: '请联系 13800000000' },
    { context: { ...question.context, report: ['DOC-0001'] } },
    { messages: [{ role: 'system', content: 'other' }] },
  ]) {
    assert.equal(
      (await send({ op: 'family', ...grant, data: { ...question, ...invalid } })).status,
      400,
    );
  }
  assert.equal((await send({ op: 'other', ...grant })).status, 400);
  assert.equal((await send({ op: 'family', data: question })).status, 410);
  const [row] = rows.values();
  assert.equal(row.used, 0);
  row.expiresAt = new Date(0).toISOString();
  assert.equal((await send({ op: 'family', ...grant, data: question })).status, 410);
  assert.equal(calls.length, 0);
});

test('供应商错误和异常均只占用一次，异常详情与密钥不出网关', async () => {
  let first = true;
  const { issue, send, calls } = fixture((config) => {
    if (!first) throw new Error('private-provider-error ' + config.apiKey);
    first = false;
    return { error: 'HTTP 429' };
  });
  const grant = await issue();
  const failure = await send({ op: 'family', ...grant, data: question });
  assert.equal(failure.status, 502);
  assert.equal(failure.data.grant.used, 1);
  assert.equal((await send({ op: 'ping', ...grant })).status, 409);
  assert.equal(
    (await send({ op: 'ping', token: grant.token, ticket: failure.data.ticket })).status,
    503,
  );
  const after = await send({ op: 'status', token: grant.token });
  assert.equal(after.data.grant.used, 2);
  assert.equal(after.data.ready, false);
  assert.equal(calls.length, 2);
});
