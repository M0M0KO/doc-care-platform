import assert from 'node:assert/strict';
import { once } from 'node:events';
import { createServer } from 'node:http';
import test from 'node:test';
import { createTrialServer } from '../../scripts/agent-trial.mjs';
import { defaultAgents } from '../../scripts/care-agents.mjs';
import { createGateway } from '../../supabase/functions/care-ask/handler.mjs';

const apiKey = 'mock-credential-private';
const prompt = '先按时间排序';
const clinical = {
  id: 'clinical',
  language: 'zh',
  question: '',
  context: { clinical: ['虚构病史摘要'] },
};
const family = {
  language: 'zh',
  question: '本周有哪些记录？',
  context: { care: ['记录两次观察'], report: [], watch: [] },
};

function config() {
  const agents = defaultAgents();
  agents.clinical = {
    ...agents.clinical,
    model: 'summary-v2',
    effort: 'none',
    limit: 1,
    maxTokens: 256,
    scopes: ['clinical'],
    prompt,
  };
  agents.family = {
    ...agents.family,
    model: 'brief-v1',
    effort: 'high',
    limit: 1,
    maxTokens: 1024,
    scopes: ['care'],
    prompt,
  };
  agents.scales.enabled = false;
  return {
    provider: 'openai',
    model: 'main-v1',
    apiKey,
    limit: 4,
    expiresAt: new Date(Date.now() + 600000).toISOString(),
    maxTokens: 512,
    effort: 'low',
    agents,
  };
}

function hosted() {
  const rows = new Map();
  const calls = [];
  const store = {
    issue(id, secret, cap) {
      rows.set(id, { secret, cap, used: 0, agentUsed: {} });
      return true;
    },
    get(id) {
      return structuredClone(rows.get(id));
    },
    claim(id, used, counters) {
      const row = rows.get(id);
      if (!row || used !== row.used || used >= row.cap) return;
      if (counters) row.agentUsed = counters;
      return ++row.used;
    },
    remove(id) {
      rows.delete(id);
    },
  };
  const gateway = createGateway(store, 'mock-publishable', (config, task) => {
    calls.push({ config, task });
    return config.model === 'failure' ? { error: 'HTTP 429' } : { text: '完成', tokens: 13 };
  });
  async function send(op, data, token, ticket) {
    const res = await gateway(
      new Request('https://mock.invalid/', {
        method: 'POST',
        headers: {
          origin: 'https://momokoyjt.top',
          apikey: 'mock-publishable',
          'Content-Type': 'application/json',
        },
        body: JSON.stringify({ op, data, token, ticket }),
      }),
    );
    const result = await res.json();
    assert.ok(!JSON.stringify(result).includes(apiKey));
    return { ...result, status: res.status };
  }
  return { send, rows, calls };
}

test('多智能体授权包隔离模型和提示，代理不可覆盖范围、消耗其他工具次数或重放', async () => {
  const { send, calls, rows } = hosted();
  const settings = config();
  for (const policy of Object.values(settings.agents)) policy.prompt ||= prompt.repeat(70);
  const access = await send('configure', settings);
  assert.equal(access.status, 200);
  const { token, ticket } = access;
  assert.ok(token.length > 4096);
  assert.ok(!JSON.stringify([...rows.values()]).includes(prompt));
  assert.equal(access.grant.agents.clinical.prompt, prompt);
  for (const payload of [
    { ...clinical, id: 'missing' },
    { ...clinical, id: 'family' },
    { ...clinical, id: 'scales', context: { scales: ['已核对'] } },
    { ...clinical, context: { care: ['篡改资料范围'] } },
    { ...clinical, model: 'untrusted' },
    { ...clinical, question: '姓名：演示' },
  ])
    assert.notEqual((await send('agent', payload, token, ticket)).status, 200);
  assert.equal(
    (
      await send(
        'family',
        { ...family, context: { ...family.context, watch: ['贴肤温度'] } },
        token,
        ticket,
      )
    ).status,
    403,
  );
  assert.equal(calls.length, 0);
  const pair = await Promise.all([
    send('agent', clinical, token, ticket),
    send('agent', clinical, token, ticket),
  ]);
  assert.deepEqual(pair.map((r) => r.status).sort(), [200, 409]);
  const first = pair.find((r) => r.status === 200);
  assert.equal(first.model, 'summary-v2');
  assert.equal(first.grant.model, 'main-v1');
  assert.equal(first.grant.agents.clinical.prompt, '');
  assert.deepEqual(first.grant.agentUsed, { clinical: 1 });
  assert.equal(calls[0].config.model, 'summary-v2');
  assert.equal(calls[0].task.maxTokens, 256);
  assert.equal(calls[0].task.effort, 'none');
  assert.ok(calls[0].task.messages[1].content.includes(prompt));
  assert.equal((await send('agent', clinical, token, first.ticket)).status, 409);
  assert.equal((await send('family', family, token, ticket)).status, 409);
  const second = await send('family', family, token, first.ticket);
  assert.equal(second.status, 200);
  assert.equal(calls[1].config.model, 'brief-v1');
  assert.equal(calls[1].task.maxTokens, 512);
  assert.equal(calls[1].task.effort, 'high');
  assert.ok(calls[1].task.messages[1].content.includes(prompt));
  assert.ok(!calls[1].task.messages[0].content.includes(prompt));
  assert.equal((await send('family', family, token, second.ticket)).status, 409);
  const ping = await send('ping', undefined, token, second.ticket);
  assert.equal(ping.grant.used, 3);
  assert.deepEqual(ping.grant.agentUsed, { clinical: 1, family: 1 });
  const last = await send('agent', { ...clinical, id: 'handover' }, token, ping.ticket);
  assert.equal(last.ready, false);
  assert.equal(calls[3].config.model, 'main-v1');
  assert.equal(calls[3].task.effort, 'low');
  assert.deepEqual((await send('status', undefined, token)).grant.agentUsed, {
    clinical: 1,
    family: 1,
    handover: 1,
  });
  assert.equal(calls.length, 4);
});

