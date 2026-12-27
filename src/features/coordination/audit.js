import { state } from '../../data/store.js';
import { workTime, timelineStamp, scheduledTime } from '../staff/schedule.js';
import { eventName, describeChange } from './actions.js';
import { extraTitle } from './additional.js';
import { collectionName } from '../collection/labels.js';

// Keep historical assignments readable even after the task leaves the queue.
function assignmentSubject(id, t) {
  const prefix = id.split('-', 1)[0];
  const care = {
    BAND: 'band',
    COL: 'collection',
    FEED: 'feedback',
    OBS: 'observation',
    PLAN: 'care',
    PHASE: 'phase',
    CHANGES: 'synthesis',
  };
  if (Object.hasOwn(care, prefix)) return extraTitle(care[prefix], t);
  if (prefix === 'FOLLOW') return t('电话随访', 'Follow-up call');
  if (prefix === 'CHECK') return t('志愿者随访审核', 'Volunteer call review');
  if (prefix === 'SRV') return t('家属求助', 'Family request');
  if (prefix === 'ASSESS') return t('量表核对', 'Assessment review');
  return id;
}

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
    ['calls', '电话随访', 'Follow-up calls'],
    ['requests', '家属求助', 'Family requests'],
    ['care', '照护与核实', 'Care and checks'],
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
        also: row.also,
        id,
        at: timelineStamp(row.at),
        who: row.by === 'family' ? t('患者与家属', 'Family') : row.by,
        title: title || eventName(row.event, t),
        detail,
      });
    for (const e of ui.accountHistory()) {
      const event = e.event === 'disable' || e.on === false ? 'accountOff' : e.event || 'enable';
      add(
        event === 'duties' ? 'team' : 'access',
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
    const members = new Map([...ui.staffMembers(), ...ui.volunteers()].map((m) => [m.ref, m.name]));
    // Calls, request replies and collection changes have their own source histories.
    const observations = new Map();
    for (const task of state.handledTasks || []) {
      if (!['feedback', 'care', 'observation', 'band', 'phase', 'synthesis'].includes(task.careKind))
        continue;
      const by = task.operator || members.get(task.actedBy);
      const at = timelineStamp(task.at);
      if (!task.patientId || !by || !at) continue;
      const dailyReview = task.careKind === 'observation' && task.id?.startsWith('OBS-family:');
      if (dailyReview) {
        const key = [task.patientId, at, by].join('|');
        observations.set(key, (observations.get(key) || 0) + 1);
      }
      add(
        'care',
        task.patientId,
        { at, by, also: dailyReview && 'records' },
        extraTitle(task.careKind, t),
        t('已办结', 'Closed'),
      );
    }
    for (const row of state.careEvents) {
      if (row.type !== 'record-change') continue;
      // A completed family observation also produces a daily record update.
      if (row.label === 'daily' && row.event === 'update') {
        const key = [row.patientId, timelineStamp(row.at), row.by].join('|');
        const remaining = observations.get(key);
        if (remaining) {
          observations.set(key, remaining - 1);
          continue;
        }
      }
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
    const callResults = {
      contacted: t('电话已接通', 'Call answered'),
      unreachable: t('电话未接通', 'No answer'),
      retry: t('已约回拨', 'Callback agreed'),
      incomplete: t('已联系，待补资料', 'Reached, awaiting records'),
    };
    const collections = {
      opened: t('发起资料补采', 'Collection requested'),
      updated: t('更新资料补采', 'Collection updated'),
      closed: t('完成资料补采', 'Collection closed'),
    };
    for (const p of state.patients) {
      for (const row of p.adminLog || []) {
        const kind = ['archive', 'restore'].includes(row.event)
          ? 'archive'
          : ['grant', 'revoke'].includes(row.event)
            ? 'access'
            : 'team';
        add(kind, p.id, row, '', describeChange(row, t));
      }
      for (const visit of Object.values(p.collection || {})) {
        for (const [key, row] of Object.entries(visit.rows || {})) {
          for (const change of row.history || []) {
            if (!Object.hasOwn(collections, change.event) || !change.actor || !timelineStamp(change.at))
              continue;
            add(
              'care',
              p.id,
              { at: change.at, by: change.actor },
              collections[change.event],
              collectionName(key, t),
            );
          }
        }
      }
      // Read the original call once. Follow-up slots and task closures are not extra attempts.
      for (const r of p.records || []) {
        if (r.patientId && r.patientId !== p.id) continue;
        const caller = r.operator || members.get(r.volunteerRef || r.staffRef);
        if (
          r.type !== 'appointment' &&
          Object.hasOwn(callResults, r.result) &&
          caller &&
          timelineStamp(r.date)
        ) {
          const role =
            r.volunteerRef || r.volunteerId ? t('志愿者', 'Volunteer') : t('工作人员', 'Staff');
          add('calls', p.id, { at: r.date, by: caller }, callResults[r.result], role);
        }
        for (const change of r.review?.history || []) {
          const time = scheduledTime(r.date);
          const source = [caller !== change.by && caller, time && t('通话 ', 'Call ') + time]
            .filter(Boolean)
            .join(' · ');
          add('checks', p.id, { ...change, event: change.status }, '', source);
        }
      }
    }
    for (const [key, a] of Object.entries(state.taskAssignments || {})) {
      for (const change of a.history || [])
        add(
          'team',
          a.patientId,
          change,
          '',
          [assignmentSubject(key, t), describeChange(change, t)].filter(Boolean).join(' · '),
        );
    }
    for (const r of state.serviceRequests) {
      if (r.acceptedAt)
        add('checks', r.patientId, {
          at: r.acceptedAt,
          by: r.acceptedBy,
          event: 'claim',
          also: 'requests',
        });
      for (const reply of r.history || []) {
        const by = members.get(reply.staffRef) || reply.operator;
        if (!by || !timelineStamp(reply.date)) continue;
        add(
          'requests',
          r.patientId,
          { at: reply.date, by },
          t('回复家属求助', 'Replied to family request'),
          reply.status === '已完成' ? t('已办结', 'Closed') : '',
        );
      }
    }
    for (const r of ui.researchActivity?.() || []) add('records', '', r, r.title, r.detail);
    return entries
      .reverse()
      .filter((x) => scope === 'all' || scope === x.category || scope === x.also)
      .sort((a, b) => b.at.localeCompare(a.at));
  }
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
           `<article class="v-between v-line" data-audit-category="${r.category}"><div><strong>${h(r.title)} · ${h(r.who)}</strong><p>${h([r.id, r.detail].filter(Boolean).join(' · '))}</p></div><small>${h(scheduledTime(r.at))}</small></article>`,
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
