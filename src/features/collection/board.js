import { state, selection } from '../../data/store.js';
import { workTime, scheduledTime } from '../staff/schedule.js';
import { registerCollectionEditor } from './editor.js';
import { getCollection, openCollectionTasks } from './model.js';
import {
  categories,
  collectionName,
  dateGap,
  needsAttention,
  offsetLabel,
  rowStatus,
} from './labels.js';

export function registerCollection(ui) {
  const { t, h, btn, action, tag, icon, handlers, patientOption, staffMembers } = ui;
  let expand = false;
  registerCollectionEditor(ui, () => {
    expand = true;
  });
  const ownerLabel = (ref) => staffMembers().find((m) => m.ref === ref)?.name || t('待改派', 'Reassign');
  const taskDate = (r) => (r.due < workTime().slice(0, 10) ? t('已逾期 ', 'Overdue ') + r.due : r.due);
  function visitLine(c) {
    const ordered = c.visits.slice().sort((a, b) => a.date.localeCompare(b.date));
    const last = ordered[ordered.findIndex((v) => v.id === c.visit.id) - 1];
    const days = last ? dateGap(c.visit.date, last.date) : null;
    if (days == null) return t('首次访视', 'First visit');
    return t(
      `距上次访视 ${last.date} 已过 ${days} 天`,
      `${days} days since the previous visit on ${last.date}`,
    );
  }
  function displayTime(r) {
    if (!r.start)
      return r.date || (r.plannedAt ? t('计划 ', 'Plan ') + scheduledTime(r.plannedAt) : '—');
    return [
      scheduledTime(r.start),
      r.end?.slice(0, 10) === r.start.slice(0, 10) ? r.end.slice(11) : scheduledTime(r.end),
    ]
      .filter(Boolean)
      .join(' – ');
  }
  function rowView(r) {
    const warn = needsAttention(r);
    const names = categories.filter(([k]) => r[k]).map(([, cn, en]) => t(cn, en));
    const count = r.sources.filter((s) => s.level === 'assessment').length;
    if (count) names.push(t(`${count} 份评估`, `${count} assessment(s)`));
    if (!names.length && r.available) names.push(t('文字记录', 'Notes'));
    const att = r.task
      ? `<span class="cc-reason">${h([ownerLabel(r.owner), taskDate(r)].join(' · '))}</span>`
      : '';
    return `<li data-collection-row="${h(r.key)}" class="cc-row" data-attention="${warn}" data-present="${r.available}" data-task="${r.task}">
     <div><strong>${h(collectionName(r.key, t))}</strong>
      <small>${r.plan === 'required' ? t('计划采集', 'Planned') : r.plan === 'optional' ? t('按需采集', 'Optional') : ''}</small></div>
     <div><span>${h(displayTime(r))}</span><small>${h(offsetLabel(r.offsetDays, t))}</small></div>
     <div>${h(names.join(' · ') || '—')}</div>
     <div>${tag(rowStatus(r, t), warn ? 'warm' : r.status === 'ready' ? '' : 'quiet')}${att}</div>
     ${btn('', ui.admin() ? t('查看', 'View') : r.task ? t('跟进', 'Follow up') : t('登记', 'Edit'), action('collection-edit', r.key) + ` aria-label="${h(t('查看或登记', 'View or record') + ' ' + collectionName(r.key, t))}"`, 'soft')}
     ${r.reason && warn ? `<small class="cc-reason">${h(r.reason)}</small>` : ''}
    </li>`;
  }
  ui.collectionBoard = (c, showBoard = false) => {
    const model = getCollection(state, c.patient.id, c.visit.id);
    if (!model) return '';
    const { rows, summary: s } = model;
    const open = expand || showBoard;
    expand = false;
    const types = [
      ['all', t('全部项目', 'All items'), rows.length],
      ['present', t('已有资料', 'Received'), s.available],
      ['attention', t('需跟进', 'To check'), rows.filter(needsAttention).length],
      ['task', t('补采任务', 'Requests'), s.tasks],
    ];
    const expected = rows.filter((r) => r.plan === 'required');
    const ready = expected.filter((r) => r.available).length;
    const progress = expected.length
      ? t(`计划内已收 ${ready}/${expected.length} 项`, `Received ${ready}/${expected.length} planned`)
      : t('尚未指定计划', 'Plan not set');
    const elapsed = dateGap(c.visit.date, model.clinical.onsetDate);
    return `<details id="collection-board" class="v-more" ${open ? 'open' : ''}>
   <summary>${icon('folder')}<span>${t('多模态采集总览', 'Multimodal collection')}</span>
     <span class="cc-summary">${tag(progress)}${s.tasks ? tag(t(`${s.tasks} 项补采`, `${s.tasks} requests`), 'warm') : ''}</span></summary>
   <div class="v-stack cc-panel">
    <div class="cc-visit"><div><b>${h(c.visit.date)} · ${h(visitLine(c))}</b>
    <small>${h([model.clinical.etiology, elapsed != null && elapsed >= 0 ? t(`伤后或发病后 ${elapsed} 天`, `${elapsed} days from onset`) : ''].filter(Boolean).join(' · '))}</small></div>
    <div>${t(`已核对 ${s.ready} 项 · 缺资料 ${s.missing} 项`, `${s.ready} checked · ${s.missing} missing`)}</div></div>
    <div class="v-row" role="group" aria-label="${t('筛选采集项目', 'Filter items')}">${types.map(([key, name, n]) => btn('', `${name} (${n})`, action('collection-filter', key) + ` aria-pressed="${key === 'all'}"`, key === 'all' ? 'solid' : '')).join('')}</div>
    <div class="cc-head" aria-hidden="true"><span>${t('采集项目', 'Item')}</span><span>${t('时间与间隔', 'Date and interval')}</span><span>${t('已登记资料', 'Materials')}</span><span>${t('核对进度', 'Review')}</span></div>
    <ul class="cc-list">${rows.map(rowView).join('')}</ul>
    <p hidden data-cc-empty role="status">${t('此筛选下没有项目。', 'No matching items.')}</p>
    <small>${t('按采集项目计数。已收表示有登记，原件、书面报告和分析结果分别记录。示例仅用于演示。', 'Counts refer to items with records. Raw data, reports and results are tracked separately. Examples are fictional.')}</small>
   </div></details>`;
  };
  handlers['collection-filter'] = (key, b) => {
    const root = b.closest('#collection-board');
    if (!root || !['all', 'present', 'attention', 'task'].includes(key)) return;
    root.querySelectorAll('[data-ui="collection-filter"]').forEach((el) => {
      el.classList.toggle('solid', el === b);
      el.setAttribute('aria-pressed', String(el === b));
    });
    let count = 0;
    for (const row of root.querySelectorAll('[data-collection-row]')) {
      row.hidden = key !== 'all' && row.dataset[key] !== 'true';
      if (!row.hidden) count++;
    }
    root.querySelector('[data-cc-empty]').hidden = count > 0;
  };
  ui.collectionRequests = (scope) => {
    const member = ui.signedInStaff();
    if (!member) return '';
    const rows = openCollectionTasks(state).filter((r) =>
      scope === 'mine'
        ? r.owner === member.ref
        : scope === 'unassigned'
          ? !staffMembers().some((m) => m.ref === r.owner)
          : true,
    );
    if (!rows.length) return '';
    return `<details class="v-more" id="collection-requests"><summary>${icon('folder')}<span>${t(`资料补采（${rows.length}）`, `Collection requests (${rows.length})`)}</span></summary>
     <div class="v-stack">${rows
       .sort((a, b) => a.due.localeCompare(b.due))
       .map(
         (r) =>
           `<article class="v-between v-line"><div><b>${h(patientOption(r.patientId))} · ${h(collectionName(r.key, t))}</b>
       <p>${h(r.reason)}</p><small>${h(ownerLabel(r.owner))} · ${h(taskDate(r))} · ${t('访视', 'Visit')} ${h(r.visitDate)}</small></div>
       ${btn('folder', t('去跟进', 'Follow up'), action('collection-open', r.key) + ` data-patient="${h(r.patientId)}" data-visit="${h(r.visitId)}"`, 'soft')}</article>`,
       )
       .join('')}</div></details>`;
  };
  handlers['collection-open'] = (key, b) => {
    if (!ui.signedInStaff()) return;
    const { patient, visit } = b.dataset;
    if (
      !openCollectionTasks(state).some(
        (r) => r.patientId === patient && r.visitId === visit && r.key === key,
      )
    )
      return;
    Object.assign(state.staffWorkspace, { patientId: patient, visitId: visit, tab: 'data' });
    selection.imagingPatientId = patient;
    selection.imagingVisitId = visit;
    expand = true;
    ui.show('work-records/collection');
  };
}
