import { reviewPlan } from '../../src/features/staff/care-review.js';
import { initialState } from '../../src/data/defaults.js';
import {
  openCollectionTasks,
  collectionTaskId,
  saveCollection,
} from '../../src/features/collection/model.js';
import test from 'node:test';
import assert from 'node:assert/strict';
import { familyUpdates } from '../../src/features/family/updates.js';
import { additionalTasks, linkOwners } from '../../src/features/coordination/additional.js';
import { taskDeadline } from '../../src/features/coordination/overdue.js';
const at = '2026-12-26T08:05',
  t = (z) => z;
function seed() {
  const p = {
    id: 'a',
    records: [],
    status: 'done',
    reportReleases: [
      { patientId: 'a', visitId: 'v', at, version: 1, brief: '家属简报', reports: ['内部'] },
      { patientId: 'b', visitId: 'z', at, version: 1, brief: '内部' },
    ],
    milestones: [{ at, id: 't', note: '禁阅', brief: '阶段记录' }],
  };
  return {
    patients: [p],
    imaging: { visits: [] },
    taskAssignments: {},
    serviceRequests: [],
    dailyCareRecords: [
      {
        id: 'n',
        patientId: 'a',
        requestReview: true,
        behaviorReview: { reply: '观察回复', at, status: 'reviewed', note: '内部' },
      },
    ],
    personalCarePlans: [
      {
        id: 'z',
        title: '计划',
        patientId: 'a',
        date: '2026-12-26',
        reviews: [{ id: 'y', at, staffRef: 's', basis: '内部', reply: '照护反馈回复' }],
        feedback: [{ at, id: 'f', text: '其他时间' }],
      },
    ],
  };
}
test('只有明确面向家属的内容进入消息，不混入其他患者、签发底稿或内部备注', () => {
  const rows = familyUpdates(seed(), 'a', t);
  assert.equal(rows.length, 4);
  assert.equal(new Set(rows.map((x) => x.key)).size, 4);
  assert.doesNotMatch(JSON.stringify(rows), /禁阅|内部/);
});
test('清单反馈只有一条任务，接班人优先，回复后关闭', () => {
  const data = seed(),
    now = '2026-12-27T08:06',
    rows = additionalTasks(data, now);
  assert.equal(rows.length, 1);
  linkOwners(data, [{ ref: 's', name: '林' }], rows);
  const assigned = data.taskAssignments[rows[0].id];
  assert.equal(assigned.staffRef, 's');
  assigned.staffRef = 'b';
  linkOwners(data, [{ ref: 's', name: '林' }], rows);
  assert.equal(assigned.staffRef, 'b');
  assert.ok(taskDeadline(rows[0], data, now).overdue);
  data.personalCarePlans[0].reviews.push({ feedbackId: 'f' });
  assert.equal(additionalTasks(data, now).length, 0);
});

test('反馈在交接后不能由原负责人直接办结', () => {
  const d = seed(),
    row = additionalTasks(d, at)[0];
  d.taskAssignments[row.id] = { staffRef: 'other' };
  assert.equal(
    reviewPlan(
      d,
      d.patients[0],
      { ref: 's', name: '林' },
      { id: row.ref, version: '1-1-false', decision: 'keep' },
      at,
    ),
    'owner',
  );
});
test('补采编辑尊重交接与替班，暂停的患者不再出现在快捷列表', () => {
  const d = initialState(),
    id = 'DOC-0001',
    visit = 'VIS-DOC-0001-01';
  const write = (ref, patch) => saveCollection(d, id, visit, 'pet', patch, { ref }, at);
  assert.equal(
    write('a', { task: true, reason: '复核报告', owner: 'a', due: '2026-12-28', plan: 'required' }).ok,
    true,
  );
  const row = openCollectionTasks(d).find((r) => r.patientId === id && r.key === 'pet');
  const key = collectionTaskId(visit, row);
  d.taskAssignments = { [key]: { staffRef: 'b', cover: { fromRef: 'a' } } };
  assert.equal(write('a', { task: false }).error, 'owner');
  assert.equal(write('b', { owner: 'a' }).error, 'owner');
  d.patients[0].vitalStatus = 'death-reported';
  assert.equal(
    openCollectionTasks(d).some((r) => r.patientId === id),
    false,
  );
  delete d.patients[0].vitalStatus;
  assert.equal(write('b', { task: false, note: '核实完毕' }).ok, true);
});
