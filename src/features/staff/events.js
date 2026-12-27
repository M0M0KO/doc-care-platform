import { guideFeedback, guideText } from '../volunteer/guide.js';
import { collectionName } from '../collection/labels.js';
import { appendConnections } from './connections.js';
import { phaseTitle } from '../recovery/model.js';
import { planCaption, sourceName } from './care-review.js';
import { surveyText } from '../volunteer/survey.js';
import { eventName, describeChange } from '../coordination/actions.js';
import { assessmentTotal } from '../assessments/scoring.js';
import { assessmentWhen } from '../assessments/visits.js';
import { scheduledTime, timelineStamp } from './schedule.js';

export function isFollowupRecord(record) {
  return Boolean(
    record.type === 'appointment' ||
      record.result ||
      record.volunteerId ||
      /^(暂未联系到|已完成资料核对|已联系，资料待补充)/.test(record.text),
  );
}

// Read each original source once, across all visits of a single patient.
// Report snapshots and the completed-task cache are copies, not additional encounters.
export function patientEvents(data, patientId, ui, { skipRegistration = false } = {}) {
  const p = data.patients.find((row) => row.id === patientId);
  if (!p) return [];
  const { t, label } = ui;
  const rows = [],
    mine = (list) => (list || []).filter((row) => row.patientId === patientId);
  function add(group, stamp, title, parts = [], body = '', link = null) {
    rows.push({
      group,
      stamp: timelineStamp(stamp),
      title,
      meta: parts.filter(Boolean).join(' · '),
      body: body || '',
      link,
      order: rows.length,
    });
  }
  const visits = new Map(mine(data.imaging?.visits).map((v) => [v.id, v]));
  const plans = {
    add: t('安排随访', 'Follow-up scheduled'),
    move: t('调整随访计划', 'Follow-up rescheduled'),
    cancel: t('取消预约', 'Appointment cancelled'),
  };
  const attempts = {
    add: t('安排内部重试', 'Internal retry scheduled'),
    move: t('调整内部重试', 'Internal retry rescheduled'),
    cancel: t('取消内部重试', 'Internal retry cancelled'),
  };
  const results = {
    contacted: t('随访已完成', 'Call completed'),
    incomplete: t('已联系，待补资料', 'Waiting for records'),
    unreachable: t('电话未接通', 'No answer'),
    retry: t('已约回拨', 'Callback agreed'),
  };
  const prior = timelineStamp(p.importedFollowupDate || p.lastFollowup).slice(0, 10);
  if (
    prior &&
    !(p.records || []).some(
      (r) =>
        (r.result === 'contacted' || r.text?.startsWith('已完成资料核对')) &&
        timelineStamp(r.date).startsWith(prior),
    )
  ) {
    add('calls', prior, t('历史随访', 'Previous follow-up'), [
      t('原档案仅记录了日期', 'Only the date was recorded'),
    ]);
  }
  for (const r of p.records || []) {
    for (const x of r.review?.history || [])
      add('team', x.at, eventName(x.status, t), [x.by, r.operator], x.note);
    if (r.type === 'appointment') {
      const before = r.previousAt ? scheduledTime(r.previousAt) + ' → ' : '';
      add(
        'calls',
        r.date,
        (r.kind === 'retry' ? attempts : plans)[r.action] || t('随访计划', 'Follow-up plan'),
        [before + scheduledTime(r.scheduledAt), r.operator],
        r.notes,
      );
    } else if (r.result || r.volunteerId) {
      const title = Object.hasOwn(results, r.result) ? results[r.result] : t('电话随访', 'Follow-up');
      add(
        'calls',
        r.date,
        title,
        [r.volunteerId ? t('志愿者', 'Volunteer') : '', r.operator],
        [r.notes ?? r.text, surveyText(r, t), guideText(r, t), guideFeedback(r, t)]
          .filter(Boolean)
          .join(' · '),
      );
    } else if (isFollowupRecord(r)) {
      add('calls', r.date, t('电话随访', 'Follow-up'), [], r.text);
    } else {
      const enrolled = /^(完成)?演示档案登记/.test(r.text);
      if (skipRegistration && enrolled && !p.notes) continue;
      add(
        'care',
        r.date,
        enrolled ? t('建立档案', 'File opened') : t('档案记录', 'File note'),
        [enrolled && p.source],
        enrolled ? p.notes : r.text,
      );
    }
  }
  for (const r of mine(data.dailyCareRecords)) {
    add(
      'care',
      r.date,
      t('家属日常观察', 'Family observation'),
      [r.temperature != null && r.temperature !== '' ? r.temperature + ' °C' : ''],
      r.observation || r.detail,
    );
  }
  for (const r of mine(data.personalCarePlans)) {
    const planned = r.time ? r.date + 'T' + r.time : r.date;
    add(
      'care',
      planned,
      t('照护计划', 'Care plan'),
      [r.completed ? t('已完成', 'Completed') : t('计划中', 'Planned'), r.operator],
      r.title,
    );
    for (const f of r.feedback || [])
      add(
        'care',
        f.at,
        t('家属反馈照护安排', 'Family feedback on a task'),
        [r.date, f.title || r.title],
        [f.text, guideFeedback(f, t)].filter(Boolean).join(' · '),
      );
    for (const review of r.reviews || [])
      add(
        'care',
        review.at,
        review.decision === 'adjust'
          ? t('调整照护计划', 'Care plan changed')
          : review.decision === 'keep'
            ? t('维持照护计划', 'Care plan retained')
            : t('建立照护计划', 'Care task added'),
        [review.by, sourceName(review.basis, t)],
        [
          (review.decision === 'adjust' ? planCaption(review.before) + ' → ' : '') +
            planCaption(review.after),
          review.reply,
        ]
          .filter(Boolean)
          .join(' · '),
      );
    if (r.completed && r.completedAt)
      add('care', r.completedAt, t('已完成照护', 'Care completed'), [r.completionSource], r.title);
  }
  const journey = data.careJourneys?.[patientId];
  if (journey)
    for (const r of [...(journey.history || []), journey]) {
      if (!r.updatedAt && !r.notes && !r.contact) continue;
      add(
        'care',
        r.updatedAt,
        t('照护交接', 'Handover'),
        [ui.stageTitle(r.stage), r.source, r.contact],
        r.notes,
      );
    }
  for (const row of p.milestones || []) {
    add(
      'care',
      row.date,
      t('阶段随访', 'Follow-up milestone') + ' · ' + phaseTitle(row.phase, t),
      [row.source, row.by],
      row.note,
    );
  }
  for (const r of mine(data.outcomeRecords)) {
    add(
      'care',
      r.date,
      t('结局记录', 'Outcome record'),
      [
        ui.outcomeName(r.vital),
        r.verified ? t('已核实', 'Verified') : t('待核实', 'Unverified'),
        r.operator,
        r.eventDate,
      ],
      r.notes,
    );
  }
  for (const r of mine(data.informationDrafts)) {
    const visit = visits.get(r.visitId);
    for (const k of ['clinical', 'eeg', 'mri', 'pet']) {
      if (!r[k]) continue;
      add('records', visit?.date, ui.nameOf(k), [r.sourcesByKind?.[k] || r.source], r[k]);
    }
  }
  for (const r of mine(data.imaging?.assets)) {
    add('records', r.date, ui.nameOf(r.kind), [r.source, r.level], r.summary || r.reference);
  }
  for (const file of mine(data.fileSubmissions)) {
    add(
      'records',
      file.date || file.registeredAt,
      t('文件登记', 'File registered'),
      [ui.nameOf(file.kind), file.source],
      file.name,
    );
  }
  for (const r of mine(data.informationReports)) {
    add(
      'records',
      r.generatedAt || r.generatedDate,
      t(`综合报告 · 第 ${r.version} 版`, `Report · Version ${r.version}`),
      [r.referenceDate && t('资料日期 ', 'Records dated ') + r.referenceDate],
      r.focus,
      { action: 'old-report', id: r.id },
    );
  }
  for (const r of mine(data.assessments)) {
    const value = assessmentTotal(r);
    const score =
      value === null ? t('分项未齐', 'Incomplete') : value + (r.type === 'SECONDs' ? ' / 8' : ' / 23');
    add(
      'scales',
      assessmentWhen(r),
      r.type + ' · ' + score,
      [
        r.reviewed ? t('已核对', 'Reviewed') : t('待核对', 'Needs review'),
        r.source,
        ui.examinerLabel(r),
      ],
      r.notes,
      { action: 'scale-detail', id: r.id },
    );
    if (r.reviewed && r.reviewDate)
      add('scales', r.reviewDate, t('已核对 ', 'Reviewed ') + r.type, [r.reviewer, assessmentWhen(r)]);
  }
  for (const request of mine(data.serviceRequests)) {
    const question = request.quickTopic ? ui.requestDetails(request) : request.notes;
    add(
      'requests',
      request.createdAt || request.date,
      label(request.quickTopic || request.type),
      [t('家属求助', 'Family request'), label(request.status)],
      question,
      request.status !== '已完成' ? { action: 'service', id: request.id } : null,
    );
    if (request.acceptedAt)
      add('requests', request.acceptedAt, t('接手求助', 'Request accepted'), [request.acceptedBy]);
    for (const entry of request.questions || [])
      add('requests', entry.date, t('家属追问', 'Family follow-up'), [], entry.notes);
    for (const entry of request.history || []) {
      add(
        'requests',
        entry.date,
        t('工作人员回复', 'Staff reply'),
        [label(entry.status), entry.operator],
        [entry.notes, guideFeedback(entry, t)].filter(Boolean).join(' · '),
      );
    }
  }

  appendConnections(p, data, visits, add, t, collectionName);
  const owned = new Set(mine(data.devices).map((d) => d.id));
  const alerts = mine(data.careAlerts);
  const wearableEvents = {
    missing: t('手表无读数', 'Missing readings'),
    removed: t('手表摘下', 'Watch removed'),
    recovered: t('恢复读数', 'Readings restored'),
  };
  const logged = new Set();
  for (const event of data.careEvents || []) {
    if (event.type === 'record-change') continue;
    // Old entries contain only the watch ID. Omit them if ownership is ambiguous.
    if (!event.deviceId) {
      if (event.patientId === patientId)
        add('care', event.date, label(event.type), [event.source], event.notes);
      continue;
    }
    if (
      event.patientId
        ? event.patientId !== patientId
        : !owned.has(event.deviceId) ||
          (data.careAlerts || []).some((a) => a.deviceId === event.deviceId && a.patientId !== patientId)
    )
      continue;
    if (event.episode != null && event.type !== 'recovered')
      logged.add('WEAR-' + event.deviceId + '-' + event.episode);
    add('watch', event.date, wearableEvents[event.type] || t('手表记录', 'Watch record'), [
      event.deviceId,
      event.minutes != null ? event.minutes + t(' 分钟', ' min') : '',
      event.source,
    ]);
  }
  for (const a of alerts) {
    if (!logged.has(a.id))
      add(
        'watch',
        a.created,
        t('手表提醒', 'Watch alert'),
        [a.deviceId, a.elapsed + t(' 分钟', ' min')],
        (a.flags || []).map((flag) => label(flag)).join(' · '),
      );
    const response = a.familyResponse;
    if (response)
      add(
        'watch',
        response.date,
        t('家属反馈', 'Family response'),
        [a.deviceId, label(response.reason)],
        response.notes,
      );
    for (const call of a.contactRecords || []) {
      add(
        'watch',
        call.date,
        t('手表电话核实', 'Watch follow-up'),
        [
          a.deviceId,
          label(call.reason),
          call.operator,
          call.nextContact ? t('下次回拨 ', 'Call back ') + scheduledTime(call.nextContact) : '',
        ],
        call.notes,
      );
    }
  }
  for (const [taskId, assignment] of Object.entries(data.taskAssignments || {})) {
    if (assignment.patientId !== patientId) continue;
    const category = taskId.startsWith('FOLLOW-')
      ? t('电话随访', 'Follow-up')
      : taskId.startsWith('WEAR-')
        ? t('手表核实', 'Watch check')
        : taskId.startsWith('SRV-')
          ? t('家属求助', 'Family request')
          : t('资料核对', 'Record review');
    for (const change of assignment.history || []) {
      add(
        'team',
        change.at,
        eventName(change.event, t),
        [category, change.by],
        describeChange(change, t),
      );
    }
  }
  return rows.sort((a, b) => b.stamp.localeCompare(a.stamp) || b.order - a.order);
}

export function matchingEvents(rows, { group = 'all', query = '', start = '', end = '' }) {
  const keyword = query.trim().toLowerCase();
  return rows.filter((row) => {
    if (group !== 'all' && row.group !== group) return false;
    const day = row.stamp.slice(0, 10);
    if ((start || end) && !day) return false;
    if ((start && day < start) || (end && day > end)) return false;
    return (
      !keyword || [row.title, row.meta, row.body, row.stamp].join(' ').toLowerCase().includes(keyword)
    );
  });
}
