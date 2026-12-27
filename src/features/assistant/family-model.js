import { state, demoWorkspace } from '../../data/store.js';
import { exampleFor, demoNames } from '../../demo/patients.js';
import { currentRoute } from '../../core/navigation.js';
import { legacyHooks } from '../../core/hooks.js';
import { CareCloud } from '../../services/demo-cloud.js';
import { hostedAgentEnabled, hostedRequest } from '../../services/hosted-agent.js';
import { noteUsage } from '../../services/agent-runtime.js';
import { addCompanionMessage } from '../../legacy/companion.js';
import { buildFamilyContext } from './family-context.js';
import { containsPrivateData } from './care-boundary.js';
import { workTime } from '../staff/schedule.js';

const endpoint = '/api/trial/family';
const sources = ['report', 'watch', 'care'];

// A grant created before per-agent policies existed keeps its original access.
// With policies present, an omitted family agent is deliberately disabled.
function familyAccess(connection) {
  const grant = connection?.grant;
  const legacy = !!grant && !Object.hasOwn(grant, 'agents');
  const policy = grant?.agents?.family;
  const scopes = legacy
    ? sources
    : sources.filter(
        (key) => policy?.enabled === true && Array.isArray(policy.scopes) && policy.scopes.includes(key),
      );
  const shared = grant ? grant.limit - grant.used : 0;
  const remaining = scopes.length
    ? Math.max(0, Math.min(shared, legacy ? shared : policy.limit - (grant.agentUsed?.family ?? 0)))
    : 0;
  return {
    scopes,
    remaining,
    model: policy?.model || grant?.model,
    usable: !!(
      connection?.ready &&
      connection.ticket &&
      remaining > 0 &&
      Date.parse(grant.expiresAt) > Date.now()
    ),
  };
}

// Keep the transport's fixed schema, with no data in unauthorized categories.
function scopedContext(context, scopes) {
  return Object.fromEntries(sources.map((key) => [key, scopes.includes(key) ? context[key] : []]));
}

