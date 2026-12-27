import { agentDefinitions as catalog, scopeLabels } from '../../../scripts/care-agents.mjs';
import {
  agentAvailable,
  agentAccess,
  runAgent,
  savedProfiles,
  saveProfiles,
  usageEvents,
} from '../../services/agent-runtime.js';
import { currentRoute } from '../../core/navigation.js';
import { renderMarkdown } from '../../ui/markdown.js';

const samples = {
  clinical: '5 月 1 日入院，5 月 7 日转入康复科。',
  scales: '5 月 3 日 CRS-R 总分 7，视觉 1。5 月 7 日总分 9，视觉 2。同期 SECONDs 由 3 变为 4。',
  wearable: '5 月 7 日手环有效覆盖 18 小时，充电 2 小时，缺测 4 小时。',
  eeg: '5 月 6 日书面脑电报告记录背景以慢波为主，部分时段有伪迹。',
  structural: '5 月 3 日结构 MRI 报告提及双侧额叶信号改变，未提供体积定量。',
  functional: '5 月 4 日静息态 fMRI 书面报告提示头动影响，未提供任务态结论。',
  diffusion: '5 月 3 日弥散 MRI 书面记录提及局部弥散信号改变，未提供定量结果。',
  pet: '5 月 8 日 PET 书面报告描述局部代谢减低，未提供对照数值。',
  care: '5 月 7 日家属记录上午睁眼两次。',
  followup: '5 月 8 日电话未接通，约定 5 月 9 日回拨。',
  reports: '5 月 7 日已签发简报记录本周完成两次评估。',
  prompts: '核实昨天手环充电时段和上轮随访提到的照护安排。',
  survey: '本次通话已接通，接听人为主要照护人。',
  notes: '家属希望下周再联系。具体日期未确定。',
  report: '5 月 7 日已核对 CRS-R 总分 9，上次为 7。',
  watch: '5 月 7 日手表充电 2 小时。',
};
const trials = new Map();

