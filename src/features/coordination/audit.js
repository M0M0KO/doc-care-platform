import { state } from '../../data/store.js';
import { workTime, timelineStamp, scheduledTime } from '../staff/schedule.js';
import { eventName, describeChange } from './actions.js';

function signatures() {
  const rows = new Map();
  for (const [key, label] of [
    ['informationDrafts', 'draft'],
    ['informationReports', 'report'],
    ['assessments', 'scale'],
    ['fileSubmissions', 'file'],
    ['dailyCareRecords', 'daily'],
    ['assets', 'asset'],
  ]) {
    for (const item of (key === 'assets' ? state.imaging?.assets : state[key]) || []) {
      if (!item.patientId) continue;
      const id = [key, item.patientId, item.id || item.visitId || item.date || ''].join('|');
      rows.set(id, {
        patientId: item.patientId,
        label: label === 'scale' ? item.type : label,
        value: JSON.stringify(item),
      });
    }
  }
  return rows;
}
export function registerAudit(ui) {
  const { h, t, register, tag, intro, action, btn, handlers, adminActor } = ui;
  let previous;
  // Keep the comparison in memory. The log records who changed which kind of item, never its content.
  ui.resetAudit = () => {
    previous = signatures();
  };
  ui.auditSave = () => {
    const actor = ui.signedInStaff(),
      family = ui.role() === 'family';
    if (!previous || (!actor && !family)) return;
    const now = signatures();
    for (const key of new Set([...previous.keys(), ...now.keys()])) {
      const old = previous.get(key),
        current = now.get(key);
      if (old?.value === current?.value) continue;
      const info = current || old;
      const p = state.patients.find((p) => p.id === info.patientId);
      if (!p || (family && p.id !== ui.familyId())) continue;
      state.careEvents.push({
        type: 'record-change',
        patientId: p.id,
        event: !old ? 'add' : !current ? 'remove' : 'update',
        by: actor?.name || 'family',
        label: info.label,
        at: workTime(),
      });
    }
    previous = now;
  };
  const filters = [
    ['all', '全部', 'All'],
    ['access', '权限变更', 'Access'],
    ['records', '资料变更', 'Records'],
    ['team', '交接与分工', 'Assignments'],
    ['checks', '审核与接手', 'Reviews'],
    ['archive', '归档与恢复', 'Archives'],
  ];
  let scope = 'all',
    limit = 20;
  function activity() {
    const entries = [];
    const add = (category, id, row, title = '', detail = '') =>
      entries.push({
        category,
        id,
        at: timelineStamp(row.at),
        who: row.by === 'family' ? t('患者与家属', 'Family') : row.by,
        title: title || eventName(row.event, t),
        detail,
      });
    for (const e of ui.accountHistory()) {
      const event = e.event === 'disable' || e.on === false ? 'accountOff' : e.event || 'enable';
      add(
        'access',
        '',
        { at: workTime(e.at), event, by: ui.accountName('admin') },
        '',
        e.issued ? [e.roleLabel, e.issued].filter(Boolean).join(' · ') : ui.accountName(e.id),
      );
    }
    const labels = {
      draft: ['资料摘要', 'Record summary'],
      report: ['报告', 'Report'],
      file: ['上传文件', 'File'],
      daily: ['日常记录', 'Daily log'],
      asset: ['检查资料', 'Examination'],
    };
    for (const row of state.careEvents) {
      if (row.type === 'record-change')
        add(
          'records',
          row.patientId,
          row,
          '',
          Object.hasOwn(labels, row.label) ? t(...labels[row.label]) : row.label,
        );
    }
    for (const r of state.staffLeaves || []) {
      const span = scheduledTime(r.start) + ' – ' + scheduledTime(r.end);
      add('team', '', { ...r, event: 'leave' }, '', describeChange(r, t) + ' · ' + span);
      if (r.endedAt)
        add(
          'team',
          '',
          { event: 'stopLeave', at: r.endedAt, by: r.endedBy },
          '',
          describeChange({ from: r.from, to: r.to, reason: r.endReason }, t) + ' · ' + span,
        );
    }
    for (const p of state.patients) {
      for (const row of p.adminLog || []) {
        const kind = ['archive', 'restore'].includes(row.event)
          ? 'archive'
          : ['grant', 'revoke'].includes(row.event)
            ? 'access'
            : 'team';
        add(kind, p.id, row, '', describeChange(row, t));
      }
      for (const r of p.records || [])
        for (const change of r.review?.history || [])
          add('checks', p.id, { ...change, event: change.status }, '', r.operator);
    }
    for (const [key, a] of Object.entries(state.taskAssignments || {})) {
      for (const change of a.history || [])
        add(
          'team',
          a.patientId,
          change,
          '',
          [key, describeChange(change, t)].filter(Boolean).join(' · '),
        );
    }
    for (const r of state.serviceRequests)
      if (r.acceptedAt)
        add('checks', r.patientId, { at: r.acceptedAt, by: r.acceptedBy, event: 'claim' });
    for (const r of ui.researchActivity?.() || []) add('records', '', r, r.title, r.detail);
    return entries
      .reverse()
      .filter((x) => scope === 'all' || scope === x.category)
      .sort((a, b) => b.at.localeCompare(a.at));
  }
  handlers['account-history'] = () => {
    if (!adminActor()) return;
    scope = 'access';
    limit = 20;
    ui.show('admin-log');
  };
  handlers['audit-scope'] = (k) => {
    if (adminActor() && filters.some((x) => x[0] === k)) {
      scope = k;
      limit = 20;
      refresh();
    }
  };
  handlers['audit-more'] = () => {
    if (adminActor()) {
      limit += 20;
      refresh();
    }
  };
  const refresh = () => {
    const box = document.getElementById('coord-log');
    if (box && adminActor()) box.innerHTML = content();
  };
  function content() {
    const items = activity();
    return `<div class="v-row">${filters.map(([k, cn, en]) => btn('', t(cn, en), action('audit-scope', k) + ` aria-pressed="${k === scope}"`, k === scope ? 'solid' : '')).join('')}${tag(String(items.length))}</div>
   ${
     items
       .slice(0, limit)
       .map(
         (r) =>
           `<article class="v-between v-line"><div><strong>${h(r.title)} · ${h(r.who)}</strong><p>${h([r.id, r.detail].filter(Boolean).join(' · '))}</p></div><small>${h(scheduledTime(r.at))}</small></article>`,
       )
       .join('') || `<p>${t('还没有这类记录。', 'No activity here yet.')}</p>`
   }
   ${items.length > limit ? btn('', t('查看更多', 'Show more'), action('audit-more')) : ''}`;
  }
  register('admin-log', () =>
    adminActor()
      ? intro('admin-log', 'notes') +
        `<p class="v-muted">${t('包含本地账号变更及当前工作区的任务、审核与资料修改。此前未记录的操作不补记。', 'Shows local account changes and activity recorded in this workspace. Earlier events are not inferred.')}</p><section class="v-box v-stack" id="coord-log">${content()}</section>`
      : '',
  );
}