test('没有策略的旧授权不能调用新工具，未授予家属权限时禁用旧入口，失败占用独立次数', async () => {
  const { send, calls } = hosted();
  const settings = config();
  const { agents, ...old } = settings;
  const legacy = await send('configure', old);
  assert.equal((await send('agent', clinical, legacy.token, legacy.ticket)).status, 403);
  for (const bad of [{ scopes: ['watch'] }, { unknown: true }, { prompt: apiKey }, { model: apiKey }]) {
    const request = { ...settings, agents: { clinical: { ...agents.clinical, ...bad } } };
    assert.equal((await send('configure', request)).status, 400);
  }
  settings.agents = { clinical: { ...agents.clinical, model: 'failure' } };
  const { token, ticket } = await send('configure', settings);
  assert.equal((await send('family', family, token, ticket)).status, 403);
  const failure = await send('agent', clinical, token, ticket);
  assert.equal(failure.status, 502);
  assert.deepEqual(failure.grant.agentUsed, { clinical: 1 });
  assert.equal((await send('agent', clinical, token, failure.ticket)).status, 409);
  assert.equal(calls.length, 1);
});

async function listen(t, server) {
  server.listen(0, '127.0.0.1');
  await once(server, 'listening');
  t.after(() => server.close());
  return 'http://127.0.0.1:' + server.address().port;
}

test('本机动态请求仅允许临时授权浏览器，原交班样例也使用同一智能体上限', async (t) => {
  const calls = [];
  const baseURL = await listen(
    t,
    createServer(async (req, res) => {
      let json = '';
      for await (const chunk of req) json += chunk;
      calls.push(JSON.parse(json));
      res.end(JSON.stringify({ choices: [{ message: { content: '整理完成' } }] }));
    }),
  );
  const origin = await listen(
    t,
    createTrialServer(() => ({ model: 'file-demo', baseURL, apiKey })),
  );
  const headers = { origin, 'Content-Type': 'application/json' };
  async function run(path, body, ticket) {
    const res = await fetch(
      origin + '/api/trial' + path,
      ticket
        ? {
            method: 'POST',
            headers: { ...headers, 'X-Care-Trial': ticket },
            body: JSON.stringify(body),
          }
        : { headers },
    );
    const result = await res.json();
    assert.ok(!JSON.stringify(result).includes(apiKey));
    return { ...result, status: res.status, cookie: res.headers.get('set-cookie')?.split(';')[0] };
  }
  const before = await run('');
  assert.equal((await run('/agent', clinical, before.ticket)).status, 403);
  const settings = config();
  settings.provider = 'file';
  settings.agents.handover.limit = 1;
  const access = await run('/configure', settings, before.manageTicket);
  assert.equal(access.status, 200);
  assert.equal((await run('/agent', clinical, access.ticket)).status, 403);
  headers.cookie = access.cookie;
  const state = await run('/agent');
  assert.equal(state.grant.agents.clinical.prompt, '');
  const first = await run('/agent', clinical, state.ticket);
  assert.equal(first.status, 200);
  assert.equal(calls[0].model, 'summary-v2');
  assert.equal(calls[0].max_completion_tokens, 256);
  assert.equal(calls[0].reasoning_effort, 'none');
  assert.equal((await run('/agent', clinical, first.ticket)).status, 409);
  const second = await run('/handoff', undefined, first.ticket);
  assert.equal(second.status, 200);
  assert.equal((await run('/gaps', undefined, second.ticket)).status, 409);
  assert.equal((await run('/agent', { ...clinical, id: 'handover' }, second.ticket)).status, 409);
  assert.equal((await run('/family', family, second.ticket)).status, 200);
  assert.deepEqual((await run('/agent')).grant.agentUsed, { clinical: 1, handover: 1, family: 1 });
  settings.agents.handover.enabled = false;
  const disabled = await run('/configure', settings, access.manageTicket);
  headers.cookie = disabled.cookie;
  assert.equal((await run('/handoff', undefined, disabled.ticket)).status, 403);
  assert.equal(calls.length, 3);
});
