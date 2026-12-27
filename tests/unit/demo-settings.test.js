import assert from 'node:assert/strict';
import test from 'node:test';
import { cleanApiDefaults, cleanSharedSettings } from '../../src/services/demo-settings.js';

const careRules = { missingMinutes: 15, removedMinutes: 30, callMinutes: 60, careIntervalMinutes: 120 };
const preferences = {
  callback: '09:45',
  shortcuts: false,
  waitHours: { reply: 1, review: 720, handover: 3 },
};
const apiDefaults = {
  provider: 'openai',
  model: 'model-A.B:1_x',
  limit: 1,
  maxTokens: 768,
  effort: 'auto',
};

test('设置往返只包含已知字段，不沿用账户、授权包、密钥、对话、提示词或自定义地址', () => {
  const source = {
    careRules: { ...careRules, staffAccount: 'private' },
    preferences: {
      ...preferences,
      profile: 'private',
      waitHours: { ...preferences.waitHours, notes: 'private' },
    },
    apiDefaults: {
      ...apiDefaults,
      apiKey: 'private',
      token: 'private',
      baseURL: 'private',
      expiresAt: 'private',
      agents: { family: { prompt: 'private' } },
      usage: 30,
    },
    account: 'private',
    history: ['private'],
    password: 'private',
  };
  const clean = cleanSharedSettings(source);
  assert.deepEqual(clean, { careRules, preferences, apiDefaults });
  assert.deepEqual(cleanSharedSettings(JSON.parse(JSON.stringify(clean))), clean);
  assert.notEqual(clean.preferences.waitHours, source.preferences.waitHours);
  assert.notEqual(clean.apiDefaults, source.apiDefaults);
  assert.equal(source.apiDefaults.apiKey, 'private');
});

test('旧快照或异常对象不覆盖本地初始值，继承的属性不进入共享设置', () => {
  for (const value of [null, undefined, true, 4, 'demo', [], {}, Object.create({ apiDefaults })]) {
    assert.deepEqual(cleanSharedSettings(value), {});
    assert.equal(cleanApiDefaults(value), null);
  }
  assert.equal(cleanApiDefaults(Object.create(apiDefaults)), null);
  assert.deepEqual(cleanSharedSettings({ apiDefaults: [], preferences: null, careRules: true }), {});
});

test('手表和照护提醒四项同时校验，回拨等待不能小于两项手表提醒', () => {
  for (const field of Object.keys(careRules)) {
    for (const n of [0, 10081, 1.25, '1', null, undefined]) {
      const invalid = { ...careRules, [field]: n };
      assert.deepEqual(cleanSharedSettings({ careRules: invalid, preferences }), { preferences });
    }
  }
  for (const invalid of [{ missingMinutes: 61 }, { removedMinutes: 61 }]) {
    assert.deepEqual(cleanSharedSettings({ careRules: { ...careRules, ...invalid } }), {});
  }
  const upper = { ...careRules, missingMinutes: 1, removedMinutes: 10080, callMinutes: 10080 };
  assert.deepEqual(cleanSharedSettings({ careRules: upper }), { careRules: upper });
});

test('随访偏好按项校验，保留关闭状态和合法的单项时限', () => {
  const clean = (value) => cleanSharedSettings({ preferences: value }).preferences;
  assert.deepEqual(clean({ callback: '23:59' }), { callback: '23:59' });
  assert.deepEqual(clean({ callback: '00:00' }), { callback: '00:00' });
  assert.deepEqual(clean({ shortcuts: false }), { shortcuts: false });
  assert.deepEqual(clean({ shortcuts: true }), { shortcuts: true });
  assert.deepEqual(
    clean({ callback: '24:00', shortcuts: 1, waitHours: { review: 0, reply: 12, handover: 721 } }),
    { waitHours: { reply: 12 } },
  );
  for (const callback of ['9:00', '11:60', '00:00:00', ['08:00'], null]) {
    assert.equal(
      clean({ callback, shortcuts: 'false', waitHours: { reply: '1', handover: 2.4 } }),
      undefined,
    );
  }
});

test('API 默认参数必须五项齐全，服务商、模型、用量及推理强度均有边界', () => {
  for (const field of Object.keys(apiDefaults))
    assert.equal(cleanApiDefaults({ ...apiDefaults, [field]: undefined }), null);
  for (const [field, values] of Object.entries({
    provider: ['other', 'compatible', 'OPENAI', ['openai']],
    model: ['sk-abc123', 'Sk-abc123', 'not allowed', 'bad/name', '_demo', 'a'.repeat(97), ['a'], ''],
    limit: [0, 101, 2.5, '4'],
    maxTokens: [127, 4097, 128.5, '256'],
    effort: ['extreme', 1, ['low']],
  })) {
    for (const v of values) assert.equal(cleanApiDefaults({ ...apiDefaults, [field]: v }), null);
  }
  for (const effort of ['auto', 'none', 'low', 'medium', 'high']) {
    const value = { provider: 'deepseek', model: 'x'.repeat(96), limit: 100, maxTokens: 4096, effort };
    assert.deepEqual(cleanApiDefaults({ ...value, prompt: 'private' }), value);
  }
  const lower = { ...apiDefaults, model: 'a', maxTokens: 128 };
  assert.deepEqual(cleanApiDefaults(lower), lower);
});