export function createFamilyModel(ui) {
  const { h, t, btn } = ui;
  const hosted = !import.meta.env.CARE_LOCAL_TRIAL;
  if (hosted) {
    window.addEventListener('pageshow', (event) => {
      if (event.persisted && currentRoute() === 'care-assistant') legacyHooks.render();
    });
  }
  const groups = () => [
    ['report', t('报告与评估', 'Report and assessments')],
    ['watch', t('手环', 'Wristband')],
    ['care', t('日常照护', 'Daily care')],
  ];
  // A demo ID selects a synthetic record, never a model credential.
  function available(c) {
    return (
      (!hosted || hostedAgentEnabled()) &&
      demoWorkspace &&
      (hosted || !CareCloud.active) &&
      currentRoute() === 'care-assistant' &&
      ui.role() === 'family' &&
      state.portal.mode === 'family' &&
      sessionStorage.getItem('care.access.v2') === 'demo-family' &&
      ui.familyId() === c.patient.id &&
      exampleFor(c.patient.id) &&
      !c.patient.archivedAt &&
      state.portal.patientId === c.patient.id &&
      state.portal.visitId === c.visit.id &&
      c.visit.patientId === c.patient.id
    );
  }

  function preview(context, scopes) {
    return groups()
      .filter(([key]) => (scopes ? scopes.includes(key) : context[key]?.length))
      .map(
        ([key, title]) => `<div><strong>${title}</strong>
      ${Array.isArray(context[key]) && context[key].length ? '<ul>' + context[key].map((line) => '<li>' + h(line) + '</li>').join('') + '</ul>' : '<p>' + t('暂无记录', 'No records') + '</p>'}</div>`,
      )
      .join('');
  }
  let send;
  // Keep the switch on only when this view re-renders after its own successful reply.
  let resume;
  function mount(c, context, original, asOf) {
    const panel = document.getElementById('family-ai');
    if (!panel || !available(c) || original !== state) return;
    const live = () => panel.isConnected && available(c) && original === state;
    const toggle = panel.querySelector('#family-ai-enabled');
    const status = panel.querySelector('#family-ai-status');
    const label = panel.querySelector('#family-ai-target');
    const refresh = panel.querySelector('#family-ai-refresh');
    const sample = panel.querySelector('#family-ai-sample');
    const details = panel.querySelector('#family-ai-context');
    const form = document.getElementById('v-chat');
    const submit = form.querySelector('button[type=submit]');
    const questionField = form.elements.question;
    const next = resume;
    resume = undefined;
    let connection;
    let busy = false;

    function accessMessage(usable, grant, scopes) {
      if (!usable) {
        if (grant && !scopes.length)
          return t(
            '本次授权未启用家属助手，当前使用本地回答。',
            'Family AI is disabled for this grant. Using local replies.',
          );
        if (hosted && !grant)
          return t(
            '请用演示管理员在本标签页生成临时授权，再到「管理首页」点击「切换演示角色」，选择家属账号。',
            'Create access as the demo administrator in this tab, then select Switch demo role on Admin home and choose a family account.',
          );
        return grant
          ? t(
              '授权已结束。请重新授权或使用本地回答。',
              'Access ended. Renew your grant or use local replies.',
            )
          : t(
              '当前使用本地回答。如需 AI，请先在同一浏览器的管理员系统设置生成临时授权。',
              'Using local replies. Create temporary access in admin settings in this browser to enable AI.',
            );
      }
      if (!toggle.checked)
        return t(
          '当前使用本地回答。勾选后，提问和快捷问题都会使用模型额度。',
          'Using local replies. Enable AI to use your grant for typed questions and shortcuts.',
        );
      return hosted
        ? t(
            '本次问题和下方摘要将经本站 Supabase 服务发给上方服务商。仅用虚构资料。失败也计次，可能计费。刷新页面或退出后授权失效。',
            'Your question and the summary below go through this site’s Supabase service to the provider. Use fictional data only. Failed requests count and fees may apply. Reloading or signing out ends access.',
          )
        : t(
            '只向上方服务商发送本次问题和下方摘要。每次提问可能计费，失败也计次。请勿输入真实个人信息。',
            'Only this question and the preview below go to the provider. Failed calls also count. Fees may apply. Use fictional data only.',
          );
    }

    function update(note = '') {
      const grant = connection?.grant;
      const { usable, scopes, model, remaining } = familyAccess(connection);
      const localOnly = hosted && connection?.source === 'paused' && !note;
      panel.classList.toggle('local-only', localOnly);
      panel.querySelector('.local-mode').hidden = !localOnly;
      if (!usable) toggle.checked = false;
      toggle.disabled = busy || !usable;
      refresh.disabled = busy;
      sample.hidden = !toggle.checked;
      sample.disabled = busy;
      sample.querySelector('span').textContent =
        scopes.length === sources.length
          ? t('试问三类记录有哪些变化', 'Try a question about all three sources')
          : t('试问已授权记录有哪些变化', 'Try a question about shared records');
      details.hidden = !usable;
      details.querySelectorAll(':scope > div').forEach((node) => node.remove());
      if (usable) details.insertAdjacentHTML('beforeend', preview(context, scopes));
      submit.disabled = busy;
      questionField.readOnly = busy;
      label.textContent =
        grant && scopes.length
          ? [grant.host, model, t('剩余 ' + remaining + ' 次', remaining + ' requests left')].join(' · ')
          : '';
      submit.querySelector('span').textContent = busy
        ? t('整理中…', 'Working…')
        : toggle.checked
          ? t('问 AI', 'Ask AI')
          : t('发送', 'Send');
      status.textContent = note || accessMessage(usable, grant, scopes);
      const local = panel.querySelector('.local-mode');
      if (localOnly) local.append(status);
      else if (local.contains(status)) panel.querySelector('#family-ai-context').before(status);
    }
    async function load(restore = false) {
      // Do not leave the previous grant's preview on screen during a refresh.
      connection = null;
      update(t('正在读取授权…', 'Checking access…'));
      refresh.disabled = true;
      try {
        const res = hosted
          ? await hostedRequest('')
          : await fetch(endpoint, { cache: 'no-store', redirect: 'error' });
        const data = await res.json();
        if (!live()) return;
        if (!res.ok) throw new Error();
        connection = data;
        toggle.checked = !!(
          restore &&
          next &&
          next.patient === c.patient &&
          next.visit === c.visit &&
          next.ticket === data.ticket
        );
        update();
      } catch {
        if (!live()) return;
        connection = null;
        update(
          t(
            '无法读取当前浏览器的授权。仍可使用本地回答。',
            'Could not read access for this browser. Local replies are available.',
          ),
        );
      }
    }
    toggle.onchange = () => update();
    refresh.onclick = () => load();
    sample.onclick = () => {
      questionField.value =
        familyAccess(connection).scopes.length === sources.length
          ? t(
              '结合最近的报告、手环和日常照护记录，哪些变化值得下次和医生核对？',
              'What changes in the report, wristband and daily care notes should I discuss with the doctor?',
            )
          : t(
              '结合本次提供的记录，哪些变化值得下次和医生核对？',
              'What changes in the shared records should I discuss with the doctor?',
            );
      questionField.dispatchEvent(new Event('input', { bubbles: true }));
      questionField.focus();
    };
    async function request(question, clearDraft, shared, model) {
      busy = true;
      update(t('正在根据当前资料整理回答…', 'Reviewing these records…'));
      const started = performance.now();
      let usage = { error: 'network' };
      try {
        const body = { question, context: shared, language: t('zh', 'en') };
        const response = hosted
          ? await hostedRequest('family', body, connection.ticket)
          : await fetch(endpoint, {
              method: 'POST',
              redirect: 'error',
              cache: 'no-store',
              headers: { 'Content-Type': 'application/json', 'X-Care-Trial': connection.ticket },
              body: JSON.stringify(body),
            });
        const data = await response.json();
        usage = {
          elapsed: data.elapsed,
          tokens: data.tokens,
          error: response.ok && data.text ? '' : data.error || '模型响应不可用',
        };
        if (!live()) return;
        busy = false;
        if (data.grant) connection = data;
        if (!response.ok || !data.text) {
          if (data.refresh || response.status === 403 || (hosted && !data.grant)) connection = null;
          update(
            hosted
              ? t(
                  '未能生成回答，未自动重试。可点「查看余量」核对授权，或继续使用本地回答。',
                  'Reply failed. No automatic retry. Check the quota or use local replies.',
                )
              : t(
                  (data.error || '未能生成回答。') + ' 未自动重试，可刷新授权或使用本地回答。',
                  'Reply failed. No automatic retry. Refresh access or use local replies.',
                ),
          );
          return;
        }
        const visitId = c.visit.id;
        addCompanionMessage(c.patient.id, 'user', question, { visitId });
        addCompanionMessage(c.patient.id, 'assistant', data.text, {
          intent: 'family-model',
          visitId,
          question,
          actions: ['report', 'handoff'],
          model: data.model || model,
          modelContext: shared,
        });
        clearDraft();
        if (data.ready) resume = { patient: c.patient, visit: c.visit, ticket: data.ticket };
        legacyHooks.save();
        legacyHooks.render();
      } catch {
        if (!live()) return;
        busy = false;
        connection = null;
        update(
          t(
            hosted
              ? '未能收到回答。请点「查看余量」核对剩余次数，未自动重试。'
              : '未能收到回答。请先刷新授权确认剩余次数，本次未自动重试。',
            'No reply. Check the quota before retrying. No automatic retry.',
          ),
        );
      } finally {
        noteUsage('family', model, started, usage);
      }
    }
    send = (question, clearDraft) => {
      if (!live()) return false;
      if (busy) return true;
      if (!toggle.checked) return false;
      const { usable, scopes, model } = familyAccess(connection);
      if (!usable) {
        update(t('授权已失效，请重新授权。', 'Access expired. Create a new grant.'));
        return true;
      }
      if (
        containsPrivateData(question) ||
        state.patients.some((p) => p.name && question.includes(p.name)) ||
        [...demoNames.values()].some((names) =>
          names.some((name) => question.toLowerCase().includes(name.toLowerCase())),
        )
      ) {
        update(
          t(
            '请先删去姓名、编号、联系方式或密钥，再用虚构资料提问。',
            'Remove names, IDs, contact details or keys. Use only fictional information.',
          ),
        );
        return true;
      }
      // Recheck the preview at its original minute so typing across the minute
      // boundary doesn't silently substitute a different wristband sample.
      const shared = scopedContext(context, scopes);
      if (
        workTime().slice(0, 10) !== asOf.slice(0, 10) ||
        JSON.stringify(shared) !==
          JSON.stringify(scopedContext(buildFamilyContext(state, c, asOf), scopes))
      ) {
        legacyHooks.render();
        legacyHooks.toast(
          t(
            '资料已更新，请确认新的摘要再发送。',
            'Records changed. Review the new summary before sending.',
          ),
        );
        return true;
      }
      request(question, clearDraft, shared, model);
      return true;
    };
    load(true);
  }
  return {
    ask: (question, clearDraft) => send?.(question, clearDraft),
    panel(c) {
      if (!available(c)) return '';
      const asOf = workTime();
      const context = buildFamilyContext(state, c, asOf);
      const original = state;
      queueMicrotask(() => mount(c, context, original, asOf));
      return `<section class="v-box family-ai" id="family-ai">
        <details class="local-mode" hidden><summary>${t('当前使用本地回答 · 如何启用 AI？', 'Local replies · How do I enable AI?')}</summary></details>
        <div class="v-between">
          <label class="v-tick"><input type="checkbox" id="family-ai-enabled" disabled><strong>${t('用 AI 解读记录', 'Ask AI about these records')}</strong>${ui.tag(t('模拟患者', 'Sample patient'))}</label>
          <span class="v-muted" id="family-ai-target"></span>
          ${btn('', hosted ? t('查看余量', 'Check quota') : t('刷新授权', 'Refresh access'), 'id="family-ai-refresh" disabled', 'plain')}
        </div>
        <p role="status" id="family-ai-status">${t('正在读取授权…', 'Checking access…')}</p>
        <details id="family-ai-context" hidden><summary>${t('查看将发送的资料摘要', 'Preview records for AI')}</summary></details>
        ${btn('chat', t('试问三类记录有哪些变化', 'Try a question about all three sources'), 'id="family-ai-sample" hidden', 'soft')}
      </section>`;
    },
    sources(m) {
      return `<details class="family-ai-sources"><summary>${t('查看回答时提供的资料', 'Records provided for this answer')}</summary>${preview(m.modelContext)}</details>`;
    },
  };
}
