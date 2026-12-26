import { createTrialAccess } from './trial-access.mjs';
import { assets } from './trial-assets.mjs';
import { createServer } from 'node:http';
import { readFileSync } from 'node:fs';
import { resolve } from 'node:path';
import { parseEnv } from 'node:util';
import { fileURLToPath } from 'node:url';
import { trials } from './trial-samples.mjs';
import { familyQuestion } from './family-question.mjs';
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

export function createTrialServer(readSettings = settings, now = Date.now) {
  let busy = false;
  const access = createTrialAccess(readSettings, now);
  const server = createServer(async (req, res) => {
    const host = '127.0.0.1:' + req.socket.localPort;
    res.setHeader('Cache-Control', 'no-store');
    res.setHeader('X-Content-Type-Options', 'nosniff');
    res.setHeader('Referrer-Policy', 'no-referrer');
    res.setHeader(
      'Content-Security-Policy',
      "default-src 'self'; style-src 'self' 'unsafe-inline'; img-src 'self' data: blob:; media-src 'self' blob:; base-uri 'none'; form-action 'none'; frame-ancestors 'none'; object-src 'none'",
    );
    const send = (code, data, type = 'application/json') => {
      res.writeHead(code, { 'Content-Type': type + '; charset=utf-8' });
      res.end(type === 'application/json' ? JSON.stringify(data) : data);
    };
    const deny = () => send(403, { error: '请在本机测试页操作。' });
    if (req.headers.host !== host || (req.headers.origin && req.headers.origin !== 'http://' + host))
      return deny();
    try {
      const asset = assets.get(req.url);
      if (req.method === 'GET' && asset) return send(200, asset[1], asset[0]);
      if (!access.accepts(req.headers.cookie))
        return send(403, { error: '本次授权仅限设置它的浏览器。' });
      const status = () => send(200, { ...access.view(), trials });
      if (req.method === 'GET' && req.url === '/api/trial') return status();
      if (req.method === 'GET' && req.url === '/api/trial/family') {
        const { grant, ready, ticket, issue } = access.view();
        return send(200, grant ? { grant, ready, ticket, issue } : { ready: false });
      }
      const match = /^\/api\/trial\/([a-z]+)$/.exec(req.url);
      if (req.method !== 'POST' || !match) return send(404, { error: '没有此测试项目。' });
      const name = match[1],
        ticket = req.headers['x-care-trial'];
      if (req.headers.origin !== 'http://' + host || !ticket) return deny();
      if (
        name !== 'configure' &&
        name !== 'family' &&
        (req.headers['transfer-encoding'] || Number(req.headers['content-length'] || 0) !== 0)
      )
        return deny();
      if (name === 'configure' || name === 'revoke') {
        const input = name === 'revoke' ? null : await readInput(req);
        if (input === undefined) return send(400, { error: '请检查配置格式。' });
        if (busy) return send(409, { error: '请等待当前请求结束。' });
        if (!access.accepts(req.headers.cookie) || access.view().manageTicket !== ticket)
          return send(409, { error: '配置已变化，请刷新配置后重试。' });
        const result = access.update(input);
        if (result.error) return send(400, result);
        res.setHeader('Set-Cookie', result.cookie);
        return status();
      }
      const family = name === 'family';
      if (!family && !Object.hasOwn(trials, name)) return send(404, { error: '没有此测试项目。' });
      let task = trials[name];
      if (family) {
        // Free-text questions require an explicit, browser-bound grant even with a local file.
        task = familyQuestion(await readInput(req, 24576));
        if (!access.accepts(req.headers.cookie) || !access.view().grant) return deny();
        if (!task) return send(400, { error: '请只提交模拟患者的资料查询问题。' });
      }
      if (busy) return send(409, { error: '已有测试进行中，请等它结束。' });
      const call = access.claim(task, ticket, name === 'ping');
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
          ...(grant && { grant, ready, ticket: nextTicket, issue }),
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
  const app = createTrialServer();
  if (process.argv.includes('--temporary')) {
    const idle = setTimeout(() => app.close(), 60 * 60 * 1000);
    app.on('request', () => idle.refresh());
    idle.unref();
  }
  app
    .on('error', () => {
      console.error('本机测试服务无法启动，请先确认 5186 端口可用。');
      process.exitCode = 1;
    })
    .listen(5186, '127.0.0.1', () => {
      console.log('照护智能体 · 本机测试 http://127.0.0.1:5186/  Ctrl+C 停止');
    });
}