export function agentConsole(ui) {
  const { h, t, field, input, btn, action, icon, tag, opt } = ui;
  if (!agentAvailable() || !ui.adminActor()) return '';
  const label = (id) => t(...catalog[id].title);
  const names = {
    staff: t('工作人员', 'Care team'),
    volunteer: t('志愿者', 'Volunteer'),
    family: t('家属', 'Family'),
  };
  const title = (id) => {
    const role = names[catalog[id].role];
    return label(id).startsWith(role) ? label(id) : role + ' · ' + label(id);
  };
  const profiles = savedProfiles();
  const choices = Object.keys(catalog)
    .map((id) => opt(id, title(id), 'staff'))
    .join('');
  const setup = () =>
    btn('settings', t('模型与 API', 'Model & API'), action('admin-view', 'settings:api'), 'soft');
  function mount() {
    const root = document.querySelector('#agent-console');
    if (!root) return;
    const live = () =>
      root.isConnected && currentRoute() === 'admin-assistants' && ui.adminActor() && agentAvailable();
    const q = (s) => root.querySelector(s);
    const select = q('#agent-choice');
    let active = null,
      busy = false,
      version = 0;
    const form = q('#policy-editor'),
      status = q('#policy-status'),
      test = q('#policy-test'),
      feedback = q('#policy-feedback');
    function render() {
      const id = select.value,
        p = profiles[id],
        d = catalog[id];
      const opts = [
        ['inherit', '跟随授权', 'Inherit'],
        ['auto', '服务商默认', 'Provider default'],
        ['none', '关闭', 'None'],
        ['low', '低', 'Low'],
        ['medium', '中', 'Medium'],
        ['high', '高', 'High'],
      ];
      form.innerHTML = `<div class="v-between"><label class="v-tick"><input type="checkbox" name="enabled" ${p.enabled ? 'checked' : ''}><b>${t('启用此智能体', 'Enable this agent')}</b></label>${tag(names[d.role])}</div>
    <div class="agent-grid">
    ${field(t('模型 ID', 'Model ID'), input('model', p.model, 'maxlength="120" autocomplete="off" placeholder="' + t('留空跟随授权', 'Inherit if blank') + '"'))}
    ${field(t('思考强度', 'Reasoning effort'), '<select name="effort">' + opts.map(([v, cn, en]) => opt(v, t(cn, en), p.effort)).join('') + '</select>')}
    ${field(t('每次授权调用上限', 'Requests per grant'), input('limit', p.limit, 'type="number" min="1" max="1000" required'))}
    ${field(t('单次输出上限（tokens）', 'Output tokens per call'), input('maxTokens', p.maxTokens, 'type="number" min="128" max="4096" required'))}
    </div>
    <p class="v-muted">${t('共享系统设置中的服务商与有效期。次数、单次输出同时受总授权限制，以较小值为准。', 'Uses the provider and expiry in Settings. The lower of the grant and agent limits applies.')}</p>
    <fieldset class="policy-scopes"><legend>${t('允许读取的摘要', 'Allowed summaries')}</legend>
      ${d.scopes.map((s) => `<label class="v-tick"><input type="checkbox" name="scope" value="${s}" ${p.scopes.includes(s) ? 'checked' : ''}>${t(...scopeLabels[s])}</label>`).join('')}
    </fieldset>
    ${field(t('补充提示词（选填）', 'Optional prompt'), ui.area('prompt', p.prompt, t('例如，按日期列出三点，不填写患者信息或密钥', 'For example, list three dated points. No personal data or keys.'), 'maxlength="480"'))}
    <p class="v-muted">${t(d.instruction, 'Instructions may refine presentation within the task and data permissions.')}</p>
    <div class="v-row"><button class="v-btn solid" type="submit">${icon('save')}${t('保存到下次授权', 'Save for next grant')}</button>${setup()}</div>`;
      status.textContent = '';
      feedback.textContent = '';
      active = null;
      test.disabled = true;
      drawResults();
      void refresh();
    }
    function drawResults() {
      const rows = trials.get(select.value) || [];
      q('#policy-comparison').innerHTML = rows
        .map(
          ({ model, effort, time, text }, i) =>
            `<article><b>${i ? t('上次', 'Previous') : t('本次', 'Latest')} · ${h(model)} · ${h(effort)}</b><p class="v-muted">${h(time)}</p><div class="assistant-md">${renderMarkdown(text)}</div></article>`,
        )
        .join('');
      const reasons = {
        network: t('连接或服务异常', 'Service unavailable'),
        response: t('输出不完整或格式异常', 'Incomplete output'),
        timeout: t('超时', 'Timeout'),
        input: t('输入未通过校验', 'Invalid input'),
        quota: t('授权或额度不足', 'Access or quota'),
      };
      const rowsLog = usageEvents();
      q('#policy-log').innerHTML = rowsLog.length
        ? rowsLog
            .map(
              (row) =>
                `<article class="v-line"><div class="v-between"><strong>${h(label(row.id))}</strong>${tag(row.reason ? reasons[row.reason] || row.reason : t('成功', 'Success'), row.reason ? 'warm' : '')}</div><p class="v-muted">${h(new Date(row.at).toLocaleString())} · ${h(row.model)} · ${h(String(row.elapsed))} ms · ${row.tokens == null ? t('用量未返回', 'Usage unavailable') : h(String(row.tokens)) + ' tokens'}</p></article>`,
            )
            .join('')
        : t('当前标签页尚无调用记录。', 'No calls in this tab.');
    }
    async function refresh() {
      const id = select.value,
        stamp = ++version;
      q('#policy-active').textContent = t('读取授权中…', 'Checking access…');
      q('#policy-example').textContent = '';
      const a = await agentAccess(id);
      if (!live() || stamp !== version) return;
      active = a;
      q('#policy-active').textContent = a.ready
        ? [
            a.host,
            a.model,
            a.effort,
            t('可用 ' + a.remaining + ' 次', a.remaining + ' uses left'),
            a.maxTokens + ' tokens',
            t('已授权 ' + a.scopes.length + ' 类摘要', a.scopes.length + ' allowed sources'),
          ].join(' · ')
        : t(a.issue, 'Disabled, missing or expired grant. Check Settings.');
      const context = sampleData(id, a.scopes);
      q('#policy-example').textContent = Object.values(context).flat().join('\n');
      test.disabled = busy || !a.ready;
    }
    function sampleData(id, scopes) {
      const context = Object.fromEntries(scopes.map((s) => [s, [samples[s]]]));
      if (id === 'family') for (const s of catalog.family.scopes) context[s] ??= [];
      return context;
    }
    select.onchange = render;
    form.onsubmit = (e) => {
      e.preventDefault();
      if (!live() || !form.reportValidity()) return;
      const fd = new FormData(form);
      const value = {
        enabled: fd.has('enabled'),
        model: fd.get('model').trim(),
        effort: fd.get('effort'),
        limit: Number(fd.get('limit')),
        maxTokens: Number(fd.get('maxTokens')),
        scopes: fd.getAll('scope'),
        prompt: fd.get('prompt').trim(),
      };
      const next = { ...profiles, [select.value]: value };
      if (!value.scopes.length) {
        status.textContent = t('至少保留一种允许的摘要。', 'Choose at least one summary.');
        return;
      }
      if (!saveProfiles(next)) {
        status.textContent = t(
          '未保存，请检查模型 ID 和提示词，不可包含身份信息或密钥。',
          'Not saved. Check the model and prompt. Omit IDs and keys.',
        );
        return;
      }
      profiles[select.value] = value;
      status.textContent = t(
        '已保存。请在系统设置重新生成授权。现有授权仍按原设置运行，立即停用请撤销授权。',
        'Saved. Create a new grant to apply changes. Revoke the old grant to stop it immediately.',
      );
    };
    test.onclick = async () => {
      if (!live() || !active?.ready || busy) return;
      const id = select.value,
        a = active;
      busy = true;
      test.disabled = select.disabled = true;
      feedback.textContent = t('正在生成…', 'Running…');
      try {
        const question = ['staff', 'family'].includes(id)
          ? t('请概括记录到的变化和缺失信息。', 'Summarize recorded changes and missing information.')
          : '';
        const result = await runAgent(a, {
          id,
          question,
          language: t('zh', 'en'),
          context: sampleData(id, a.scopes),
        });
        if (!live()) return;
        trials.set(
          id,
          [
            { ...result, effort: a.effort, time: new Date().toLocaleTimeString() },
            ...(trials.get(id) || []),
          ].slice(0, 2),
        );
        feedback.textContent = t(
          '仅供对比，未写入任何档案。',
          'For comparison only. No records changed.',
        );
      } catch (e) {
        if (live())
          feedback.textContent = t(e.message + ' 未自动重试。', 'Test failed. No automatic retry.');
      } finally {
        busy = false;
        if (live()) {
          select.disabled = false;
          drawResults();
          await refresh();
        }
      }
    };
    render();
  }
  queueMicrotask(mount);
  return `<section class="v-box v-stack" id="agent-console">
   <div class="v-between"><h2>${icon('settings')}${t('智能体管理', 'Agent management')}</h2>${tag(t('仅模拟病例', 'Demo only'))}</div>
   ${field(t('选择智能体', 'Choose agent'), '<select id="agent-choice">' + choices + '</select>')}
   <div class="policy-access"><b>${t('当前授权', 'Current grant')}</b><span id="policy-active" role="status"></span></div>
   <p class="v-muted">${t('以下设置保存在此标签页，重新生成临时授权后生效。只发送授权范围内的文字摘要。', 'Changes stay in this tab and apply to the next grant. Only approved text summaries are shared.')}</p>
   <form class="v-stack" id="policy-editor" autocomplete="off"></form><p role="status" id="policy-status"></p>
   <details class="v-more"><summary>${t('测试与效果对比', 'Test and compare')}</summary><div class="v-stack">
    <p id="policy-example"></p>
    <p class="v-muted">${t('使用当前已生效的设置和固定虚构样例。每次测试消耗 1 次，失败也可能计费。仅在本页会话对照最近两次输出。', 'Uses the active grant with a fixed fictional example. One call per test. Fees can apply on failure. Compare the last two outputs.')}</p>
    ${btn('chat', t('测试一次', 'Test once'), 'id="policy-test" disabled', 'soft')}<p role="status" id="policy-feedback"></p><div id="policy-comparison"></div>
   </div></details>
   <details class="v-more"><summary>${t('调用记录与用量', 'Usage and failures')}</summary><div class="v-stack"><p class="v-muted">${t('仅本标签页最近 100 次平台智能体请求，含测试。不保存输入和回答。', 'Last 100 platform agent requests in this tab, including tests. No input or reply text.')}</p><div id="policy-log"></div></div></details>
 </section>`;
}
