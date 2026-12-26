import { CareCloud } from './demo-cloud.js';
import { demoWorkspace } from '../data/store.js';

export function isCareDomain() {
  return (
    !!import.meta.env.CARE_HOSTED_TRIAL &&
    window.top === window &&
    location.origin === 'https://momokoyjt.top' &&
    ['/doc-care-platform/', '/doc-care-platform/index.html'].includes(location.pathname)
  );
}
export function hostedAgentEnabled() {
  return isCareDomain() && demoWorkspace && !CareCloud.active;
}

// Only an opaque grant lives in this tab. Never put it in URLs, workspace snapshots or storage.
let token;
let generation = 0;
let pending = false;
function post(payload, keepalive = false) {
  return fetch(CareCloud.projectUrl + '/functions/v1/care-ask', {
    method: 'POST',
    mode: 'cors',
    credentials: 'omit',
    cache: 'no-store',
    redirect: 'error',
    referrerPolicy: 'no-referrer',
    keepalive,
    headers: { 'Content-Type': 'application/json', apikey: CareCloud.publishableKey },
    body: JSON.stringify(payload),
    signal: AbortSignal.timeout(55000),
  });
}
function revoke(previous) {
  if (previous) void post({ op: 'revoke', token: previous }, true).catch(() => {});
}
export function clearHostedGrant() {
  generation++;
  const previous = token;
  token = undefined;
  revoke(previous);
}
if (import.meta.env.CARE_HOSTED_TRIAL) window.addEventListener('pagehide', clearHostedGrant);

export async function hostedRequest(operation, data, ticket) {
  const op = operation || 'status';
  const session = sessionStorage.getItem('care.access.v2');
  const admin = session === 'demo-admin';
  if (
    !hostedAgentEnabled() ||
    !(admin || session === 'demo-family') ||
    (op !== 'status' && (op === 'family' ? admin : !admin))
  )
    throw new Error('Inactive demo session');
  if (op === 'status' && !token)
    return Response.json({ source: 'paused', ready: false, manageTicket: 'manage' });
  if (!token && op !== 'configure')
    return Response.json({ error: '请先生成临时授权。', refresh: true }, { status: 403 });
  if (pending && op !== 'status')
    return Response.json({ error: '请等待当前请求结束。' }, { status: 409 });
  const stamp = generation;
  if (op !== 'status') pending = true;
  try {
    const response = await post({ op, token, data, ticket });
    const result = await response.json();
    const next = result.token;
    delete result.token;
    if (stamp !== generation || sessionStorage.getItem('care.access.v2') !== session) {
      revoke(next);
      throw new Error('Session changed');
    }
    if (response.ok && op === 'configure') {
      if (!next || typeof next !== 'string') throw new Error('Missing grant');
      const previous = token;
      token = next;
      generation++;
      revoke(previous);
    }
    if ((op === 'revoke' && response.ok) || response.status === 410) {
      token = undefined;
      generation++;
    }
    return Response.json(result, { status: response.status });
  } finally {
    if (op !== 'status') pending = false;
  }
}
