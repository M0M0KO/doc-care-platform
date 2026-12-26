import { renderMarkdown } from '../../src/ui/markdown.js';

const byId = (id) => document.getElementById(id);
const set = (id, value) => {
  byId(id).textContent = value;
};
const examples = ['handoff', 'gaps'];
let selected = examples[0];
let state;
let busy = false;
let endTimer;

function controls(loading) {
  busy = loading;
  byId('refresh').disabled = busy;
  for (const id of examples) byId(id).disabled = busy || !state;
  for (const id of ['ping', 'run']) byId(id).disabled = busy || !state?.ready;
}

function empty(title, tip) {
  byId('result').hidden = true;
  byId('empty').hidden = false;
  set('draft', '');
  set('emptyTitle', title);
  set('tip', tip);
}

function select(id) {
  selected = id;
  for (const key of examples) byId(key).setAttribute('aria-pressed', String(key === id));
  const [system, user] = state.trials[id].messages;
  set('sample', user.content);
  set('prompt', system.content);
  if (state.ready) empty('等待生成草稿', '点击「生成草稿」，对照原始记录核对模型输出。');
  else empty('等待配置模型', '可以先切换样例，查看将发送的内容。');
}

async function request(task) {
  try {
    const response = await fetch(
      '/api/trial' + (task ? '/' + task : ''),
      task ? { method: 'POST', headers: { 'X-Care-Trial': state.ticket } } : {},
    );
    const data = await response.json();
    if (!response.ok && !data.error) return { error: '请求失败，请重试。' };
    return data;
  } catch {
    return { error: '本机服务无法访问，请检查是否已运行 npm run agent:test。' };
  }
}

function budget() {
  const grant = state?.grant;
  clearTimeout(endTimer);
  const remaining = grant && grant.limit - grant.used;
  if (grant && state.ready) {
    const ms = Date.parse(grant.expiresAt) - Date.now();
    if (ms > 0) endTimer = setTimeout(budget, Math.min(ms, 2_147_000_000));
    else {
      state.ready = false;
      state.issue = '已到期，请在系统设置中重新生成授权。';
      set('badge', '已到期');
      controls(busy);
    }
  }
  set(
    'budget',
    grant
      ? `剩余 ${remaining} / ${grant.limit} 次 · ${new Date(grant.expiresAt).toLocaleString('zh-CN')} 失效${!state.ready ? ' · ' + state.issue : ''}`
      : state?.ready
        ? '当前使用本机配置，尚未设置调用次数和失效时间。'
        : '',
  );
  set(
    'rates',
    `测试连接和生成草稿每次各发一个请求，失败也计次，服务商可能计费。输出上限分别为 64 和 ${grant?.maxTokens ?? state?.trials.handoff.maxTokens ?? 768} tokens。`,
  );
}
async function reload() {
  if (busy) return;
  controls(true);
  set('pingStatus', '');
  const data = await request();
  state = data.trials ? data : null;
  set(
    'badge',
    state?.ready
      ? '待测试'
      : state?.source === 'paused'
        ? '已停用'
        : state?.grant
          ? '授权结束'
          : '未配置',
  );
  set('target', state?.ready ? state.host + ' · ' + state.model : data.issue || data.error);
  byId('setup').open = !state?.ready;
  budget();
  if (byId('result').hidden) {
    if (state) select(selected);
    else empty('本机服务不可用', '启动服务后重新读取配置。');
  }
  controls(false);
}

async function run(ping) {
  if (busy || !state?.ready) return;
  controls(true);
  set('pingStatus', ping ? '正在测试连接…' : '');
  if (!ping) empty('正在生成…', '正在等待模型返回，请稍候。');
  const reply = await request(ping ? 'ping' : selected);
  if (reply.grant) {
    Object.assign(state, {
      grant: reply.grant,
      ready: reply.ready,
      issue: reply.issue,
      ticket: reply.ticket,
    });
    budget();
  }
  if (reply.refresh) state.ready = false;
  if (reply.error) {
    set('badge', '调用失败');
    if (ping) set('pingStatus', reply.error);
    else empty('未生成草稿', reply.error);
  } else {
    const time = (reply.elapsed / 1000).toFixed(2) + ' 秒';
    const metrics = [reply.model, time, reply.tokens != null ? reply.tokens + ' tokens' : '']
      .filter(Boolean)
      .join(' · ');
    set('badge', state.ready ? '已连通' : '授权结束');
    if (ping) set('pingStatus', '收到模型回复 · ' + metrics + ' · ' + reply.text.slice(0, 120));
    else {
      byId('empty').hidden = true;
      byId('result').hidden = false;
      set('resultType', state.trials[selected].label + ' · 待人工核对');
      set('metrics', metrics);
      byId('draft').innerHTML = renderMarkdown(reply.text);
    }
  }
  controls(false);
}

for (const id of examples)
  byId(id).onclick = () => {
    if (state && selected !== id && !busy) select(id);
  };
byId('refresh').onclick = reload;
byId('ping').onclick = () => run(true);
byId('run').onclick = () => run(false);
reload();
