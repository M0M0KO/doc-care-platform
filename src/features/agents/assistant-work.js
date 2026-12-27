import { currentPanel, currentRoute } from '../../core/navigation.js';
import { agentConsole } from './console.js';
import { demoPatients } from './demo-context.js';
import { state } from '../../data/store.js';
import { categories } from '../collection/labels.js';
import { getCollection } from '../collection/model.js';
import { scheduledTime } from '../staff/schedule.js';
import { compose, synthesis } from './releases.js';

function checkRecords(ui, patient, visit, draft) {
  const { h, t, tag, icon } = ui;
  const register = getCollection(state, patient.id, visit.id);
  const entries = new Map(register?.rows.map((row) => [row.key, row]));
  const { rows, ready } = draft;
  // Optional or inapplicable modalities are not missing requirements.
  const gaps = rows.filter((r) => {
    const entry = entries.get(r.key);
    return (
      r.status === 'pending' ||
      r.status === 'failed' ||
      entry?.task ||
      (r.status === 'missing' && (entry?.plan === 'required' || entry?.plannedAt))
    );
  });
  const check = (r) => {
    const entry = entries.get(r.key);
    if (r.status === 'failed') return t('质控未通过', 'QC failed');
    if (entry?.task) return t('待补采', 'Recollection due');
    if (r.status === 'pending') return t('待核对', 'Needs review');
    if (entry?.plannedAt) return t('已预约', 'Scheduled');
    return t('待补资料', 'Missing');
  };
  const staff = ui.staffMembers();
  const gapRows = gaps.map((r) => {
    const entry = entries.get(r.key);
    const when =
      entry?.task && entry.due
        ? t('截止 ', 'Due ') + entry.due
        : scheduledTime(entry?.plannedAt || entry?.date);
    const owner = entry?.task && staff.find((m) => m.ref === entry.owner);
    const materials = categories.filter(([key]) => entry?.[key]).map(([, cn, en]) => t(cn, en));
    const detail = [
      owner && t('负责人 ', 'Owner ') + owner.name,
      materials.length && r.status === 'pending'
        ? t('已登记 ', 'Registered ') + materials.join(t('、', ', '))
        : r.summary,
    ]
      .filter(Boolean)
      .join(' · ');
    return `<div class="v-line" data-assistant-gap="${h(r.key)}">
      <div class="v-row">${tag(check(r), 'warm')}<strong>${h(r.title)}</strong>${when ? `<small>${h(when)}</small>` : ''}</div>
      <p class="v-muted">${h(detail)}</p></div>`;
  });
  const lines = (values, cls = '') =>
    values.map((value) => `<p class="${cls}">${h(value)}</p>`).join('');
  const sources = ready.map((r) => {
    const mode =
      r.mode === 'sample'
        ? t('演示样例', 'Demo')
        : r.mode === 'computed'
          ? t('已核对计算', 'Reviewed calculation')
          : t('资料整理', 'Record summary');
    return `<details class="v-more" data-assistant-source="${h(r.key)}">
      <summary><strong>${h(r.title)}</strong>${tag(mode, 'quiet')}</summary>
      <div class="v-stack">${lines([r.summary, ...r.findings])}${lines(r.limits, 'v-muted')}
      ${r.sources.length ? `<b>${t('资料来源', 'Sources')}</b>${lines(r.sources, 'v-muted')}` : ''}</div></details>`;
  });
  const count = (n) => tag(t(`${n} 项`, `${n}`));
  return `<div class="assistant-checks">
    <section><h3>${icon('check', 18)}${t('可汇总资料', 'Ready to summarise')}${count(ready.length)}</h3>
    ${sources.join('') || `<p class="v-muted">${t('本次暂无可汇总的资料。', 'No checked records for this visit.')}</p>`}</section>
    <section><h3>${icon('notes', 18)}${t('需跟进', 'Follow-up needed')}${count(gaps.length)}</h3>
    ${gapRows.join('') || `<p class="v-muted">${t('暂无待核对或补采项目。', 'No items pending review or collection.')}</p>`}</section>
  </div>`;
}

function savedReport(ui, editions, editionId) {
  const { t, h, tag, field, opt, more } = ui;
  const title = t('初步综合报告', 'Preliminary summary');
  const selected = editions.find((r) => r.id === editionId) || editions.at(-1);
  if (!selected)
    return `<section class="v-box v-stack" data-assistant-report><h2>${title}</h2>
    <p class="v-muted">${t('本次访视暂无已保存的综合报告。', 'No saved summary for this visit.')}</p></section>`;
  const versions =
    editions.length > 1
      ? field(
          t('报告版本', 'Report version'),
          `<select id="assistant-edition">${editions
            .slice()
            .reverse()
            .map((r) => opt(r.id, ui.version(r), selected.id))
            .join('')}</select>`,
        )
      : '';
  const sections = selected.sections || [];
  const text = (section) => (section?.paragraphs || []).map((p) => `<p>${h(p.text)}</p>`).join('');
  const body = sections
    .slice(1)
    .map((section) => `<section class="v-line"><h3>${h(section.title)}</h3>${text(section)}</section>`)
    .join('');
  return `<section class="v-box v-stack" data-assistant-report="${h(selected.id)}">
    <div class="v-between"><h2>${title}</h2>${versions}${selected !== editions.at(-1) ? tag(t('历史版本', 'Earlier version'), 'warm') : ''}</div>
    <div class="patient-summary">${ui.patientReportSummary([selected])}</div>
    ${text(sections[0])}
    ${body ? more(t('查看报告正文', 'Read saved report'), body, false, 'file') : ''}
    </section>`;
}

