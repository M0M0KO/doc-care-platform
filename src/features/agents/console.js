import { agentDefinitions as catalog, scopeLabels } from '../../../scripts/care-agents.mjs';
import {
  agentAvailable,
  agentAccess,
  runAgent,
  savedProfiles,
  saveProfiles,
  usageEvents,
} from '../../services/agent-runtime.js';
import { demoContext } from './demo-context.js';
import { state } from '../../data/store.js';
import { purpose, questions } from './agent-purpose.js';
import { currentPanel, panelPath, currentRoute } from '../../core/navigation.js';
import { renderMarkdown } from '../../ui/markdown.js';

export function agentKeyButton(ui) {
  return agentAvailable() && ui.adminActor()
    ? ui.btn(
        'settings',
        ui.t('配置 API Key', 'Configure API key'),
        'id="agent-open-key" aria-controls="agent-api-panel" aria-expanded="false"',
        'soft',
      )
    : '';
}

export function agentConsole(ui, selectors, patients, visitsOf) {
  const { h, t, field, input, btn, icon, tag, opt } = ui;
  const role = currentPanel();
  const interactive = agentAvailable();
  const label = (id) => t(...catalog[id].title);
  const names = {
    staff: t('工作人员', 'Care team'),
    volunteer: t('志愿者', 'Volunteer'),
    family: t('家属', 'Family'),
  };
  const profiles = savedProfiles();
  const ids = Object.keys(catalog).filter((id) => catalog[id].role === role);
  const choices = ids.map((id) => opt(id, label(id), ids[0])).join('');
  const directory =
    ids.length > 1
      ? `<details class="v-more agent-directory"><summary>${t('查看全部用途', 'All tasks')} · ${ids.length}</summary>
    <div>${ids.map((id) => `<button type="button" data-agent-pick="${id}"><strong>${h(label(id))}</strong><span>${h(purpose(id, t))}</span></button>`).join('')}</div></details>`
      : '';
  function mount() {
    const root = document.querySelector('#agent-console');
    if (!root || root.dataset.role !== role) return;
    const live = () =>
      root.isConnected &&
      currentRoute() === 'admin-assistants' &&
      currentPanel() === role &&
      ui.adminActor();
    const q = (s) => root.querySelector(s);
    const select = q('#agent-choice');
    const keyButton = document.getElementById('agent-open-key');
    const panel = document.getElementById('agent-api-panel');
    const keyLabel = keyButton?.querySelector('span');
    const trials = new Map();
    function closePanel() {
      if (!live()) return;
      panel.replaceChildren();
      panel.hidden = true;
      keyButton.setAttribute('aria-expanded', 'false');
      keyLabel.textContent = t('配置 API Key', 'Configure API key');
      keyButton.focus();
      void refresh();
    }
    if (keyButton)
      keyButton.onclick = () => {
        if (!live() || busy || !agentAvailable()) return;
        if (!panel.hidden) return closePanel();
        panel.innerHTML = ui.modelSettings(closePanel);
        panel.hidden = false;
        keyButton.setAttribute('aria-expanded', 'true');
        keyLabel.textContent = t('收起配置', 'Close settings');
        void refresh();
      };
    let active = null,
      busy = false,
      version = 0,
      preview;
    const form = q('#policy-editor'),
      status = q('#policy-status'),
      test = q('#policy-test'),
      feedback = q('#policy-feedback');
    function render() {
      const id = select.value,
        p = profiles[id],
        d = catalog[id];
      q('#policy-instruction').textContent = purpose(id, t);
      q('#policy-question-field').innerHTML = questions[id]
        ? field(
            t('试用问题', 'Test question'),
            `<select id="policy-question">${questions[id].map((pair, i) => opt(i, t(...pair))).join('')}</select>`,
          )
        : '';
      if (form) {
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
    <div class="v-row"><button class="v-btn solid" type="submit">${icon('save')}${t('保存到下次授权', 'Save for next grant')}</button></div>`;
        status.textContent = '';
      }
      active = null;
      test.disabled = true;
      prepare();
      void refresh();
    }
    function prepare() {
      if (!live()) return;
      const id = select.value;
      const patient = q('#assistant-patient').value;
      const visit = q('#assistant-visit').value;
      const question = q('#policy-question')?.selectedOptions[0]?.textContent || '';
      const language = t('zh', 'en');
      const scopes = active?.ready ? active.scopes : profiles[id].scopes;
      const contextFor = (p, v) => demoContext(state, p, v, id, scopes, language);
      const context = contextFor(patient, visit);
      const entries = Object.entries(context).filter(([, lines]) => lines.length);
      const hasData = entries.length > 0;
      const key = JSON.stringify([id, patient, visit, question]);
      preview = { key, hasData, data: { id, language, question, context } };
      feedback.textContent = '';
      const example = q('#policy-example');
      const empty = q('#policy-empty');
      const suggest = q('#policy-suggest');
      q('#policy-sources').hidden = !hasData;
      empty.hidden = hasData;
      suggest.hidden = true;
      example.innerHTML = entries
        .map(
          ([scope, lines]) =>
            `<section><strong>${h(t(...scopeLabels[scope]))}</strong>${lines.map((line) => `<p>${h(line)}</p>`).join('')}</section>`,
        )
        .join('');
      q('#policy-count').textContent = entries.map(([s]) => t(...scopeLabels[s])).join(' · ');
      if (!hasData) {
        for (const other of patients) {
          const match = visitsOf(other.id).find((v) =>
            Object.values(contextFor(other.id, v.id)).some((lines) => lines.length),
          );
          if (!match) continue;
          suggest.hidden = false;
          suggest.textContent =
            t('切换到 ', 'Select ') + ui.patientOption(other.id) + ' · ' + match.date;
          suggest.onclick = () => {
            if (!live() || busy) return;
            const field = q('#assistant-patient');
            field.value = other.id;
            field.dataset.visit = match.id;
            field.dispatchEvent(new Event('change', { bubbles: true }));
          };
          break;
        }
      }
      test.disabled = busy || !active?.ready || !hasData || !panel.hidden;
      drawResults();
    }
    root.addEventListener('casechange', prepare);
    q('#policy-question-field').addEventListener('change', prepare);
    root.querySelectorAll('[data-agent-pick]').forEach((button) => {
      button.onclick = () => {
        if (!live() || busy) return;
        select.value = button.dataset.agentPick;
        button.closest('details').open = false;
        render();
        select.focus();
      };
    });
    function drawResults() {
      const rows = trials.get(preview.key) || [];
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
      if (!interactive) return;
      const rowsLog = usageEvents().filter((row) => catalog[row.id].role === role);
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
      test.disabled = true;
      const indicator = q('#policy-active');
      if (!interactive) {
        indicator.textContent = gpt
          ? t(
              '本站仅预览演示资料。请在主站使用 API Key 测试。',
              'Preview only. Use the main site to test with an API key.',
            )
          : t(
              '当前可预览资料。请通过支持模型的演示服务测试。',
              'Preview only. Use a model-enabled demo for tests.',
            );
        return;
      }
      if (!panel.hidden) {
        indicator.textContent = t(
          '收起上方配置后即可查看最新授权。',
          'Close settings to refresh access.',
        );
        return;
      }
      indicator.textContent = t('读取授权中…', 'Checking access…');
      const a = await agentAccess(id);
      if (!live() || stamp !== version) return;
      active = a;
      indicator.textContent = a.ready
        ? [
            a.host,
            a.model,
            a.effort,
            t('可用 ' + a.remaining + ' 次', a.remaining + ' uses left'),
            a.maxTokens + ' tokens',
            t('已授权 ' + a.scopes.length + ' 类摘要', a.scopes.length + ' allowed sources'),
          ].join(' · ')
        : t(a.issue, 'Disabled, missing or expired grant. Check Settings.');
      prepare();
    }
    select.onchange = render;
    if (form)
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
          '已保存。请在本页顶部点「配置 API Key」，重新生成授权后生效。',
          'Saved. Use Configure API key at the top of this page to create a new grant and apply the changes.',
        );
      };
    test.onclick = async () => {
      if (!live() || !agentAvailable() || !active?.ready || test.disabled || busy || !preview?.hasData)
        return;
      const { key, data } = preview,
        a = active;
      busy = true;
      const controls = root.querySelectorAll(
        '#assistant-patient,#assistant-visit,#agent-choice,#policy-question,[data-agent-pick]',
      );
      controls.forEach((el) => (el.disabled = true));
      test.disabled = true;
      feedback.textContent = t('正在生成…', 'Running…');
      try {
        const result = await runAgent(a, data);
        if (!live() || key !== preview.key) return;
        trials.set(
          key,
          [
            { ...result, effort: a.effort, time: new Date().toLocaleTimeString() },
            ...(trials.get(key) || []),
          ].slice(0, 2),
        );
        feedback.textContent = t(
          '仅供对比，未写入患者档案。',
          'For comparison only. No records changed.',
        );
      } catch (e) {
        if (live())
          feedback.textContent = t(e.message + ' 未自动重试。', 'Test failed. No automatic retry.');
      } finally {
        busy = false;
        if (live()) {
          controls.forEach((el) => (el.disabled = false));
          const message = feedback.textContent;
          drawResults();
          await refresh();
          if (live() && preview.key === key) feedback.textContent = message;
        }
      }
    };
    render();
  }
  queueMicrotask(mount);
  const settings = interactive
    ? `<details id="policy-settings" class="v-more"><summary>${icon('settings')}${t('模型、资料权限与提示词', 'Model, sources and instructions')}</summary><div class="v-stack">
    <p class="v-muted">${t('保存后，重新生成临时授权才会应用这些设置。', 'Save and create a new grant to apply changes.')}</p>
    <form class="v-stack" id="policy-editor" autocomplete="off"></form><p role="status" id="policy-status"></p>
  </div></details>
  <details class="v-more"><summary>${t('调用记录与用量', 'Usage and failures')}</summary><div class="v-stack"><p class="v-muted">${t('仅显示本标签页的调用时间、模型、用量和结果状态。', 'This tab only. Times, models, usage and status.')}</p><div id="policy-log"></div></div></details>`
    : '';
  const gpt = location.hostname === 'doc-care-platform-design.momokoyjt.chatgpt.site';
  const fullSite = gpt
    ? `<a class="v-btn soft" target="_blank" rel="noopener noreferrer" href="https://momokoyjt.top/doc-care-platform/#${panelPath('admin-assistants', role)}">${t('在主站配置并试用', 'Try with a key on the main site')}</a>`
    : '';
  return `<section class="v-box v-stack" id="agent-console" data-role="${role}">
    <div class="v-between"><h2>${h(names[role])}${t('智能体', ' assistants')}</h2>${directory}</div>
    <div class="policy-task">${field(t('选择智能体', 'Choose assistant'), '<select id="agent-choice">' + choices + '</select>')}<p id="policy-instruction" aria-live="polite"></p></div>
    ${selectors}
    <div id="policy-question-field"></div>
    <details id="policy-sources" class="v-more" hidden><summary>${interactive ? t('查看发送内容', 'Review input') : t('预览资料', 'Preview records')}<small id="policy-count"></small></summary><div id="policy-example"></div></details>
    <div class="v-between" id="policy-empty" hidden><p>${t('这次访视没有该智能体可用的资料，请更换患者或日期。', 'No eligible records for this task. Choose a different patient or date.')}</p><button id="policy-suggest" type="button" class="v-btn soft" hidden></button></div>
    <div class="policy-access"><div><span id="policy-active" role="status"></span>
    ${interactive ? `<small>${t('每次测试占用 1 次额度，服务商可能计费。仅对比同一患者、日期和问题的最近两次结果。', 'One request per test. Fees may apply. Compare the two latest results for this patient, visit and question.')}</small>` : ''}</div>
    ${btn('chat', t('测试一次', 'Test once'), 'id="policy-test" disabled' + (interactive ? '' : ' hidden'), 'solid')}${fullSite}</div>
    <p role="status" id="policy-feedback"></p><div id="policy-comparison"></div>
    ${settings}
  </section>`;
}
