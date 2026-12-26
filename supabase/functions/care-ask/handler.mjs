import { chatConfig, completeChat } from '../../../scripts/compatible-chat.mjs';
import { familyQuestion } from '../../../scripts/family-question.mjs';

const origin = 'https://momokoyjt.top';
const headers = {
  'Access-Control-Allow-Origin': origin,
  'Access-Control-Allow-Methods': 'POST, OPTIONS',
  'Access-Control-Allow-Headers': 'apikey, content-type',
  'Cache-Control': 'no-store',
  'X-Content-Type-Options': 'nosniff',
  Vary: 'Origin',
};
const reply = (status, data) => Response.json(data, { status, headers });
const reject = (status, error) => reply(status, { error, refresh: status === 410 || status === 409 });
const unavailable = () => reject(410, '本页授权已结束，请重新生成。');
const encoder = new TextEncoder();
const encode = (bytes) => btoa(String.fromCharCode(...new Uint8Array(bytes)));
const decode = (s) => Uint8Array.from(atob(s), (c) => c.charCodeAt(0));
const fingerprint = async (token) =>
  encode(await crypto.subtle.digest('SHA-256', encoder.encode(token)));

// The tab has only the sealed packet. The private quota table has only a packet
// fingerprint and a fresh, unrelated wrapping key. Neither can call a provider alone.
async function seal(settings) {
  const key = await crypto.subtle.generateKey({ name: 'AES-GCM', length: 256 }, true, ['encrypt']);
  const iv = crypto.getRandomValues(new Uint8Array(12));
  const body = await crypto.subtle.encrypt(
    { name: 'AES-GCM', iv },
    key,
    encoder.encode(JSON.stringify(settings)),
  );
  const token = encode(iv) + encode(body);
  return {
    token,
    id: await fingerprint(token),
    secret: encode(await crypto.subtle.exportKey('raw', key)),
  };
}
async function open(token, secret) {
  const key = await crypto.subtle.importKey('raw', decode(secret), 'AES-GCM', false, ['decrypt']);
  const bytes = await crypto.subtle.decrypt(
    { name: 'AES-GCM', iv: decode(token.slice(0, 16)) },
    key,
    decode(token.slice(16)),
  );
  return JSON.parse(new TextDecoder().decode(bytes));
}

function validate(data) {
  if (!data || typeof data !== 'object' || Array.isArray(data)) return;
  const { provider, model, apiKey, expiresAt, limit, maxTokens, effort } = data;
  const openai = provider === 'openai';
  if (
    (!openai && provider !== 'deepseek') ||
    Object.keys(data).length !== 7 ||
    typeof apiKey !== 'string' ||
    apiKey.length < 8 ||
    apiKey.length > 1024 ||
    typeof model !== 'string' ||
    /^sk-/i.test(model) ||
    !/^[-A-Za-z0-9._:/]{1,120}$/.test(model) ||
    typeof expiresAt !== 'string' ||
    !Number.isFinite(Date.parse(expiresAt)) ||
    Date.parse(expiresAt) <= Date.now() ||
    Date.parse(expiresAt) > Date.now() + 86400000 ||
    !Number.isInteger(limit) ||
    limit < 1 ||
    limit > 100 ||
    !Number.isInteger(maxTokens) ||
    maxTokens < 128 ||
    maxTokens > 4096 ||
    !['auto', 'none', 'low', 'medium', 'high'].includes(effort)
  )
    return;
  const config = chatConfig({
    model,
    apiKey,
    baseURL: openai ? 'https://api.openai.com/v1' : 'https://api.deepseek.com/chat/completions',
    tokenField: openai ? 'max_completion_tokens' : 'max_tokens',
  });
  if (!config.ready) return;
  return {
    config,
    grant: {
      provider,
      model,
      limit,
      expiresAt: new Date(expiresAt).toISOString(),
      maxTokens,
      effort,
      host: new URL(config.endpoint).host,
    },
  };
}
function summary(grant, used) {
  const ready = used < grant.limit && Date.parse(grant.expiresAt) > Date.now();
  return {
    source: 'session',
    grant: { ...grant, used },
    ready,
    ticket: ready ? String(used) : null,
    manageTicket: 'manage',
    host: grant.host,
    model: grant.model,
    ...(!ready && { issue: '授权已结束，请重新生成。' }),
  };
}
async function readBody(request) {
  if (!request.body || !request.headers.get('content-type')?.startsWith('application/json')) return;
  let size = 0;
  const chunks = [];
  for await (const bytes of request.body) {
    size += bytes.length;
    if (size > 32768) return;
    chunks.push(bytes);
  }
  try {
    return JSON.parse(await new Blob(chunks).text());
  } catch {
    return;
  }
}

export function createGateway(store, publicKey, ask = completeChat) {
  return async (request) => {
    if (request.headers.get('origin') !== origin) return reject(403, '此入口仅用于照护演示站。');
    if (request.method === 'OPTIONS') return new Response(null, { status: 204, headers });
    if (request.method !== 'POST' || !publicKey || request.headers.get('apikey') !== publicKey)
      return reject(403, '请从照护平台进入。');
    try {
      const { op, token, ticket, data } = (await readBody(request)) || {};
      if (op === 'configure') {
        const settings = validate(data);
        if (!settings) return reject(400, '请核对服务商、模型、密钥、次数和未来 24 小时内的失效时间。');
        const packet = await seal(settings);
        const { grant } = settings;
        if (!(await store.issue(packet.id, packet.secret, grant.limit, grant.expiresAt)))
          return reject(429, '可用授权已满，请稍后再试。');
        return reply(200, { ...summary(grant, 0), token: packet.token });
      }
      if (typeof token !== 'string' || token.length > 4096 || token.length < 40) return unavailable();
      const id = await fingerprint(token);
      if (op === 'revoke') {
        await store.remove(id);
        return reply(200, { source: 'paused', ready: false, manageTicket: 'manage' });
      }
      if (!['status', 'ping', 'family'].includes(op)) return reject(400, '无效操作。');
      const task =
        op === 'family'
          ? familyQuestion(data)
          : { messages: [{ role: 'user', content: 'Reply only OK.' }], maxTokens: 64 };
      if (!task) return reject(400, '请仅用模拟记录提问，删去个人信息。');
      const row = await store.get(id);
      if (!row) return unavailable();
      const { config, grant } = await open(token, row.secret);
      if (op === 'status') return reply(200, summary(grant, row.used));
      if (ticket !== String(row.used)) return reject(409, '余量已更新，请刷新授权。');
      // Atomically claim one use before provider I/O. Replayed requests cannot spend it twice.
      const used = await store.claim(id, row.used);
      if (!used) return reject(409, '授权已变更，请刷新授权。');
      const start = Date.now();
      const result = await ask(config, {
        ...task,
        maxTokens: op === 'ping' ? 64 : grant.maxTokens,
        effort:
          op === 'family'
            ? grant.effort
            : config.model === 'gpt-6-luna' || grant.provider === 'deepseek'
              ? 'none'
              : 'auto',
      });
      return reply(result.error ? 502 : 200, {
        ...summary(grant, used),
        ...result,
        elapsed: Date.now() - start,
      });
    } catch {
      return reject(503, '暂时无法访问模型服务，请检查授权状态。');
    }
  };
}
