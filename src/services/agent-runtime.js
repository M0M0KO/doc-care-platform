import {
  agentDefinitions,
  agentTask,
  defaultAgents,
  normalizeAgents,
} from '../../scripts/care-agents.mjs';
import { familyQuestion } from '../../scripts/family-question.mjs';
import { demoWorkspace } from '../data/store.js';
import { CareCloud } from './demo-cloud.js';
import { hostedAgentEnabled, hostedRequest } from './hosted-agent.js';
import { currentRoute } from '../core/navigation.js';

const local = !!import.meta.env.CARE_LOCAL_TRIAL;
const draftsKey = 'care.agent-policy.v1',
  logKey = 'care.agent-events.v1';
const role = () => sessionStorage.getItem('care.access.v2')?.replace(/^demo-/, '');
export function agentAvailable() {
  return !!(demoWorkspace && (local ? !CareCloud.active : hostedAgentEnabled()));
}
function allowed(id) {
  if (!agentAvailable() || !Object.hasOwn(agentDefinitions, id)) return false;
  const who = role();
  return who === 'admin' ? currentRoute() === 'admin-assistants' : agentDefinitions[id].role === who;
}
function read(key) {
  try {
    return JSON.parse(sessionStorage.getItem(key));
  } catch {
    return null;
  }
}
export function savedProfiles() {
  const values = normalizeAgents(read(draftsKey));
  return { ...defaultAgents(), ...values };
}
export function saveProfiles(profiles) {
  const valid = normalizeAgents(profiles);
  if (!valid) return false;
  try {
    sessionStorage.setItem(draftsKey, JSON.stringify(valid));
    return true;
  } catch {
    return false;
  }
}
export function usageEvents() {
  const rows = read(logKey);
  return Array.isArray(rows) ? rows.filter((x) => x && Object.hasOwn(agentDefinitions, x.id)) : [];
}
export function noteUsage(id, model, started, result) {
  // Keep only bounded operational metadata. Never log prompts, questions, chart data or replies.
  const code = result?.error;
  const reason = !code
    ? ''
    : /^HTTP \d{3}/.exec(code)?.[0] ||
      (/超时/.test(code)
        ? 'timeout'
        : /授权|次数|限额|额度/.test(code)
          ? 'quota'
          : /摘要|输入|资料/.test(code)
            ? 'input'
            : /输出|响应|完整/.test(code)
              ? 'response'
              : 'network');
  const row = {
    id,
    at: Date.now(),
    model,
    reason,
    elapsed: Math.round(result?.elapsed ?? performance.now() - started),
    tokens: Number.isSafeInteger(result?.tokens) ? result.tokens : null,
  };
  try {
    sessionStorage.setItem(logKey, JSON.stringify([row, ...usageEvents()].slice(0, 100)));
  } catch {
    /* Viewing a draft must not depend on storage availability. */
  }
}
async function request(op, body, ticket) {
  if (!local) return hostedRequest(op, body, ticket);
  const options = { cache: 'no-store', redirect: 'error', signal: AbortSignal.timeout(55000) };
  if (body)
    Object.assign(options, {
      method: 'POST',
      headers: { 'Content-Type': 'application/json', 'X-Care-Trial': ticket },
      body: JSON.stringify(body),
    });
  return fetch('/api/trial/' + (op || 'agent'), options);
}
export async function currentAccess() {
  if (!agentAvailable()) return null;
  const response = await request('');
  return response.ok ? response.json() : null;
}
export async function agentAccess(id) {
  const nope = (issue) => ({ ready: false, issue, scopes: [], remaining: 0 });
  if (!allowed(id)) return nope('此账号或工作区不可用。');
  let access;
  try {
    access = await currentAccess();
  } catch {
    return nope('暂时无法读取授权，请稍后再试。');
  }
  if (!allowed(id) || !access?.grant)
    return nope(
      currentRoute() === 'admin-assistants'
        ? '请在本页顶部点「配置 API Key」，生成临时授权。'
        : '请先在管理员的系统设置中生成临时授权。',
    );
  const { grant, ticket } = access;
  const profile = grant.agents?.[id];
  if (!profile?.enabled) return nope('本次授权未启用此智能体。');
  const remaining = Math.min(grant.limit - grant.used, profile.limit - (grant.agentUsed?.[id] || 0));
  if (!access.ready || !ticket || Date.parse(grant.expiresAt) <= Date.now() || !(remaining > 0))
    return nope('临时授权已到期或调用次数已用完。');
  return {
    id,
    ready: true,
    ticket,
    role: role(),
    scopes: [...profile.scopes],
    host: grant.host,
    model: profile.model || grant.model,
    effort: profile.effort === 'inherit' ? grant.effort : profile.effort,
    maxTokens: Math.min(grant.maxTokens, profile.maxTokens),
    remaining,
    expires: Date.parse(grant.expiresAt),
  };
}
export async function runAgent(access, data) {
  const { id } = data;
  if (
    !allowed(id) ||
    !access?.ready ||
    access.id !== id ||
    access.role !== role() ||
    Date.now() >= access.expires
  )
    throw Error('授权已变化，请重新核对。');
  const family = { language: data.language, question: data.question, context: data.context };
  const isFamily = id === 'family';
  const valid = isFamily
    ? familyQuestion(family)
    : agentTask(data, { [id]: { enabled: true, scopes: access.scopes, prompt: '' } });
  if (
    !valid ||
    Object.entries(data.context).some(([scope, lines]) => lines.length && !access.scopes.includes(scope))
  )
    throw Error('请核对输入和资料权限，并移除姓名、编号或联系方式。');
  const start = performance.now();
  let result;
  try {
    const response = await request(
      isFamily ? 'family' : 'agent',
      isFamily ? family : data,
      access.ticket,
    );
    result = await response.json();
    if (!response.ok || !result.text) result.error ||= '模型响应不可用，请核对授权。';
  } catch {
    result = { error: '未收到回复，请检查网络和授权余量。' };
  }
  noteUsage(id, access.model, start, result);
  if (!allowed(id) || access.role !== role()) throw Error('账号已切换。');
  if (result.error) throw Error(result.error);
  return {
    text: result.text,
    model: result.model || access.model,
    tokens: result.tokens,
    elapsed: result.elapsed,
  };
}
