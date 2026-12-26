// Validate the provider and credentials together for both file and temporary settings.
export function chatConfig({
  baseURL = '',
  model = '',
  apiKey = '',
  tokenField = 'max_completion_tokens',
}) {
  const unavailable = (issue) => ({ ready: false, issue });
  if (!baseURL || !model) return unavailable('待设置接口地址和模型名称');
  let url;
  try {
    url = new URL(baseURL);
  } catch {
    return unavailable('请检查接口地址');
  }
  const local = ['localhost', '127.0.0.1', '[::1]'].includes(url.hostname);
  if (
    (url.protocol !== 'https:' && !(local && url.protocol === 'http:')) ||
    url.username ||
    url.password ||
    url.search ||
    url.hash
  ) {
    return unavailable('外部接口需使用 HTTPS，地址中不能包含凭据、参数或锚点');
  }
  if (!apiKey) return unavailable('待设置 API 密钥');
  if (
    /[^!-~]/.test(apiKey) ||
    !model.trim() ||
    model.length > 180 ||
    model.includes(apiKey) ||
    url.href.includes(apiKey)
  ) {
    return unavailable('请检查模型名称和密钥，密钥只能填在密钥项中');
  }
  if (!['max_completion_tokens', 'max_tokens'].includes(tokenField))
    return unavailable('请检查 DOC_CARE_TOKEN_FIELD 的设置');
  const base = url.pathname.replace(/\/+$/, '') || '/v1';
  url.pathname = base.endsWith('/chat/completions') ? base : base + '/chat/completions';
  return { ready: true, endpoint: url.href, model, apiKey, tokenField };
}

const errors = {
  400: '请确认模型支持 Chat Completions，并核对服务商要求的输出上限参数。',
  401: '认证失败，请检查密钥与接口地址是否匹配。',
  403: '访问被拒绝，请核对账号与模型权限。',
  404: '未找到接口或模型，请检查地址前缀和模型名称。',
  429: '请求受限，请检查额度或稍后再试。',
};

async function readCompletion(response) {
  // Bound the response even when the provider does not send Content-Length.
  const chunks = [];
  let size = 0;
  for await (const chunk of response.body) {
    size += chunk.length;
    if (size > 256 * 1024) throw new RangeError();
    chunks.push(chunk);
  }
  return JSON.parse(Buffer.concat(chunks).toString('utf8'));
}

export async function completeChat(config, { messages, maxTokens, effort }, timeoutMs = 45000) {
  const { endpoint, model, apiKey } = config;
  const signal = AbortSignal.timeout(timeoutMs);
  try {
    const response = await fetch(endpoint, {
      method: 'POST',
      redirect: 'manual',
      signal,
      headers: {
        'Content-Type': 'application/json',
        Authorization: 'Bearer ' + apiKey,
      },
      body: JSON.stringify({
        model,
        messages,
        stream: false,
        [config.tokenField]: maxTokens,
        ...(effort && effort !== 'auto' && { reasoning_effort: effort }),
      }),
    });
    if (!response.ok) {
      await response.body?.cancel();
      const message =
        response.status >= 300 && response.status < 400
          ? '接口返回重定向，已停止。请填写最终接口地址。'
          : errors[response.status] || '服务暂时无法处理请求，请核对配置后再试。';
      return { error: `HTTP ${response.status} · ${message}` };
    }
    const reply = await readCompletion(response);
    const choice = reply?.choices?.[0];
    const text = choice?.message?.content;
    if (typeof text !== 'string' || !text.trim() || text.includes(apiKey))
      return { error: '没有可显示的文本，请核对服务商返回的消息格式。' };
    if (choice.finish_reason && choice.finish_reason !== 'stop')
      return { error: '模型未完整返回文本，请核对模型和输出限制。' };
    const tokens = reply.usage?.total_tokens;
    return { text: text.trim(), ...(Number.isSafeInteger(tokens) && tokens >= 0 && { tokens }) };
  } catch (error) {
    if (signal.aborted) return { error: '请求超时，未自动重试。请先核对服务商的调用记录。' };
    if (error instanceof SyntaxError || error instanceof RangeError)
      return { error: '接口响应格式有误或内容过长。' };
    return { error: '无法连接模型服务，请检查接口地址和网络。' };
  }
}
