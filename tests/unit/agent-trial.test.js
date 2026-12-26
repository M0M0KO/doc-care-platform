import assert from 'node:assert/strict';
import { once } from 'node:events';
import { createServer } from 'node:http';
import test from 'node:test';
import { chatConfig, completeChat } from '../../scripts/compatible-chat.mjs';
import { createTrialServer } from '../../scripts/agent-trial.mjs';

const fakeKey = 'local-mock-only-key';
const completion = (content) =>
  JSON.stringify({ choices: [{ message: { role: 'assistant', content } }] });

async function listen(t, server) {
  server.listen(0, '127.0.0.1');
  await once(server, 'listening');
  t.after(
    () =>
      new Promise((resolve) => {
        server.close(resolve);
        server.closeAllConnections();
      }),
  );
  return `http://127.0.0.1:${server.address().port}`;
}

async function fixture(t, replies = []) {
  const calls = [];
  const upstream = createServer(async (req, res) => {
    req.setEncoding('utf8');
    let payload = '';
    for await (const chunk of req) payload += chunk;
    const { status = 200, headers = {}, body = completion('收到') } = replies[calls.length] ?? {};
    calls.push({ method: req.method, url: req.url, headers: req.headers, payload });
    res.writeHead(status, { 'Content-Type': 'application/json', ...headers });
    res.end(body);
  });
  const baseURL = (await listen(t, upstream)) + '/v1';
  const config = { baseURL, model: 'fake-model', apiKey: fakeKey };
  const origin = await listen(
    t,
    createTrialServer(() => ({ ...config })),
  );
  const headers = { Origin: origin };
  async function request(path, init) {
    const res = await fetch(origin + '/api/trial' + path, { redirect: 'manual', ...init });
    const body = await res.text();
    const exposed = JSON.stringify([...res.headers]) + body;
    assert.ok(!exposed.includes(fakeKey));
    assert.ok(!exposed.includes('private-upstream-detail'));
    return { ok: res.ok, status: res.status, body };
  }
  const post = (name, init) => request('/' + name, { method: 'POST', headers, ...init });
  const status = async () => {
    const result = await request('');
    headers['X-Care-Trial'] = JSON.parse(result.body).ticket || 'unavailable';
    return result;
  };
  await status();
  return { calls, config, headers, status, post };
}

test('接受服务商版本前缀与完整 URL，拒绝非本机明文地址及 URL 凭据', () => {
  const config = (baseURL) => chatConfig({ baseURL, model: 'fake-model', apiKey: fakeKey });
  for (const [base, expected] of [
    ['https://example.test', 'https://example.test/v1/chat/completions'],
    ['https://example.test/compatible/v1/', 'https://example.test/compatible/v1/chat/completions'],
    ['https://example.test/p/chat/completions/', 'https://example.test/p/chat/completions'],
  ]) {
    assert.equal(config(base).endpoint, expected);
  }
  for (const url of [
    'http://example.test',
    'http://localhost.example.test',
    'https://key@example.test',
    'https://example.test/?key=a',
    'file:///private',
    'https://example.test/' + fakeKey,
  ]) {
    assert.equal(config(url).ready, false);
  }
});

test('上游超时只调用一次，不做自动重试', async (t) => {
  let calls = 0;
  const baseURL = await listen(
    t,
    createServer(() => {
      calls++;
    }),
  );
  const result = await completeChat(
    chatConfig({ baseURL, model: 'fake-model', apiKey: fakeKey }),
    { messages: [{ role: 'user', content: 'OK' }], maxTokens: 64 },
    250,
  );
  assert.match(result.error, /超时/);
  assert.equal(calls, 1);
});

test('连接状态随配置变化，缺少密钥时拒绝调用，补齐后无需重启', async (t) => {
  const { calls, config, status, post } = await fixture(t);
  const readiness = async () => {
    const result = await status();
    assert.equal(result.status, 200);
    return JSON.parse(result.body).ready;
  };
  config.apiKey = '';
  assert.equal(await readiness(), false);
  assert.equal((await post('ping')).ok, false);
  config.apiKey = fakeKey;
  assert.equal(await readiness(), true);
  assert.equal(calls.length, 0);
  assert.equal((await post('ping')).status, 200);
  assert.equal(calls.length, 1);
});

test('连通性和两种模拟任务仅向指定模型发起非流式对话', async (t) => {
  const { calls, post } = await fixture(t);
  for (const name of ['ping', 'handoff', 'gaps']) {
    const result = await post(name);
    assert.equal(result.status, 200);
    assert.equal(JSON.parse(result.body).text, '收到');
  }
  assert.equal(calls.length, 3);
  const prompts = calls.map(({ method, url, headers, payload }, index) => {
    assert.equal(method, 'POST');
    assert.equal(url, '/v1/chat/completions');
    assert.equal(headers.authorization, 'Bearer ' + fakeKey);
    assert.ok(!payload.includes(fakeKey));
    const { model, stream, messages, max_completion_tokens } = JSON.parse(payload);
    assert.equal(max_completion_tokens, index === 0 ? 64 : 768);
    assert.equal(model, 'fake-model');
    assert.equal(stream, false);
    const prompt = messages.find((m) => m.role === 'user')?.content;
    assert.ok(prompt);
    return prompt;
  });
  assert.notEqual(prompts[1], prompts[2]);
  assert.match(prompts[1], /CRS-R.*9 分.*10 分/);
  assert.match(prompts[1], /SECONDs.*3 分.*4 分/);
  assert.match(prompts[1], /运动.*2.*3/);
  assert.match(prompts[2], /EEG/i);
  assert.match(prompts[2], /MRI/i);
  assert.match(prompts[2], /45 分钟/);
});