const selections = new WeakMap();
export function assistantWork(ui) {
  const { t, h, field, opt, tag } = ui;
  const patients = demoPatients(state);
  if (!patients.length) return ui.empty('folder', t('暂无可试用的演示患者', 'No active demo patients'));
  const role = currentPanel();
  const reportsByPatient = ui.patientReportEditions();
  function visitsOf(patientId) {
    return state.imaging.visits
      .filter((v) => v.patientId === patientId)
      .reverse()
      .sort((a, b) => b.date.localeCompare(a.date));
  }
  const selection = selections.get(state) || {};
  function choose(patientId, visitId) {
    const patient = patients.find((p) => p.id === patientId) || patients[0];
    const visits = visitsOf(patient.id);
    selection.patientId = patient.id;
    selection.visitId = (visits.find((v) => v.id === visitId) || visits[0])?.id;
    selections.set(state, selection);
  }
  choose(selection.patientId, selection.visitId);
  function fields() {
    const { patientId, visitId } = selection;
    const saved = new Set((reportsByPatient.get(patientId) || []).map((r) => r.visitId));
    const visits = visitsOf(patientId);
    return (
      field(
        t('演示患者', 'Demo patient'),
        `<select id="assistant-patient">${patients.map((p) => opt(p.id, ui.patientOption(p.id), patientId)).join('')}</select>`,
      ) +
      field(
        t('资料日期', 'Visit date'),
        `<select id="assistant-visit">${visits.length ? visits.map((v) => opt(v.id, [v.date, ui.label(v.label), role === 'staff' && saved.has(v.id) && t('有报告', 'Report available')].filter(Boolean).join(' · '), visitId)).join('') : opt('', t('暂无访视', 'No visit'))}</select>`,
      )
    );
  }
  function content(patientId, visitId, editionId) {
    if (role !== 'staff') return '';
    const patient = patients.find((p) => p.id === patientId);
    const visit = visitsOf(patientId).find((v) => v.id === visitId);
    const reports = reportsByPatient.get(patientId) || [];
    const language = t('zh', 'en');
    const draft = visit && compose(state, patient.id, visit.id, language);
    const title = `<div class="v-between"><h2>${t('本次资料核对', 'Visit record checks')}</h2>${tag(t('本地整理 · 只读', 'Local summary · Read only'), 'quiet')}</div>`;
    if (!draft)
      return `<section class="v-box v-stack">${title}<p>${t('暂无访视资料。', 'No visit records.')}</p></section>`;
    const last = draft.latest;
    const summary = draft.ready.length
      ? synthesis(draft.rows, language)
          .slice(1)
          .map((line) => `<p>${h(line)}</p>`)
          .join('')
      : '';
    const release = last
      ? `<section class="v-box v-stack">
      <div class="v-between"><h2>${t('已签发简报', 'Released brief')}</h2>${tag(ui.version(last))}${!draft.current ? tag(t('签发后资料有更新', 'Records changed since release'), 'warm') : ''}</div>
      <p>${h(last.brief)}</p><small class="v-muted">${h(last.physician)} · ${h(scheduledTime(last.at))}</small>
      </section>`
      : '';
    return `<section class="v-box v-stack">${title}
      ${summary ? `<div class="assistant-summary">${summary}</div>` : ''}
      ${checkRecords(ui, patient, visit, draft)}
      </section>
      ${release}${savedReport(
        ui,
        reports.filter((r) => r.visitId === visit.id),
        editionId,
      )}`;
  }
  // Keep this view local. Reviewing a visit must not select a file or create a new version.
  queueMicrotask(() => {
    const root = document.getElementById('assistant-work');
    root?.addEventListener('change', ({ target }) => {
      if (
        !root.isConnected ||
        !ui.adminActor() ||
        currentRoute() !== 'admin-assistants' ||
        currentPanel() !== role
      )
        return;
      const id = target.id;
      if (!['assistant-patient', 'assistant-visit', 'assistant-edition'].includes(id)) return;
      if (id !== 'assistant-edition') {
        choose(
          root.querySelector('#assistant-patient').value,
          id === 'assistant-patient' ? target.dataset.visit : target.value,
        );
        root.querySelector('.assistant-selectors').innerHTML = fields();
        root.querySelector('#agent-console').dispatchEvent(new Event('casechange'));
      }
      root.querySelector('#assistant-records').innerHTML = content(
        selection.patientId,
        selection.visitId,
        id === 'assistant-edition' ? target.value : '',
      );
      root.querySelector('#' + id)?.focus({ preventScroll: true });
    });
  });
  const selectors = `<div class="assistant-selectors">${fields()}</div>`;
  return `<div id="assistant-work" class="v-stack">${agentConsole(ui, selectors, patients, visitsOf)}<div id="assistant-records" class="v-stack">${content(selection.patientId, selection.visitId)}</div></div>`;
}
