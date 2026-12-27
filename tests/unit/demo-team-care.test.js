import test from 'node:test';
import assert from 'node:assert/strict';
import { initialState } from '../../src/data/defaults.js';
import { familySamples } from '../../src/demo/family-records.js';
import { seedTeamCare } from '../../src/demo/team-care.js';
import { saveCollection } from '../../src/features/collection/model.js';
import { additionalTasks } from '../../src/features/coordination/additional.js';
import { adminQuality } from '../../src/features/coordination/quality67.js';
import { processBehavior } from '../../src/features/guidance/review.js';
import { planVersion, reviewPlan, saveCareDecision } from '../../src/features/staff/care-review.js';
import { openBandChecks, resolveBandCheck } from '../../src/features/wearable/checks.js';

const now = '2026-12-27T00:01';
function fixture() {
  const data = initialState();
  data.sampleTasksAdded = true;
  for (const { patientId, id: visitId, date } of data.imaging.visits.slice(0, 9)) {
    const row = { patientId, visitId, date };
    data.dailyCareRecords.push({
      ...row,
      id: 'DAILY-' + patientId.slice(-4),
      source: '家属日常观察',
      detail: familySamples.observation[0],
    });
    if (patientId !== 'DOC-0009')
      data.informationDrafts.push({
        ...row,
        clinical: familySamples.clinical[0],
        eeg: patientId === 'DOC-0004' ? familySamples.eeg[0] : '',
      });
  }
  return data;
}

test('原有患者的照护和手环任务与操作人和质量统计对应，重复载入保留原记录', () => {
  const data = fixture();
  const before = structuredClone(data);
  const oldTasks = additionalTasks(data, now).map((r) => r.id);
  seedTeamCare(data, now);
  const tasks = additionalTasks(data, now);
  const q = adminQuality(data, tasks, now);
  assert.deepEqual(
    data.patients.map((p) => p.id),
    before.patients.map((p) => p.id),
  );
  assert.deepEqual(data.dailyCareRecords.slice(0, 9), before.dailyCareRecords);
  assert.deepEqual(data.informationDrafts, before.informationDrafts);
  assert.deepEqual(data.devices, before.devices);
  for (const key of ['plans', 'feedback', 'reviews', 'observations']) {
    const metric = q.care[key];
    assert.deepEqual([metric.count, metric.total, metric.gaps[0].patientId], [1, 2, 'DOC-0008']);
  }
  assert.equal(q.collection.failed, 1);
  assert.deepEqual(
    tasks.filter((r) => r.careKind === 'collection').map((r) => r.id),
    oldTasks,
  );
  const eeg = tasks.find((r) => r.patientId === 'DOC-0004' && r.key === 'eeg');
  assert.equal(data.taskAssignments[eeg.id].operator, '周岚');
  assert.equal(data.patients[3].collection[eeg.visitId].rows.eeg.history[0].actor, '周岚');
  const checks = q.wearable.checks;
  assert.deepEqual([checks.count, checks.total, checks.gaps[0].patientId], [1, 2, 'DOC-0011']);
  const pending = tasks.filter((r) => !oldTasks.includes(r.id));
  assert.deepEqual(pending.map((r) => r.careKind).sort(), ['band', 'care', 'feedback', 'observation']);
  for (const task of pending) {
    const owner = data.taskAssignments[task.id];
    assert.equal(owner.patientId, task.patientId);
    assert.equal(owner.staffRef, task.initialOwner);
    assert.equal(owner.operator, '周岚');
  }
  assert.deepEqual(data.handledTasks.map((r) => r.careKind).sort(), [
    'band',
    'care',
    'feedback',
    'observation',
  ]);
  for (const task of data.handledTasks) {
    assert.equal(task.operator, '林晓');
    assert.equal(data.taskAssignments[task.id].staffRef, task.actedBy);
    assert.equal(task.patientId, task.careKind === 'band' ? 'DOC-0010' : 'DOC-0007');
    assert.ok(task.note && task.at < now && !tasks.some((r) => r.id === task.id));
  }
  const after = structuredClone(data);
  seedTeamCare(data, '2026-12-28T14:00');
  assert.deepEqual(data, after);
});

test('工作人员能继续处理演示待办，更新同一组质量统计', () => {
  const data = fixture();
  seedTeamCare(data, now);
  const actor = { ref: 'team-zhou', name: '周岚' };
  const patient = data.patients.find((p) => p.id === 'DOC-0008');
  const plan = data.personalCarePlans.find((r) => r.patientId === patient.id);
  const note = data.dailyCareRecords.find((r) => r.patientId === patient.id && r.requestReview);
  const feedback = {
    id: plan.id,
    version: planVersion(plan),
    decision: 'keep',
    basis: 'feedback:' + plan.feedback[0].id,
    reply: '已收到补充记录。',
  };
  assert.equal(reviewPlan(data, patient, actor, feedback, now), '');
  const observation = {
    key: 'family:' + note.id,
    patientId: patient.id,
    action: 'complete',
    revision: note.behaviorReview.history.length,
    decision: 'documented',
    note: '已核对家属记录。',
    reply: '已收到。',
  };
  assert.equal(processBehavior(data, actor, [actor], observation, now), true);
  const decision = {
    confirmed: true,
    owner: actor.ref,
    basis: 'manual',
    source: '已核对家属反馈。',
    count: 1,
    decision: 'keep',
    nextReview: '2027-01-03',
    previousId: patient.careDecisions[0].id,
    note: '一周后复核。',
  };
  assert.equal(saveCareDecision(data, patient.id, actor, [actor], decision, now), '');
  const { id, revision } = openBandChecks(data, 'DOC-0011')[0];
  const check = { id, revision, result: '已核实缺测时段。' };
  assert.equal(resolveBandCheck(data, 'DOC-0011', actor, [actor], check, now), '');
  const eeg = { task: false, raw: true, qc: 'pass', note: '已核实原始记录。' };
  assert.equal(saveCollection(data, 'DOC-0004', 'VIS-DOC-0004-01', 'eeg', eeg, actor, now).ok, true);
  const tasks = additionalTasks(data, now);
  const q = adminQuality(data, tasks, now);
  assert.equal(q.collection.failed, 0);
  assert.equal(q.care.plans.count, 1);
  for (const metric of [q.care.feedback, q.care.reviews, q.care.observations, q.wearable.checks]) {
    assert.deepEqual([metric.count, metric.total], [2, 2]);
  }
  assert.ok(tasks.every((r) => !['DOC-0004', 'DOC-0008', 'DOC-0011'].includes(r.patientId)));
});

test('旧标签保留已有操作，跳过已归档和无法匹配的档案，非演示不写入', () => {
  const data = fixture();
  data.patients[3].collection = { 'VIS-DOC-0004-01': { rows: { eeg: { note: '保留原记录' } } } };
  data.patients[6].archivedAt = now;
  data.personalCarePlans.push({ id: 'custom', patientId: 'DOC-0008' });
  data.patients[9].wearable = { assignments: [], history: [], gaps: [], receipts: [] };
  data.patients[10].records = [];
  const before = structuredClone(data);
  seedTeamCare(data, now);
  assert.deepEqual(data, before);

  const outside = initialState();
  const original = structuredClone(outside);
  seedTeamCare(outside, now);
  assert.deepEqual(outside, original);
});
