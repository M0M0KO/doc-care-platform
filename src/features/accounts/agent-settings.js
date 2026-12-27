import { agentAvailable, savedProfiles } from '../../services/agent-runtime.js';
import { state as workspace, persistState } from '../../data/store.js';
import { cleanApiDefaults } from '../../services/demo-settings.js';
import { CareCloud } from '../../services/demo-cloud.js';
import { hostedRequest } from '../../services/hosted-agent.js';
import { legacyHooks } from '../../core/hooks.js';
import { currentPanel, currentRoute } from '../../core/navigation.js';

const endpoints = {
  openai: 'https://api.openai.com/v1',
  deepseek: 'https://api.deepseek.com',
  compatible: '',
  file: '',
};
function validEndpoint(value) {
  if (!URL.canParse(value)) return false;
  const url = new URL(value);
  if (url.username || url.password || url.search || url.hash) return false;
  return (
    url.protocol === 'https:' ||
    (url.protocol === 'http:' && ['localhost', '127.0.0.1', '[::1]'].includes(url.hostname))
  );
}
function localMinute(ms) {
  return new Date(ms - new Date(ms).getTimezoneOffset() * 60000).toISOString().slice(0, 16);
}

export function registerAgentSettings(ui) {
  const { t, h, field, input, opt, btn, icon, forms } = ui;
  const hosted = !import.meta.env.CARE_LOCAL_TRIAL;
  const trial = !hosted && location.pathname === '/platform/';
  const maxLifetime = (hosted ? 1 : 30) * 24 * 60 * 60 * 1000;
  const authorized = (embedded) =>
    !!ui.adminActor() &&
    agentAvailable() &&
    (embedded
      ? currentRoute() === 'admin-assistants'
      : currentRoute() === 'admin-settings' && currentPanel() === 'api');
  const providers = () => ({
    openai: 'OpenAI',
    deepseek: 'DeepSeek',
    ...(!hosted && {
      compatible: t('其他兼容接口', 'Other compatible API'),
      ...(trial && { file: t('沿用本机配置', 'Use local configuration') }),
    }),
  });
  const submits = new WeakMap();
  forms.agentSettings = (form, value) => submits.get(form)?.(value);
  window.addEventListener('pagehide', () => {
    const key = document.querySelector('#agent-settings [name="apiKey"]');
    if (key) key.value = '';
  });
  if (hosted) {
    window.addEventListener('pageshow', (event) => {
      if (event.persisted && (authorized(false) || authorized(true))) legacyHooks.render();
    });
  }

  function mount(onBack) {
    const form = document.getElementById('agent-settings');
    if (!form || !authorized(onBack) || submits.has(form)) return;
    const active = () =>
      authorized(onBack) && form.isConnected && form === document.getElementById('agent-settings');
    const find = (id) => form.querySelector('#agent-' + id);
    const { provider, baseURL, model, apiKey } = form.elements;
    const status = find('status');
    let state;
    let busy = false;
    let endTimer;

    // A timer can outlive the form when switching roles, language or routes.
    const cleanup = new MutationObserver(() => {
      if (form.isConnected) return;
      apiKey.value = '';
      clearTimeout(endTimer);
      cleanup.disconnect();
    });
    cleanup.observe(document.body, { childList: true, subtree: true });

    function changeProvider() {
      if (!active()) return;
      apiKey.value = '';
      const file = !hosted && provider.value === 'file';
      baseURL.readOnly = hosted || provider.value !== 'compatible';
      baseURL.value = endpoints[provider.value] || '';
      model.value = provider.value === 'openai' ? 'gpt-6-luna' : '';
      for (const el of [baseURL, model, apiKey]) {
        el.disabled = file;
        el.closest('label').hidden = file;
      }
      if (trial) find('file-note').hidden = !file;
      status.textContent = '';
    }
    provider.addEventListener('change', changeProvider);

    function renderCurrent() {
      const grant = state?.grant;
      const paused = state?.source === 'paused';
      const name = paused
        ? t('已停用', 'Paused')
        : grant
          ? t('临时授权', 'Temporary access')
          : !hosted && state?.ready
            ? t('本机配置', 'Local configuration')
            : t('未配置', 'Not configured');
      const target = [providers()[grant?.provider], state?.host, state?.model]
        .filter(Boolean)
        .join(' · ');
      const remaining = grant ? Math.max(0, grant.limit - grant.used) : 0;
      const expires = grant && new Date(grant.expiresAt);
      clearTimeout(endTimer);
      if (expires && state.ready && expires > Date.now()) {
        endTimer = setTimeout(
          () => {
            if (active()) renderCurrent();
          },
          Math.min(expires.getTime() - Date.now(), 2_147_000_000),
        );
      }
      const usable =
        state?.ready && !paused && (!grant || (remaining && expires.getTime() > Date.now()));
      const details = grant
        ? [
            t('剩余 ', 'Remaining ') + remaining + ' / ' + grant.limit + t(' 次', ' requests'),
            t('失效时间 ', 'Expires ') +
              expires.toLocaleString(t('zh-CN', 'en-GB'), { dateStyle: 'short', timeStyle: 'short' }),
            t('思考强度 ', 'Effort ') + grant.effort,
            t('输出上限 ', 'Output cap ') + grant.maxTokens + ' tokens',
          ].join(' · ')
        : !hosted && state?.ready
          ? t(
              '当前配置未限次。选择「沿用本机配置」可设置次数和失效时间。',
              'No local limits yet. Use local configuration to set a limit and expiry.',
            )
          : '';
      find('current').innerHTML =
        `<div class="v-row">${ui.tag(name, usable ? '' : 'warm')}<strong>${h(target)}</strong></div>
        ${details ? `<p>${h(details)}</p>` : ''}
        ${state && !usable && !paused && (trial || grant) ? `<p>${h(t(state.issue || '请重新生成授权。', 'Check the settings or create a new grant.'))}</p>` : ''}`;
      if (hosted) find('actions').hidden = paused;
      find('refresh').disabled = busy;
      find('configure').disabled = busy || !state?.manageTicket;
      find('revoke').disabled = busy || paused || !state?.manageTicket || (!grant && !state?.ready);
      find('ping').disabled = busy || !usable || !state?.ticket;
      find('agents').disabled = busy;
      if (onBack) document.getElementById('agent-open-key').disabled = busy;
      find('fields').disabled = busy;
    }

    async function request(operation, body) {
      if (!active()) throw new Error();
      const ticket = operation === 'ping' ? state?.ticket : state?.manageTicket;
      if (hosted) {
        const response = await hostedRequest(operation, body, ticket);
        if (!response.ok) throw new Error('Hosted request failed', { cause: response.status });
        return response.json();
      }
      const options = { cache: 'no-store', redirect: 'error' };
      if (operation) {
        options.method = 'POST';
        options.headers = { 'X-Care-Trial': ticket };
        if (body) {
          options.headers['Content-Type'] = 'application/json';
          options.body = JSON.stringify(body);
        }
      }
      const res = await fetch('/api/trial' + (operation ? '/' + operation : ''), options);
      if (!res.ok) throw new Error();
      return res.json();
    }
    async function run(operation = '', body) {
      if (!active() || busy || (operation && find(operation).disabled)) return;
      busy = true;
      status.classList.remove('v-error');
      status.textContent =
        operation === 'ping' ? t('正在测试连接…', 'Testing connection…') : t('正在更新…', 'Updating…');
      renderCurrent();
      try {
        if (operation === 'ping') {
          let ping;
          try {
            ping = await request('ping');
          } finally {
            state = await request('');
          }
          if (active()) status.textContent = t('已连通', 'Connected') + ' · ' + ping.elapsed + ' ms';
        } else {
          const initial = !state;
          state = await request(operation, body);
          if (trial && active() && initial && state.source === 'file' && state.ready) {
            provider.value = 'file';
            changeProvider();
          }
          if (active())
            status.textContent =
              operation === 'configure'
                ? t('已生成临时授权。', 'Temporary access enabled.')
                : operation === 'revoke'
                  ? t('已停用，当前服务不再调用模型。', 'Model access paused.')
                  : '';
        }
      } catch (error) {
        if (!active()) return;
        if (hosted && error?.cause === 410)
          state = { source: 'paused', ready: false, manageTicket: 'manage' };
        else if (!operation) state = null;
        status.classList.add('v-error');
        if (hosted) {
          const messages = {
            400: t('请检查服务商、模型、密钥和授权期限。', 'Check the provider, model, key and expiry.'),
            401: t('认证失败，请核对密钥和模型权限。', 'Check the API key and model permissions.'),
            403: t('授权不可用，请重新配置。', 'Access denied. Configure access again.'),
            409: t(
              '授权已变化，请点「查看余量」后再试。',
              'Access changed. Select “Check quota” before retrying.',
            ),
            410: t('授权已失效，请重新生成。', 'Access has expired. Create a new grant.'),
            429: t('请求受限，请检查服务商额度或稍后再试。', 'Check the provider quota or try later.'),
          };
          status.textContent =
            messages[error?.cause] ||
            (operation === 'ping'
              ? t(
                  '测试失败，请检查密钥、模型权限与剩余次数。未自动重试。',
                  'Test failed. Check the key, model permissions and quota. No automatic retry.',
                )
              : t(
                  '操作失败，请检查网络与配置后重试。',
                  'Check the connection and settings, then try again.',
                ));
        } else
          status.textContent =
            operation === 'ping'
              ? t(
                  '测试失败，请核对当前接口、模型和授权。',
                  'Test failed. Check the current endpoint, model and access.',
                )
              : t(
                  '操作失败，请检查本机服务与配置，刷新后再试。',
                  'Check the local service and configuration, then refresh.',
                );
      } finally {
        busy = false;
        if (active()) renderCurrent();
      }
    }
    submits.set(form, (value) => {
      if (!active() || busy || find('configure').disabled || !form.reportValidity()) return;
      const source = value('provider');
      if (!Object.hasOwn(providers(), source)) {
        apiKey.value = '';
        status.classList.add('v-error');
        status.textContent = t('请选择可用的服务商。', 'Select an available provider.');
        return;
      }
      if (
        source !== 'file' &&
        (/^sk-/i.test(value('model')) || (value('apiKey') && value('model').includes(value('apiKey'))))
      ) {
        apiKey.value = '';
        model.value = '';
        status.classList.add('v-error');
        status.textContent = t(
          '请在模型名称中填写模型 ID，密钥只填在 API 密钥栏。',
          'Enter a model ID in the model field. Use the API key field for the key only.',
        );
        model.focus();
        return;
      }
      const file = source === 'file';
      const expires = new Date(value('expiresAt'));
      const now = Date.now();
      if (source === 'compatible' && !validEndpoint(value('baseURL'))) {
        status.classList.add('v-error');
        status.textContent = t(
          '请输入 HTTPS 或本机地址，勿在地址中包含密钥、参数或锚点。',
          'Use HTTPS or a loopback URL without credentials, parameters or fragments.',
        );
        baseURL.focus();
        return;
      }
      if (!(expires.getTime() > now && expires.getTime() <= now + maxLifetime)) {
        status.classList.add('v-error');
        status.textContent = hosted
          ? t('请选择未来 24 小时内的失效时间。', 'Choose a time within the next 24 hours.')
          : t('请选择未来 30 天内的失效时间。', 'Choose a time within the next 30 days.');
        form.elements.expiresAt.focus();
        return;
      }
      const body = {
        provider: source,
        ...(!hosted && { baseURL: source === 'compatible' ? value('baseURL') : endpoints[source] }),
        model: file ? '' : value('model'),
        apiKey: file ? '' : value('apiKey'),
        agents: savedProfiles(),
        limit: Number(value('limit')),
        expiresAt: expires.toISOString(),
        effort: value('effort'),
        maxTokens: Number(value('maxTokens')),
      };
      apiKey.value = '';
      run('configure', body);
    });
    find('ping').onclick = () => run('ping');
    find('agents').onclick = () => {
      if (!active() || busy) return;
      if (onBack) onBack();
      else ui.handlers['admin-view']('assistants');
    };
    if (hosted) {
      const saved = cleanApiDefaults(workspace.apiDefaults);
      if (saved) {
        provider.value = saved.provider;
        changeProvider();
        for (const key of ['model', 'maxTokens', 'limit', 'effort'])
          form.elements[key].value = saved[key];
      }
      find('save-defaults').onclick = () => {
        if (!active() || busy) return;
        const parsed = cleanApiDefaults({
          provider: provider.value,
          model: model.value.trim(),
          limit: Number(form.elements.limit.value),
          maxTokens: Number(form.elements.maxTokens.value),
          effort: form.elements.effort.value,
        });
        const feedback = find('defaults-status');
        if (!parsed || (apiKey.value.trim() && parsed.model.includes(apiKey.value.trim()))) {
          feedback.textContent = t(
            '请检查模型 ID、次数和输出上限。请勿在模型名称中填写密钥。',
            'Check the model ID, request and output limits. Never use a key as the model ID.',
          );
          return;
        }
        workspace.apiDefaults = parsed;
        feedback.textContent = CareCloud.active
          ? t('默认参数已保存，请查看模拟库同步状态。', 'Defaults saved. Check sync status.')
          : t('默认参数已保存到当前演示工作区。', 'Defaults saved for this demo workspace.');
        persistState((message) => {
          feedback.textContent = message;
        });
      };
      form.addEventListener('input', () => {
        find('defaults-status').textContent = '';
      });
    }
    find('refresh').onclick = () => run();
    find('revoke').onclick = () => {
      if (active()) {
        apiKey.value = '';
        run('revoke');
      }
    };
    if (trial && !onBack)
      find('trial-link').onclick = (event) => {
        if (!active()) event.preventDefault();
      };
    if (!hosted || !cleanApiDefaults(workspace.apiDefaults)) changeProvider();
    run();
  }

  return (onBack) => {
    if (!authorized(onBack)) return '';
    queueMicrotask(() => mount(onBack));
    const now = Date.now();
    const options = (map) =>
      Object.entries(map)
        .map(([value, label]) => opt(value, label))
        .join('');
    const effort = {
      auto: t('模型默认', 'Model default'),
      none: t('关闭', 'None'),
      low: t('低', 'Low'),
      medium: t('中', 'Medium'),
      high: t('高', 'High'),
    };
    const guide = t(
      '测试连接和智能体调用共用额度，失败也计次，服务商可能计费。',
      'Connection tests and agents share a quota. Failed requests count and may incur fees.',
    );
    const privacy = hosted
      ? t(
          '密钥经本站 Supabase 服务加密，标签页仅暂存加密授权，刷新或退出即失效。建议使用短期、低额度的测试密钥，只输入虚构资料。',
          'This site’s Supabase service encrypts your key. Only the encrypted grant stays in this tab. Reloading or signing out ends access. Use a short-lived, low-limit test key and fictional data only.',
        )
      : t(
          '密钥仅暂存在本机服务内存中，授权到期、停用或重启服务后清除。请使用低额度测试密钥和虚构资料。',
          'The local server holds the key in memory until expiry, revocation or restart. Use a low-limit test key and fictional records.',
        );
    const enabledCount = Object.values(savedProfiles()).filter((x) => x.enabled).length;
    return `<form id="agent-settings" class="v-box v-stack" data-ui-form="agentSettings" method="${hosted ? 'dialog' : 'post'}" autocomplete="off">
      <div class="v-between"><h2>${t('模型与 API Key', 'Model & API key')}</h2>
        ${trial && !onBack ? `<a id="agent-trial-link" class="v-btn soft" href="/" target="_blank" rel="noopener noreferrer">${t('打开交班测试', 'Open handover test')}${icon('arrow')}</a>` : ui.tag(hosted ? t('仅当前标签页', 'This tab only') : t('本机临时授权', 'Local temporary access'))}
      </div>
      <div class="agent-target">
        <div id="agent-current" aria-live="polite"></div>
        <div id="agent-actions" class="v-row">
          ${btn('check', t('测试连接', 'Test connection'), 'id="agent-ping" disabled')}
          ${btn('', hosted ? t('查看余量', 'Check quota') : t('刷新状态', 'Refresh'), 'id="agent-refresh" disabled')}
          ${btn('', t('停用', 'Pause'), 'id="agent-revoke" disabled', 'plain')}
        </div>
        <small class="v-muted">${guide}</small>
      </div>
      <fieldset id="agent-fields" class="v-stack" disabled>
        <legend>${t('添加或更换密钥', 'Add or replace key')}</legend>
        <div class="agent-grid">
          ${field(t('服务商', 'Provider'), `<select name="provider">${options(providers())}</select>`)}
          ${field(t('API Key（密钥）', 'API key'), input('apiKey', '', 'type="password" autocomplete="new-password" required spellcheck="false" placeholder="' + t('粘贴服务商提供的 API Key', 'Paste your provider API key') + '"'))}${trial ? `<p class="v-muted" id="agent-file-note" hidden>${t('使用本机文件中的接口、模型和密钥。', 'Use the endpoint, model and key from local configuration.')}</p>` : ''}
          ${field(t('模型名称', 'Model ID'), input('model', 'gpt-6-luna', 'required maxlength="180" autocomplete="off"'))}
          ${field(t('接口地址', 'API base URL'), input('baseURL', endpoints.openai, 'type="url" required readonly maxlength="512" autocomplete="off"'))}
          ${field(t('调用上限（次）', 'Request limit'), input('limit', 10, `type="number" min="1" max="${hosted ? 100 : 1000}" required`))}
          ${field(t('失效时间（本机时间）', 'Expires at (local time)'), input('expiresAt', localMinute(now + 3600000), `type="datetime-local" min="${localMinute(now + 60000)}" max="${localMinute(now + maxLifetime)}" required`))}
        </div>
        ${ui.more(
          t('更多生成设置', 'Generation options'),
          `<div class="agent-grid">
          ${field(t('思考强度', 'Reasoning effort'), `<select name="effort">${options(effort)}</select>`)}
          ${field(t('输出上限（tokens）', 'Maximum output tokens'), input('maxTokens', 768, 'type="number" min="128" max="4096" required'))}
        </div>`,
          false,
          'settings',
        )}
        ${
          hosted
            ? `<div class="v-stack agent-defaults">
          <div class="v-row">${btn('save', t('保存默认参数', 'Save defaults'), 'id="agent-save-defaults"', 'soft')}<span id="agent-defaults-status" role="status"></span></div>
          <small>${
            CareCloud.active
              ? t(
                  '仅同步服务商、模型、思考强度、调用次数和输出上限。密钥、授权和失效时间不会同步。保存参数不会发起调用或更改当前授权。',
                  'Only provider, model, effort and limits sync. Keys, grants and expiry stay private. Saving makes no model call and does not change active access.',
                )
              : t(
                  '仅保存服务商、模型、思考强度、调用次数和输出上限。要共享默认参数，请先连接模拟库。',
                  'Save provider, model, effort and limits only. Connect the demo database first to share defaults.',
                )
          }</small>
        </div>`
            : ''
        }
      </fieldset>
      <small class="${hosted ? 'agent-privacy' : 'v-muted'}">${privacy}</small>
      <div class="v-row"><button id="agent-configure" class="v-btn solid" type="submit" disabled>${icon('save')}${t('生成临时授权', 'Create grant')}</button><span id="agent-status" role="status"></span></div>
      <div class="v-between"><small class="v-muted">${t(`本次授权包含 ${enabledCount} 个智能体，仅在手动操作时调用。`, `This grant covers ${enabledCount} agents. Calls require an explicit action.`)}</small>${btn(onBack ? 'check' : 'settings', onBack ? t('收起配置', 'Close settings') : t('管理智能体', 'Manage agents'), 'id="agent-agents"', 'soft')}</div>
    </form>`;
  };
}
