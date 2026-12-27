import { checkedForModel } from '../raw/reviews.js';
import { agentDefinitions, scopeLabels } from '../../../scripts/care-agents.mjs';
import { state, demoWorkspace } from '../../data/store.js';
import { demoNames } from '../../demo/patients.js';
import { currentPanel, currentRoute } from '../../core/navigation.js';
import { agentAccess, agentAvailable, runAgent } from '../../services/agent-runtime.js';
import { renderMarkdown } from '../../ui/markdown.js';
import { containsPrivateData } from '../assistant/care-boundary.js';
import { onLeave } from '../coordination/admin-ops.js';
import { patientContext } from './patient-context.js';

const tasks = Object.entries(agentDefinitions).filter(([, def]) => def.role === 'staff');
const draftField = new Map([
  ['professional', 'professional'],
  ['combined', 'professional'],
  ['brief', 'brief'],
]);

export function installStaffAssistant(ui, { staffContext, canSign, review }) {
  const { h, t, btn, opt, field, area, icon } = ui;
  const language = () => t('zh', 'en');
  ui.canAskAboutPatient = (patientId) =>
    agentAvailable() &&
    demoWorkspace &&
    demoNames.has(patientId) &&
    ui.role() === 'staff' &&
    sessionStorage.getItem('care.access.v2') === 'demo-staff' &&
    !!ui.signedInStaff() &&
    !onLeave(state, ui.signedInStaff().ref);
  function actor(patientId, visitId) {
    if (
      !ui.canAskAboutPatient(patientId) ||
      !(
        currentRoute() === 'work-patient' ||
        (currentRoute() === 'work-reports' && currentPanel() === 'ask')
      ) ||
      !ui.staff() ||
      state.staffWorkspace.patientId !== patientId ||
      state.staffWorkspace.visitId !== visitId
    )
      return;
    return ui.signedInStaff().ref;
  }

  ui.staffAssistant = ({ patient, visit }, expanded = false) => {
    if (patient.archivedAt || visit.patientId !== patient.id || !actor(patient.id, visit.id)) return '';
    const options = tasks.map(([id, def]) => opt(id, t(...def.title), 'staff')).join('');
    return `<details id="staff-assistant" class="v-more" ${expanded ? 'open' : ''} data-patient="${h(patient.id)}" data-visit="${h(visit.id)}">
      <summary>${icon('chat')}<span>${t('AI 患者问答与报告草稿', 'Patient Q&A and report drafts')}</span></summary>
      <div class="v-stack">
        <div class="staff-task-line">
          ${field(t('任务', 'Task'), '<select id="staff-task">' + options + '</select>')}
          ${btn('', t('刷新授权', 'Refresh access'), 'id="staff-refresh"', 'plain')}
        </div>
        <p id="staff-ai-status" class="v-muted" role="status"></p>
        <label id="staff-local" class="v-tick" hidden><input type="checkbox" id="staff-include-qc"><span>${t('同时发送本页已核对的虚构计算指标（不含文件）', 'Include synthetic metrics reviewed on this page, without files')}</span></label>
        <details id="staff-evidence" hidden>
          <summary></summary><div></div>
        </details>
        ${field(t('问题或整理重点', 'Question or focus'), area('focus', '', t('例如，最近两次评估有哪些变化？', 'For example, what changed between the last two assessments?'), 'id="staff-question" maxlength="500"'))}
        <div class="v-between">
          <small>${t('仅限虚构资料。每次生成消耗一次授权，供应商可能计费。', 'Fictional data only. Each generation uses one call and may incur charges.')}</small>
          ${btn('chat', t('生成回答', 'Generate answer'), 'id="staff-generate" disabled', 'solid')}
        </div>
        <section id="staff-result" aria-live="polite" hidden></section>
      </div>
    </details>`;
  };

  // Keep generated text in this rendered panel only. No task starts while it is folded.
  const mounted = new WeakSet();
  document.addEventListener(
    'toggle',
    ({ target }) => {
      if (target.id !== 'staff-assistant' || !target.open || mounted.has(target)) return;
      mounted.add(target);
      mount(target);
    },
    true,
  );

  function mount(root) {
    const { patient, visit } = root.dataset;
    const ref = actor(patient, visit);
    if (!ref) return;
    const languageAtOpen = language();
    const active = () =>
      root.isConnected && languageAtOpen === language() && actor(patient, visit) === ref;
    const find = (id) => root.querySelector('#staff-' + id);
    const select = find('task'),
      question = find('question'),
      status = find('ai-status'),
      evidence = find('evidence'),
      generate = find('generate'),
      result = find('result'),
      refresh = find('refresh');
    const drafts = {};
    const stale = () =>
      t(
        '当前资料已更新，请刷新授权并重新核对发送内容。',
        'The source records changed. Refresh access and check the summary again.',
      );
    let serial = 0;
    let snapshot;
    const include = find('include-qc');
    const contextFor = (scopes, withChecked) =>
      patientContext(state, patient, visit, scopes, languageAtOpen, withChecked);
    function matches(item, d) {
      return (
        d &&
        !d.patient.archivedAt &&
        d.token === item.token &&
        JSON.stringify(contextFor(item.access.scopes, item.withChecked)) === JSON.stringify(item.context)
      );
    }

    async function prepare(keepResult = false) {
      const order = ++serial;
      const id = select.value;
      snapshot = undefined;
      find('local').hidden = true;
      generate.disabled = true;
      question.required = id === 'staff';
      question.placeholder =
        id === 'staff'
          ? t(
              '例如，最近两次评估有哪些变化？',
              'For example, what changed between the last two assessments?',
            )
          : t('选填，可说明需要重点整理的内容', 'Optional. Add a focus for the summary.');
      generate.querySelector('span').textContent =
        id === 'staff' ? t('生成回答', 'Generate answer') : t('生成草稿', 'Generate draft');
      evidence.hidden = true;
      if (!keepResult) {
        result.hidden = true;
        result.replaceChildren();
      }
      evidence.querySelector('div').replaceChildren();
      status.textContent = t('正在核对授权…', 'Checking access…');
      try {
        const access = await agentAccess(id);
        if (!active() || order !== serial) return;
        if (!access.ready) {
          status.textContent = t(
            access.issue || '请先在系统设置中生成临时授权。',
            'Ask the administrator to enable this agent and issue a temporary grant in Settings.',
          );
          return;
        }
        const d = staffContext();
        if (!d || d.patient.archivedAt) return;
        const available = checkedForModel(d.patient, d.visit, access.scopes).length > 0;
        find('local').hidden = !available;
        const withChecked = available && include.checked;
        const context = contextFor(access.scopes, withChecked);
        const sources = Object.entries(context);
        if (!sources.length) {
          status.textContent = t(
            '当前访视暂无符合授权范围的资料，未发起调用。',
            'No eligible records for this visit. No request was sent.',
          );
          return;
        }
        snapshot = { id, access, token: d.token, context, withChecked };
        const names = sources.map(([key]) => t(...scopeLabels[key]));
        evidence.querySelector('summary').textContent =
          t('查看将发送的摘要', 'Preview the summary') + ' · ' + names.join(t('、', ', '));
        evidence.querySelector('div').innerHTML = sources
          .map(
            ([, lines], i) =>
              `<strong>${h(names[i])}</strong><ul>${lines.map((line) => '<li>' + h(line) + '</li>').join('')}</ul>`,
          )
          .join('');
        evidence.hidden = false;
        status.textContent = [
          patient,
          d.date,
          access.host,
          access.model,
          t('剩余', 'Remaining') + ' ' + access.remaining,
          t('输出上限', 'Output limit') + ' ' + access.maxTokens + ' tokens',
        ].join(' · ');
        generate.disabled = false;
      } catch (err) {
        if (active() && order === serial)
          status.textContent = t(err.message, 'Unable to read the agent settings. Refresh access.');
      }
    }
    function showOutput(item, response) {
      const { id } = item;
      const fieldName = draftField.get(id);
      const d = staffContext();
      const canReview = !!fieldName && canSign(d);
      if (canReview) drafts[fieldName] = { ...item, text: response.text };
      const hint =
        drafts.professional && drafts.brief
          ? t('审核时将同时带入专业版和家属简报。', 'Both drafts will be included in the review.')
          : t(
              '可切换任务生成另一版，一起带入审核。',
              'You can generate the other draft and review both together.',
            );
      const meta = [
        response.model,
        Number.isFinite(response.elapsed) && (response.elapsed / 1000).toFixed(1) + ' s',
        Number.isFinite(response.tokens) && response.tokens + ' tokens',
      ].filter(Boolean);
      result.innerHTML = `<div class="v-between"><b>${h(t(...agentDefinitions[id].title))} · ${t('待人工核对', 'Review required')}</b>
        <small>${h(meta.join(' · '))}</small></div>
        <div class="assistant-md">${renderMarkdown(response.text)}</div>
        <p class="v-muted">${t('模型仅整理所选文字摘要，未接收原始文件。请核对来源，内容不会自动写入档案或发送给家属。', 'Only text summaries were used. Verify the sources. Nothing is saved or shared automatically.')}</p>
        ${canReview ? `<div class="v-between"><small>${hint}</small>${btn('check', t('带入医生审核', 'Review for release'), 'id="staff-apply"', 'soft')}</div>` : ''}`;
      result.hidden = false;
      if (!canReview) return;
      find('apply').onclick = () => {
        const selected = { ...drafts };
        const valid = () => {
          if (!active()) return false;
          const current = staffContext();
          return (
            !!current &&
            canSign(current) &&
            Object.values(selected).every((entry) => matches(entry, current))
          );
        };
        if (!valid()) {
          status.textContent = stale();
          result.hidden = true;
          return;
        }
        review({ professional: selected.professional?.text, brief: selected.brief?.text, valid });
      };
    }
    include.onchange = () => prepare();
    select.onchange = () => {
      include.checked = false;
      question.value = '';
      prepare();
    };
    refresh.onclick = () => prepare();
    generate.onclick = async () => {
      if (!active() || !snapshot || !root.open || generate.disabled || snapshot.id !== select.value)
        return;
      const item = snapshot;
      const focus = question.value.trim();
      if (
        (item.id === 'staff' && !focus) ||
        focus.length > 500 ||
        containsPrivateData(focus) ||
        [...demoNames.values()].flat().some((name) => focus.toLowerCase().includes(name.toLowerCase()))
      ) {
        status.textContent = t(
          '请填写问题，不要包含姓名、编号或联系方式。',
          'Enter a question without names, IDs or contact details.',
        );
        question.focus();
        return;
      }
      if (!matches(item, staffContext())) {
        status.textContent = stale();
        generate.disabled = true;
        return;
      }
      const order = ++serial;
      generate.disabled =
        refresh.disabled =
        select.disabled =
        question.disabled =
        include.disabled =
          true;
      result.hidden = true;
      status.textContent = t('正在整理本次摘要…', 'Generating from this summary…');
      try {
        const response = await runAgent(item.access, {
          id: item.id,
          language: languageAtOpen,
          question: focus,
          context: item.context,
        });
        if (!active() || order !== serial) return;
        if (!matches(item, staffContext())) {
          status.textContent = stale();
          return;
        }
        showOutput(item, response);
        include.checked = false;
        refresh.disabled = select.disabled = question.disabled = include.disabled = false;
        prepare(true);
      } catch (err) {
        if (active() && order === serial)
          status.textContent = t(
            err.message,
            'Generation failed. Check the allowance before trying again.',
          );
      } finally {
        if (active() && order === serial)
          refresh.disabled = select.disabled = question.disabled = include.disabled = false;
      }
    };
    prepare();
  }
}
