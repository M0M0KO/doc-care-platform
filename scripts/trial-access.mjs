import { createHmac, randomBytes } from 'node:crypto';
import { chatConfig } from './compatible-chat.mjs';
import { limitedCall, policySnapshot } from './agent-policy.mjs';

const presets = {
  openai: 'https://api.openai.com/v1',
  deepseek: 'https://api.deepseek.com/chat/completions',
};
const token = () => randomBytes(32).toString('hex');
const invalid = (issue) => ({ ready: false, issue });

function providerConfig(input, fromFile) {
  const { provider, model, apiKey, baseURL } = input;
  // A file credential may only ever be sent to its original, file-defined destination.
  if (provider === 'file') return fromFile();
  if (
    !['openai', 'deepseek', 'compatible'].includes(provider) ||
    ![model, apiKey, baseURL].every((v) => typeof v === 'string' && v.trim() && v.length <= 2048)
  )
    return invalid('请检查供应商、接口地址、模型和测试密钥。');
  return chatConfig({
    baseURL: presets[provider] || baseURL.trim(),
    model: model.trim(),
    apiKey: apiKey.trim(),
    tokenField: provider === 'deepseek' ? 'max_tokens' : 'max_completion_tokens',
  });
}

export function createTrialAccess(readSettings, now = Date.now) {
  const salt = randomBytes(32);
  const sign = (value) => createHmac('sha256', salt).update(JSON.stringify(value)).digest('hex');
  const file = () => chatConfig(readSettings());
  let source = 'file',
    grant,
    credential,
    owner,
    release,
    pinned;
  let revision = token();

  function forget() {
    clearTimeout(release);
    credential = undefined;
    pinned = undefined;
  }
  function expiry() {
    const ms = Date.parse(grant.expiresAt) - now();
    if (ms <= 0) forget();
    else release = setTimeout(expiry, Math.min(ms, 2_147_000_000)).unref();
  }

  function current() {
    if (source === 'file') return file();
    if (source === 'paused') return invalid('本机授权已停用');
    if (Date.parse(grant.expiresAt) <= now()) {
      forget();
      return invalid('授权已到期，请在系统设置中重新生成。');
    }
    if (grant.used >= grant.limit) return invalid('授权次数已用完，请在系统设置中重新生成。');
    if (grant.provider === 'file') {
      const fresh = file();
      if (sign(fresh) !== pinned) return invalid('文件配置已更改，需要重新授权。');
      return fresh;
    }
    return credential || invalid('请重新授权。');
  }

  function view() {
    const config = current();
    const { ready, model, endpoint, issue } = config;
    return {
      ready,
      model: model || grant?.model,
      host: endpoint ? new URL(endpoint).host : grant?.host,
      issue,
      source,
      grant: grant && structuredClone(grant),
      manageTicket: sign(['manage', revision, source === 'file' ? config : null]),
      ticket: ready ? sign(['trial', revision, config, grant?.used]) : null,
    };
  }

  function update(input) {
    if (input === null) {
      forget();
      source = 'paused';
      revision = token();
      grant = undefined;
      owner = undefined;
      return { cookie: 'careTrial=; Path=/api/trial; HttpOnly; SameSite=Strict; Max-Age=0' };
    }
    const { provider, limit, expiresAt, maxTokens, effort } = input;
    const time = typeof expiresAt === 'string' ? Date.parse(expiresAt) : NaN;
    if (!Number.isInteger(limit) || limit < 1 || limit > 1000)
      return { error: '调用上限应为 1 至 1000 次。' };
    if (!Number.isFinite(time) || time <= now() || time > now() + 30 * 86400000)
      return { error: '失效时间必须在未来 30 天内。' };
    if (
      !Number.isInteger(maxTokens) ||
      maxTokens < 128 ||
      maxTokens > 4096 ||
      !['auto', 'none', 'low', 'medium', 'high'].includes(effort)
    )
      return { error: '请检查输出上限和思考强度。' };
    const config = providerConfig(input, file);
    if (!config.ready) return { error: config.issue };
    const policies = policySnapshot(input, config);
    if (!policies) return { error: '请核对智能体配置、资料范围和提示词。' };
    forget();
    if (provider === 'file') pinned = sign(config);
    else credential = config;
    source = 'session';
    revision = token();
    owner = token();
    grant = {
      provider,
      limit,
      used: 0,
      expiresAt: new Date(time).toISOString(),
      maxTokens,
      effort,
      host: new URL(config.endpoint).host,
      model: config.model,
      ...policies,
    };
    expiry();
    return { cookie: 'careTrial=' + owner + '; Path=/api/trial; HttpOnly; SameSite=Strict' };
  }

  function claim(task, ticket, ping = false, agentId) {
    const config = current();
    if (!config.ready) return { error: config.issue };
    if (ticket !== sign(['trial', revision, config, grant?.used]))
      return { error: '配置或剩余次数已更改，请重新读取配置。' };
    if (!grant) return agentId ? { error: '请先生成临时授权。' } : { config, task };
    const call = limitedCall(config, grant, task, ping, agentId);
    if (call.error) return call;
    // Reserve before any I/O. A timed-out or failed call may still cost the provider.
    grant.used++;
    if (call.agentUsed) grant.agentUsed = call.agentUsed;
    if (grant.used === grant.limit) forget();
    return { config: call.config, task: call.task };
  }
  function accepts(cookie = '') {
    return (
      !owner ||
      Date.parse(grant.expiresAt) <= now() ||
      cookie.split(/;\s*/).includes('careTrial=' + owner)
    );
  }
  return { view, update, claim, accepts, forget };
}
