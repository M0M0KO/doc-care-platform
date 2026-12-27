import { seedTeamCalls } from './team-calls.js';
import { seedTeamCare } from './team-care.js';
import { openQuestion } from '../features/coordination/requests.js';
import { offer } from '../features/coordination/work.js';
import { callKey, phaseRows, savePhasePlan } from '../features/recovery/phases.js';
import { saveMilestone } from '../features/recovery/model.js';
import { assignTask } from '../features/staff/ownership.js';
import { timelineStamp, workTime } from '../features/staff/schedule.js';

import { lin, zhou, members, originalPatient } from './team.js';

function familyReplies(data, at, available, disabled) {
  for (const [patientId, actor, hoursAgo, delay, quickTopic, details, notes] of [
    [
      'DOC-0003',
      lin,
      3,
      1,
      '请帮我看报告',
      '之前的评估记录从哪里看？',
      '已和家属一起找到报告中的评估记录。',
    ],
    [
      'DOC-0005',
      zhou,
      50,
      26,
      '希望工作人员联系我',
      '如何补充上次就诊的资料？',
      '已说明如何按就诊日期补充资料。',
    ],
  ]) {
    if (
      disabled.has(actor.ref) ||
      !available(patientId) ||
      data.serviceRequests.some((r) => r.patientId === patientId)
    )
      continue;
    const createdAt = at(hoursAgo),
      date = at(hoursAgo - delay);
    const status = '已完成',
      operator = actor.name;
    const reply = { date, operator, staffRef: actor.ref, seq: 1, status, notes };
    const request = openQuestion(
      data,
      patientId,
      '照护助手转人工',
      quickTopic + ' · ' + details,
      {
        createdAt,
        date: createdAt,
        quickTopic,
        details,
        localCallback: true,
        needsReply: false,
        status,
        history: [reply],
      },
      actor,
    );
    data.handledTasks.push({
      id: request.id,
      patientId,
      category: 'service',
      at: date,
      actedBy: actor.ref,
      operator,
      owner: operator,
      topic: quickTopic,
      question: details,
      replies: [{ date, status, notes }],
      note: notes,
    });
  }
}
function handovers(data, at, available) {
  for (const [patientId, from, to, hours] of [
    ['DOC-0005', lin, zhou, 3],
    ['DOC-0007', zhou, lin, 1],
  ]) {
    if (!available(patientId)) continue;
    const task = data.assessments.find((r) => r.patientId === patientId && r.sampleCheck && !r.reviewed);
    if (!task || data.taskAssignments[task.id]) continue;
    if (assignTask(data, task, from, from, at(hours + 1)))
      offer(data, task, to, from, '请接手核对这次评估记录。', at(hours));
  }
}
function followUpPlans(data, now, at, available, disabled) {
  for (const [patientId, phase, days, actor, confirm] of [
    ['DOC-0013', 'month1', 31, lin, true],
    ['DOC-0014', 'month6', 196, zhou, true],
    ['DOC-0015', 'annual', 744, lin, false],
    ['DOC-0016', 'month3', 92, zhou, false],
    ['DOC-0017', 'month12', 375, lin, false],
    ['DOC-0018', 'month1', 40, zhou, false],
  ]) {
    const p = available(patientId);
    if (
      !p ||
      disabled.has(actor.ref) ||
      p.phasePlan ||
      p.milestones?.length ||
      p.records.some((r) => r.result && r.callId !== 'CALL-' + p.id + '-staff')
    )
      continue;
    const base = at(days * 24).slice(0, 10);
    if (
      savePhasePlan(
        data,
        p.id,
        actor,
        { anchor: 'custom', base, periods: [phase], owner: actor.ref, window: 3, revision: 0 },
        members,
        at(16 * 24),
      ) ||
      !confirm
    )
      continue;
    const row = phaseRows(data, now, p.id).find((r) => r.open);
    if (!row?.call || row.call.staffRef !== actor.ref) continue;
    const callId = callKey(row.call),
      date = timelineStamp(row.call.date).slice(0, 10);
    const note = '已与家属核对本阶段随访信息。',
      checked = date + 'T11:00';
    const saved = saveMilestone(
      data,
      p.id,
      actor,
      {
        stageId: row.id,
        phase,
        owner: row.owner,
        revision: row.revision,
        expectedCall: callId,
        callId,
        date,
        source: '电话随访',
        note,
        confirmed: true,
        assistance: 'unknown',
        count: 0,
      },
      checked,
    );
    if (!saved)
      data.handledTasks.push({
        id: 'PHASE-CHECK-' + row.id,
        patientId: p.id,
        category: 'review',
        careKind: 'phase',
        at: checked,
        actedBy: actor.ref,
        operator: actor.name,
        owner: actor.name,
        note,
      });
  }
}

// Extend an existing demo session once. Subsequent role switches must preserve edits and deadlines.
export function seedTeamActivity(data, now = workTime(), disabled = new Set()) {
  if (
    !data.sampleTasksAdded ||
    data.sampleTeamActivityAdded ||
    timelineStamp(now) !== now ||
    now.length !== 16
  )
    return;
  const start = Date.parse(now + '+08:00');
  const at = (hours) => workTime(start - hours * 3600000);
  const available = (id) => originalPatient(data, id, at(50));
  data.handledTasks ??= [];
  seedTeamCalls(data, now, disabled);
  seedTeamCare(data, now, disabled);
  familyReplies(data, at, available, disabled);
  if (members.every((m) => !disabled.has(m.ref))) handovers(data, at, available);
  followUpPlans(data, now, at, available, disabled);
  data.handledTasks.sort((a, b) => timelineStamp(b.at).localeCompare(timelineStamp(a.at)));
  data.sampleTeamActivityAdded = true;
}
