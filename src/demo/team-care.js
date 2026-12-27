import { newCareId } from '../core/records.js';
import { collectionTaskId, getCollection, saveCollection } from '../features/collection/model.js';
import { additionalTasks, resolvedDetail } from '../features/coordination/additional.js';
import { setCareItem } from '../features/family/checklist.js';
import { processBehavior } from '../features/guidance/review.js';
import { noteOnPlan, planVersion, reviewPlan, saveCareDecision } from '../features/staff/care-review.js';
import { assignTask } from '../features/staff/ownership.js';
import { openBandChecks, requestBandCheck, resolveBandCheck } from '../features/wearable/checks.js';
import { minute, stamp } from '../features/wearable/devices.js';
import { signalDay } from '../features/wearable/stream.js';

import { lin, zhou, members, originalPatient } from './team.js';

// Mirror the staff queue's completion rule. A missing task alone is not a completion.
function recordCompletion(data, patient, actor, task, at) {
  if (!task) return;
  const note = resolvedDetail(data, patient, task);
  if (note === undefined || data.handledTasks?.some((r) => r.id === task.id)) return;
  (data.handledTasks ??= []).unshift({
    id: task.id,
    patientId: patient.id,
    category: task.category,
    careKind: task.careKind,
    at,
    actedBy: actor.ref,
    operator: actor.name,
    owner: data.taskAssignments[task.id]?.operator || '',
    note,
  });
}

function seedCare(data, patient, actor, day, complete) {
  const patientId = patient.id;
  const visitId = 'VIS-' + patientId + '-01';
  const date = day(-1);
  const id = newCareId('DAILY', data.dailyCareRecords);
  if (
    patient.careDecisions?.length ||
    data.personalCarePlans.some((r) => r.patientId === patientId) ||
    data.taskAssignments['OBS-family:' + id] ||
    data.dailyCareRecords.some(
      (r) => r.id === id || (r.patientId === patientId && (r.requestReview || r.date === date)),
    ) ||
    !getCollection(data, patientId, visitId)?.rows.some((r) => r.key === 'clinical' && r.sample)
  )
    return;

  const base = { confirmed: true, owner: actor.ref, basis: 'manual' };
  const error = saveCareDecision(
    data,
    patientId,
    actor,
    members,
    {
      ...base,
      count: 0,
      decision: 'adjust',
      nextReview: complete ? date : day(0),
      source: '家属询问如何记录日常反应。',
      note: '增加一次陪伴观察，回看家属记录。',
      title: '记录陪伴时的自然反应',
      time: '09:00',
      date,
      reply: '请记下发生时间和看到的动作，方便之后核对。',
    },
    day(-2) + 'T15:30',
  );
  if (error) return;
  const plan = data.personalCarePlans.at(-1);
  if (complete) setCareItem(data, patient, date, 'plan-' + plan.id, true, date + 'T09:15');
  const text = complete
    ? '已按时间记下了两次睁眼，记录方式可以吗？'
    : '上午没能陪伴，改到下午记录可以吗？';
  noteOnPlan(data, patient, plan.id, planVersion(plan), text, date + 'T09:20');

  const detail = complete ? '上午家人说话时先后睁眼两次。' : '下午家人到访时看到右手手指动了一下。';
  data.dailyCareRecords.push({
    id,
    patientId,
    visitId,
    date,
    time: complete ? '09:10' : '14:00',
    source: '家属日常观察',
    detail,
    observation: detail,
    selections: [],
    temperature: null,
    requestReview: true,
    createdAt: date + 'T14:10',
  });
  data.careEvents.push({
    type: 'record-change',
    patientId,
    event: 'add',
    by: 'family',
    label: 'daily',
    at: date + 'T14:10',
  });
  const request = { patientId, key: 'family:' + id };
  processBehavior(data, actor, members, { ...request, action: 'accept', revision: 0 }, date + 'T14:15');
  const tasks = additionalTasks(data, day(0) + 'T00:00').filter((t) => t.patientId === patientId);
  const feedback = tasks.find((t) => t.careKind === 'feedback' && t.ref === plan.id);
  const decision = patient.careDecisions[0];
  const check = tasks.find((t) => t.careKind === 'care' && t.ref === decision.id);
  if (feedback) assignTask(data, feedback, actor, actor, date + 'T09:30');
  if (check) assignTask(data, check, actor, actor, decision.at);
  if (!complete) return;

  const reviewed = date + 'T14:35';
  if (
    processBehavior(
      data,
      actor,
      members,
      {
        ...request,
        action: 'complete',
        revision: 1,
        decision: 'documented',
        note: '已核对家属观察的时段和动作，留作后续评估参考。',
        reply: '已收到两次睁眼的记录。',
      },
      reviewed,
    )
  ) {
    data.careEvents.push({
      type: 'record-change',
      patientId,
      event: 'update',
      by: actor.name,
      label: 'daily',
      at: reviewed,
    });
    recordCompletion(
      data,
      patient,
      actor,
      tasks.find((t) => t.careKind === 'observation' && t.ref === request.key),
      reviewed,
    );
  }
  if (feedback) {
    reviewPlan(
      data,
      patient,
      actor,
      {
        id: plan.id,
        version: planVersion(plan),
        decision: 'keep',
        basis: 'feedback:' + feedback.feedbackId,
        reply: '可以，继续记下观察时间和具体动作即可。',
      },
      date + 'T14:40',
    );
    recordCompletion(data, patient, actor, feedback, date + 'T14:40');
  }
  saveCareDecision(
    data,
    patientId,
    actor,
    members,
    {
      ...base,
      count: 1,
      decision: 'keep',
      nextReview: day(7),
      previousId: decision.id,
      source: '家属提交的陪伴记录与计划反馈。',
      note: '已复核本次反馈，保留原有观察安排。',
    },
    date + 'T15:00',
  );
  recordCompletion(data, patient, actor, check, date + 'T15:00');
}

