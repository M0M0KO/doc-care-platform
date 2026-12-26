import test from 'node:test';
import assert from 'node:assert/strict';
import { createTrialAccess } from '../../scripts/trial-access.mjs';

const start = Date.parse('2026-12-20T10:00:00Z');
const task = { messages: [], maxTokens: 768 };
function setup(t) {
  let now = start;
  const file = {
    baseURL: 'https://site.example/v1',
    model: 'local-file-model',
    apiKey: 'fake-file-secret',
  };
  const access = createTrialAccess(
    () => file,
    () => now,
  );
  t.after(access.forget);
  const input = {
    provider: 'openai',
    baseURL: 'https://api.openai.com/v1',
    model: 'gpt-6-luna',
    apiKey: 'fake-trial-secret',
    limit: 2,
    expiresAt: new Date(start + 60000).toISOString(),
    maxTokens: 1024,
    effort: 'low',
  };
  return {
    access,
    input,
    file,
    advance: () => {
      now += 60000;
    },
  };
}

test('授权到期和停用立即拦截旧请求，不会切回文件密钥或重新计数', (t) => {
  const { access, input, advance } = setup(t);
  const fileTicket = access.view().ticket;
  const { cookie } = access.update(input);
  assert.match(cookie, /HttpOnly; SameSite=Strict/);
  assert.equal(access.accepts(), false);
  assert.equal(access.accepts(cookie.split(';')[0]), true);
  const before = access.view();
  assert.equal(before.grant.used, 0);
  assert.ok(access.claim(task, fileTicket).error);
  assert.equal(access.view().grant.used, 0);
  const run = access.claim(task, before.ticket);
  assert.equal(run.task.maxTokens, 1024);
  assert.equal(run.task.effort, 'low');
  assert.equal(access.view().grant.used, 1);
  assert.ok(access.claim(task, before.ticket).error);
  const ticket = access.view().ticket;
  advance();
  assert.equal(access.view().ready, false);
  assert.match(access.claim(task, ticket).error, /到期/);
  access.update(null);
  assert.equal(access.view().source, 'paused');
  assert.equal(access.view().grant, undefined);
  assert.ok(access.claim(task, fileTicket).error);
  assert.doesNotMatch(JSON.stringify(access.view()), /fake-.*secret/);
});

test('沿用本机配置时不能用表单改写凭据目的地，文件变更需要重新授权', (t) => {
  const { access, input, file } = setup(t);
  const override = { ...input, provider: 'file', baseURL: 'https://other.example' };
  access.update(override);
  const state = access.view();
  assert.equal(state.host, 'site.example');
  assert.equal(state.model, file.model);
  const request = access.claim(task, state.ticket);
  assert.equal(request.config.endpoint, 'https://site.example/v1/chat/completions');
  assert.equal(request.config.apiKey, file.apiKey);
  const previous = access.view();
  file.baseURL = 'https://new.example';
  assert.ok(access.claim(task, previous.ticket).error);
  assert.equal(access.view().ready, false);
});

test('无效配置不可替换生效中的授权，次数用尽前后都不回传密钥', (t) => {
  const { access, input } = setup(t);
  access.update({ ...input, limit: 1 });
  const original = access.view();
  for (const change of [
    { limit: 0 },
    { limit: 1.2 },
    { limit: 1001 },
    { expiresAt: new Date(start).toISOString() },
    { expiresAt: new Date(start + 31 * 86400000).toISOString() },
    { maxTokens: 127 },
    { maxTokens: 4097 },
    { effort: 'invalid' },
    { provider: 'unknown' },
    { provider: 'compatible', baseURL: 'http://example.test' },
    { apiKey: '' },
  ]) {
    assert.ok(access.update({ ...input, ...change }).error);
    assert.deepEqual(access.view(), original);
  }
  assert.doesNotMatch(JSON.stringify(original), /fake-.*secret/);
  assert.ok(access.claim(task, original.ticket).config);
  assert.equal(access.view().ready, false);
  assert.match(access.claim(task, original.ticket).error, /用完/);
  assert.doesNotMatch(JSON.stringify(access.view()), /fake-.*secret/);
});

test('内置服务商固定地址，连接测试和交班草稿分开控制推理和长度', (t) => {
  const { access, input } = setup(t);
  for (const [provider, endpoint, field] of [
    ['openai', 'https://api.openai.com/v1/chat/completions', 'max_completion_tokens'],
    ['deepseek', 'https://api.deepseek.com/chat/completions', 'max_tokens'],
  ]) {
    access.update({ ...input, provider, baseURL: 'https://invalid.example' });
    const call = access.claim({ ...task, maxTokens: 64 }, access.view().ticket, true);
    assert.equal(call.config.endpoint, endpoint);
    assert.equal(call.config.tokenField, field);
    assert.equal(call.task.maxTokens, 64);
    assert.equal(call.task.effort, 'none');
  }
});
