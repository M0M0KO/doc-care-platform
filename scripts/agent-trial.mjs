import { createTrialAccess } from './trial-access.mjs';
import { assets } from './trial-assets.mjs';
import { createServer } from 'node:http';
import { readFileSync } from 'node:fs';
import { resolve } from 'node:path';
import { parseEnv } from 'node:util';
import { fileURLToPath } from 'node:url';
import { trials } from './trial-samples.mjs';
import { maxAgentBytes, prepareAgent, usageView } from './agent-policy.mjs';
import { completeChat } from './compatible-chat.mjs';

function settings() {
  // Do not mix a file's destination with a key inherited from a different provider.
  let values;
  try {
    values = parseEnv(readFileSync(new URL('../.env.agent.local', import.meta.url), 'utf8'));
  } catch (error) {
    if (error.code !== 'ENOENT') throw error;
    values = process.env;
  }
  return {
    baseURL: values.DOC_CARE_API_BASE?.trim(),
    model: values.DOC_CARE_MODEL?.trim(),
    apiKey: values.DOC_CARE_API_KEY?.trim(),
    tokenField: values.DOC_CARE_TOKEN_FIELD?.trim() || undefined,
  };
}

async function readInput(req, limit = 8192) {
  if (
    req.headers['content-type']?.split(';')[0] !== 'application/json' ||
    !(Number(req.headers['content-length']) > 0 && Number(req.headers['content-length']) <= limit) ||
    req.headers['transfer-encoding']
  )
    return;
  let body = '';
  req.setEncoding('utf8');
  for await (const chunk of req) body += chunk;
  try {
    const input = JSON.parse(body);
    if (input && typeof input === 'object' && !Array.isArray(input)) return input;
  } catch {
    /* Reject malformed input without logging the submitted values. */
  }
}