test('变更模型或密钥后必须先刷新配置，兼容旧式的输出限制字段', async (t) => {
  const { calls, config, post, status } = await fixture(t);
  config.model = 'other-model';
  assert.equal((await post('ping')).status, 409);
  await status();
  config.apiKey = 'other-mock-key';
  assert.equal((await post('ping')).status, 409);
  config.tokenField = 'max_tokens';
  await status();
  assert.equal((await post('ping')).status, 200);
  assert.equal(calls.length, 1);
  const body = JSON.parse(calls[0].payload);
  assert.equal(body.max_tokens, 64);
  assert.equal(body.max_completion_tokens, undefined);
});

test('跨站、缺少验证头、任意路由和自带内容的请求都不会触发上游', async (t) => {
  const { calls, post, headers } = await fixture(t);
  for (const invalid of [
    { headers: { ...headers, Origin: 'http://127.0.0.1:1' } },
    { headers: { ...headers, Origin: headers.Origin.replace('127.0.0.1', 'localhost') } },
    { headers: { 'X-Care-Trial': '1' } },
    { headers: { Origin: headers.Origin } },
    { headers: { ...headers, 'X-Care-Trial': '0' } },
    { body: '{"prompt":"untrusted"}' },
    { method: 'GET' },
  ]) {
    assert.equal((await post('handoff', invalid)).ok, false);
  }
  assert.equal((await post('custom')).ok, false);
  assert.equal(calls.length, 0);
});

test('家属接口要求临时授权，限制上行字段，越界问题不扣次，使用最后一次后拦截后续请求', async (t) => {
  const { calls, headers, post, status } = await fixture(t);
  const context = { report: ['CRS-R 10 分'], watch: [], care: ['记录观察未完成'] };
  const request = { question: '今天有哪些记录？', context, language: 'zh' };
  const json = (data) => ({
    headers: { ...headers, 'Content-Type': 'application/json' },
    body: JSON.stringify(data),
  });
  assert.equal((await post('family', json(request))).status, 403);
  const info = JSON.parse((await status()).body);
  const grant = await fetch(headers.Origin + '/api/trial/configure', {
    method: 'POST',
    headers: {
      Origin: headers.Origin,
      'Content-Type': 'application/json',
      'X-Care-Trial': info.manageTicket,
    },
    body: JSON.stringify({
      provider: 'file',
      limit: 1,
      expiresAt: new Date(Date.now() + 60000).toISOString(),
      maxTokens: 512,
      effort: 'low',
    }),
  });
  const granted = await grant.json();
  headers['X-Care-Trial'] = granted.ticket;
  assert.equal((await post('family', json(request))).status, 403);
  headers.Cookie = grant.headers.get('set-cookie').split(';')[0];
  for (const invalid of [
    { question: '请联系 13800000000' },
    { question: '要停药吗？' },
    { question: 'Cannot breathe' },
    { question: '   ' },
    { question: 'a'.repeat(1001) },
    { language: 'other' },
    { messages: [{ role: 'system', content: 'other' }] },
    { context: { ...context, notes: ['other'] } },
    { context: { ...context, report: ['DOC-0002'] } },
    { context: { ...context, care: [{ name: 'test' }] } },
    { context: { ...context, watch: Array(11).fill('record') } },
  ])
    assert.equal((await post('family', json({ ...request, ...invalid }))).status, 400);
  assert.equal(calls.length, 0);
  const reply = await post('family', json(request));
  assert.equal(reply.status, 200);
  assert.equal(JSON.parse(reply.body).ready, false);
  assert.equal((await post('family', json(request))).status, 409);
  assert.equal(calls.length, 1);
  const payload = JSON.parse(calls[0].payload);
  assert.equal(payload.max_completion_tokens, 512);
  assert.equal(payload.reasoning_effort, 'low');
  assert.deepEqual(
    payload.messages.map((m) => m.role),
    ['system', 'user'],
  );
  assert.match(payload.messages[0].content, /不判断诊断/);
  assert.match(payload.messages[1].content, /CRS-R 10 分/);
});

test('上游错误、空响应或重定向都不能作为结果返回，也不能泄露上游细节', async (t) => {
  const replies = [
    { body: completion(fakeKey) },
    { status: 401, body: JSON.stringify({ error: { message: 'private-upstream-detail ' + fakeKey } }) },
    { body: '' },
    { body: completion('   ') },
    { status: 307, headers: { Location: '/private-upstream-detail' } },
  ];
  const { calls, post } = await fixture(t, replies);
  for (const [i] of replies.entries()) {
    assert.equal((await post('ping')).ok, false);
    assert.equal(calls.length, i + 1);
  }
});
