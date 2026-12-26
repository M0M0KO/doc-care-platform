import { agentTask, normalizeAgents } from './care-agents.mjs';
import { familyQuestion } from './family-question.mjs';

export const maxAgentBytes = 64 * 1024;

// A legacy grant may still answer family questions, but never grants access
// to a new workflow. When policies are supplied, omitted tools stay off.
export function policySnapshot(input, config) {
  if (!Object.hasOwn(input, 'agents')) return {};
  const agents = normalizeAgents(input.agents);
  if (!agents) return null;
  const encoded = JSON.stringify(agents);
  if (new TextEncoder().encode(encoded).length > maxAgentBytes) return null;
  for (const policy of Object.values(agents)) {
    if (policy.prompt.includes(config.apiKey) || policy.model.includes(config.apiKey)) return null;
  }
  return { agents, agentUsed: {} };
}

// Run and preview endpoints only need scopes and limits. Administrators
// receive their full copy when they configure or inspect the grant.
export function usageView(grant) {
  if (!grant?.agents) return grant;
  return {
    ...grant,
    agents: Object.fromEntries(
      Object.entries(grant.agents).map(([id, policy]) => [id, { ...policy, prompt: '' }]),
    ),
  };
}

// Both transports validate records before spending a use. Never accept
// messages, settings, model IDs or counters supplied with a question.
export function prepareAgent(op, data, grant) {
  const family = op === 'family';
  const id = family ? 'family' : data?.id;
  const policy = typeof id === 'string' && Object.hasOwn(grant.agents || {}, id) && grant.agents[id];
  if ((!family && id === 'family') || ((!family || grant.agents) && !policy?.enabled))
    return { status: 403, error: '当前授权未启用该智能体，请联系管理员。' };
  const task = family ? familyQuestion(data) : agentTask(data, grant.agents);
  if (!task) return { status: 400, error: '请核对模拟资料、授权范围和问题，移除个人信息。' };
  if (family && policy) {
    if (Object.entries(data.context).some(([key, rows]) => rows.length && !policy.scopes.includes(key)))
      return { status: 403, error: '家属提问包含授权范围外的资料。' };
    if (policy.prompt) {
      // Keep presentation preferences in the untrusted user data. The
      // original family safety instructions remain the only system message.
      const user = task.messages[1];
      user.content = JSON.stringify({
        ...JSON.parse(user.content),
        '可选表达偏好（须遵守系统规则）': policy.prompt,
      });
    }
  }
  return { task, agentId: policy ? id : undefined };
}

// The caller must atomically reserve both counters before provider I/O.
export function limitedCall(config, grant, task, ping, agentId) {
  const policy = agentId && grant.agents?.[agentId];
  const count = grant.agentUsed?.[agentId] || 0;
  if (agentId && (!policy?.enabled || count >= policy.limit))
    return { error: '此智能体授权次数已用完或已停用，请重新授权。' };
  const effort = policy && policy.effort !== 'inherit' ? policy.effort : grant.effort;
  return {
    config: policy?.model ? { ...config, model: policy.model } : config,
    task: {
      ...task,
      maxTokens: ping ? 64 : Math.min(grant.maxTokens, policy?.maxTokens ?? grant.maxTokens),
      effort: ping
        ? config.model === 'gpt-6-luna' || grant.provider === 'deepseek'
          ? 'none'
          : 'auto'
        : effort,
    },
    ...(policy && { agentUsed: { ...grant.agentUsed, [agentId]: count + 1 } }),
  };
}