function seedBand(data, patient, actor, day, complete) {
  // Reuse an interruption from the original device binding. No signal data is synthesized here.
  if (patient.wearable) return;
  const date = day(-1);
  const asked = date + 'T16:00';
  const gap = signalDay(data, patient, date, asked).events.find(
    (g) => g.sample && g.kind === (complete ? 'optical' : 'missing'),
  );
  if (
    !gap ||
    requestBandCheck(
      data,
      patient.id,
      actor,
      members,
      {
        day: date,
        gapId: gap.id,
        owner: actor.ref,
        due: day(0),
        reason: complete ? '核实午后心率信号中断时是否佩戴。' : '核实凌晨缺测时段的佩戴及设备连接情况。',
      },
      asked,
    )
  )
    return;
  if (!complete) return;
  const row = openBandChecks(data, patient.id)[0];
  const task = additionalTasks(data, asked).find(
    (t) => t.patientId === patient.id && t.careKind === 'band' && t.ref === row.id,
  );
  const at = date + 'T16:30';
  resolveBandCheck(
    data,
    patient.id,
    actor,
    members,
    {
      id: row.id,
      revision: row.revision,
      result: '已核对佩戴记录，心率信号短时中断，随后恢复。',
    },
    at,
  );
  recordCompletion(data, patient, actor, task, at);
}

function seedCollection(data, patient, date) {
  const visitId = 'VIS-' + patient.id + '-01';
  if (patient.collection?.[visitId]?.rows?.eeg) return;
  const row = getCollection(data, patient.id, visitId)?.rows.find((r) => r.key === 'eeg');
  if (!row?.sample || !row.task || row.owner !== zhou.ref || row.raw) return;
  const task = { id: collectionTaskId(visitId, row), patientId: patient.id };
  if (data.taskAssignments[task.id]?.history?.length) return;
  const result = saveCollection(
    data,
    patient.id,
    visitId,
    row.key,
    {
      qc: 'fail',
      reason: '仅有脑电图书面报告，缺少可核对的原始记录。',
      note: '已联系家属补交原始记录。',
    },
    zhou,
    date + 'T10:30',
  );
  if (result.ok && !data.taskAssignments[task.id]) assignTask(data, task, zhou, zhou, date + 'T10:00');
}

export function seedTeamCare(data, now, disabled = new Set()) {
  const start = minute(now);
  if (data.sampleTasksAdded !== true || !Number.isFinite(start)) return;
  const day = (offset) => stamp(start + offset * 1440).slice(0, 10);
  for (const i of [4, 7, 8, 10, 11]) {
    const p = originalPatient(data, 'DOC-' + String(i).padStart(4, '0'), day(-2));
    const actor = i === 7 || i === 10 ? lin : zhou;
    if (!p || disabled.has(actor.ref)) continue;
    if (i === 4) seedCollection(data, p, day(-1));
    if (i === 7 || i === 8) seedCare(data, p, actor, day, i === 7);
    if (i === 10 || i === 11) seedBand(data, p, actor, day, i === 10);
  }
}