export function createTrialServer(
  readSettings = settings,
  now = Date.now,
  { platformRoot = false } = {},
) {
  let busy = false;
  // The main demo starts without access to any API key from the machine.
  const access = createTrialAccess(platformRoot ? () => ({}) : readSettings, now);
  const connect = platformRoot ? "connect-src 'self' https://uizilyuvkdossgfalyiv.supabase.co;" : '';
  const server = createServer(async (req, res) => {
    const host = '127.0.0.1:' + req.socket.localPort;
    res.setHeader('Cache-Control', 'no-store');
    res.setHeader('X-Content-Type-Options', 'nosniff');
    res.setHeader('Referrer-Policy', 'no-referrer');
    res.setHeader(
      'Content-Security-Policy',
      "default-src 'self'; style-src 'self' 'unsafe-inline'; img-src 'self' data: blob:; media-src 'self' blob:; worker-src 'self' blob:; base-uri 'none'; form-action 'none'; frame-ancestors 'none'; object-src 'none';" +
        connect,
    );
    const send = (code, data, type = 'application/json') => {
      res.writeHead(code, { 'Content-Type': type + '; charset=utf-8' });
      res.end(type === 'application/json' ? JSON.stringify(data) : data);
    };
    const deny = () => send(403, { error: '请在本机测试页操作。' });
    if (req.headers.host !== host || (req.headers.origin && req.headers.origin !== 'http://' + host))
      return deny();
    try {
      const path = platformRoot ? req.url.split('?', 1)[0] : req.url;
      if (platformRoot && req.method === 'GET' && path === '/favicon.ico')
        return res.writeHead(204).end();
      const entry = platformRoot && (path === '/' || path === '/index.html') ? '/platform/' : path;
      const asset = platformRoot && path === '/platform/' ? undefined : assets.get(entry);
      if (req.method === 'GET' && asset) return send(200, asset[1], asset[0]);
      if (!access.accepts(req.headers.cookie))
        return send(403, { error: '本次授权仅限设置它的浏览器。' });
      const status = () => send(200, { ...access.view(), trials });
      if (req.method === 'GET' && req.url === '/api/trial') return status();
      if (req.method === 'GET' && ['/api/trial/family', '/api/trial/agent'].includes(req.url)) {
        const { grant, ready, ticket, issue } = access.view();
        return send(200, grant ? { grant: usageView(grant), ready, ticket, issue } : { ready: false });
      }
      const match = /^\/api\/trial\/([a-z]+)$/.exec(req.url);
      if (req.method !== 'POST' || !match) return send(404, { error: '没有此测试项目。' });
      const name = match[1],
        ticket = req.headers['x-care-trial'];
      if (req.headers.origin !== 'http://' + host || !ticket) return deny();
      const dynamic = name === 'agent' || name === 'family';
      if (
        name !== 'configure' &&
        !dynamic &&
        (req.headers['transfer-encoding'] || Number(req.headers['content-length'] || 0) !== 0)
      )
        return deny();
      if (name === 'configure' || name === 'revoke') {
        const input = name === 'revoke' ? null : await readInput(req, maxAgentBytes);
        if (input === undefined) return send(400, { error: '请检查配置格式。' });
        if (busy) return send(409, { error: '请等待当前请求结束。' });
        if (!access.accepts(req.headers.cookie) || access.view().manageTicket !== ticket)
          return send(409, { error: '配置已变化，请刷新配置后重试。' });
        const result = access.update(input);
        if (result.error) return send(400, result);
        res.setHeader('Set-Cookie', result.cookie);
        return status();
      }
      if (!dynamic && !Object.hasOwn(trials, name)) return send(404, { error: '没有此测试项目。' });
      let task = trials[name];
      let agentId;
      if (dynamic) {
        // A local file alone never authorizes transmission of dynamic records.
        const data = await readInput(req, name === 'family' ? 24576 : maxAgentBytes);
        const { grant } = access.view();
        if (!access.accepts(req.headers.cookie) || !grant) return deny();
        if (!data) return send(400, { error: '请检查资料格式与长度。' });
        const request = prepareAgent(name, data, grant);
        if (request.error) return send(request.status, { error: request.error });
        task = request.task;
        agentId = request.agentId;
      } else if (name === 'handoff' || name === 'gaps') {
        const { grant } = access.view();
        if (grant?.agents) {
          // Do not let the original, fixed examples bypass a bound handover
          // policy. These samples cannot be split without changing the preview.
          agentId = 'handover';
          const policy = grant.agents[agentId];
          const scopes = ['care', 'scales', 'followup'];
          if (name === 'gaps') scopes.push('wearable', 'reports', 'eeg', 'structural');
          if (!policy?.enabled || scopes.some((scope) => !policy.scopes.includes(scope)))
            return send(403, { error: '交班摘要未启用或未授权该示例需用的全部资料。' });
          if (policy.prompt)
            task = {
              ...task,
              messages: [
                task.messages[0],
                {
                  role: 'user',
                  content: JSON.stringify({
                    records: task.messages[1].content,
                    formatPreference: policy.prompt,
                  }),
                },
              ],
            };
        }
      }
      if (busy) return send(409, { error: '已有测试进行中，请等它结束。' });
      const call = access.claim(task, ticket, name === 'ping', agentId);
      if (call.error) return send(409, { ...call, refresh: true });
      const start = performance.now();
      busy = true;
      try {
        const result = await completeChat(call.config, call.task);
        const { grant, ready, ticket: nextTicket, issue } = access.view();
        return send(result.error ? 502 : 200, {
          ...result,
          model: call.config.model,
          elapsed: Math.round(performance.now() - start),
          ...(grant && { grant: usageView(grant), ready, ticket: nextTicket, issue }),
        });
      } finally {
        busy = false;
      }
    } catch {
      return send(500, { error: '本地测试服务异常，请检查配置文件和启动目录。' });
    }
  });
  server.on('close', access.forget);
  return server;
}

if (process.argv[1] && resolve(process.argv[1]) === fileURLToPath(import.meta.url)) {
  const platformRoot = process.argv.includes('--platform');
  const port = platformRoot ? 4182 : 5186;
  const app = createTrialServer(undefined, Date.now, { platformRoot });
  if (process.argv.includes('--temporary')) {
    const idle = setTimeout(() => app.close(), 60 * 60 * 1000);
    app.on('request', () => idle.refresh());
    idle.unref();
  }
  app
    .on('error', () => {
      console.error(`本机服务无法启动，请先确认 ${port} 端口可用。`);
      process.exitCode = 1;
    })
    .listen(port, '127.0.0.1', () => {
      console.log(
        `${platformRoot ? '照护平台 · 本地演示' : '照护智能体 · 本机测试'} http://127.0.0.1:${port}/  Ctrl+C 停止`,
      );
    });
}
