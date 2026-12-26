import test from 'node:test';
import assert from 'node:assert/strict';
import { initialState } from '../../src/data/defaults.js';
import { addGap, restoreGap, signalDay, trends } from '../../src/features/wearable/stream.js';
import { equipment } from '../../src/features/wearable/devices.js';
import { wearableReport } from '../../src/features/wearable/report.js';
import { compose, signReport } from '../../src/features/agents/releases.js';
import { individualReports } from '../../src/features/agents/individual.js';
import {
  bandPrompts,
  bandTaskId,
  gapCheck,
  openBandChecks,
  replyBandCheck,
  requestBandCheck,
  resolveBandCheck,
} from '../../src/features/wearable/checks.js';

const team = [
  { ref: 'team-lin', name: '员工一' },
  { ref: 'team-zhou', name: '员工二' },
];
const now = '2026-12-26T12:00';
const day = '2026-11-08';
function fixture(kind = 'missing') {
  const data = initialState(),
    p = data.patients[0],
    visit = data.imaging.visits[0];
  const gap = signalDay(data, p, day, now).events.find((e) => e.kind === kind);
  const options = {
    day,
    gapId: gap.id,
    due: now.slice(0, 10),
    reason: '内部核实问题',
    owner: team[0].ref,
    share: true,
  };
  const request = (override = {}) =>
    requestBandCheck(data, p.id, team[0], team, { ...options, ...override }, now);
  return { data, p, visit, gap, request };
}
test('转交仅核实原时段，不新增通话、改变信号或重复建立任务；归档后不可继续', () => {
  const { data, p, gap, request } = fixture();
  const before = JSON.stringify([data.careAlerts, p.followUp, signalDay(data, p, day, now).samples]);
  assert.equal(request({ due: '2026-12-24' }), 'fields');
  assert.equal(request({ owner: 'not-staff' }), 'owner');
  assert.equal(request({ reason: ' ' }), 'fields');
  assert.equal(request({ day: '2026-11-07' }), 'stale');
  assert.equal(request({ share: false }), '');
  assert.equal(request(), 'stale');
  assert.equal(
    JSON.stringify([data.careAlerts, p.followUp, signalDay(data, p, day, now).samples]),
    before,
  );
  const [row] = openBandChecks(data);
  assert.equal(data.taskAssignments[bandTaskId(row.id)].staffRef, team[0].ref);
  assert.equal(gapCheck(p, gap).id, row.id);
  assert.deepEqual(bandPrompts(data, p.id), []);
  p.archivedAt = now;
  assert.deepEqual(openBandChecks(data), []);
  assert.equal(
    resolveBandCheck(data, p.id, team[0], team, { ...row, result: '核实完成' }, now),
    'stale',
  );
  assert.equal(fixture('charging').request(), 'stale');
});
test('志愿者只收脱敏时段，关联同人已核对通话，答复后仍需负责人确认', () => {
  const { data, p, gap, request } = fixture();
  assert.equal(request(), '');
  const [row] = openBandChecks(data, p.id);
  assert.deepEqual(bandPrompts(data, p.id), [{ id: row.id, start: gap.start, end: gap.end }]);
  assert.deepEqual(bandPrompts(data, 'DOC-0002'), []);
  assert.deepEqual(bandPrompts(data, ''), []);
  const call = {
    callId: 'test-call',
    date: now,
    patientId: 'DOC-0002',
    volunteerRef: 'volunteer',
    result: 'contacted',
    review: { status: 'approved' },
  };
  p.records.push(call);
  const reply = (choice = 'removed') => replyBandCheck(data, p.id, row.id, call.callId, choice, now);
  assert.equal(reply(), false);
  call.patientId = p.id;
  call.review.status = 'pending';
  assert.equal(reply(), false);
  call.review.status = 'approved';
  const device = p.device;
  p.device = 'stale-binding';
  assert.deepEqual(bandPrompts(data, p.id), []);
  assert.equal(reply(), false);
  p.device = device;
  assert.equal(reply(['removed']), false);
  assert.equal(reply('not a code'), false);
  assert.equal(reply(), true);
  assert.equal(reply(), false);
  assert.deepEqual(bandPrompts(data, p.id), []);
  const close = (version, callId = call.callId) =>
    resolveBandCheck(
      data,
      p.id,
      team[0],
      team,
      { id: row.id, revision: version, callId, result: '已核实为临时脱戴' },
      now,
    );
  assert.equal(close(row.revision), 'stale');
  const [updated] = openBandChecks(data);
  assert.equal(updated.replies[0].choice, 'removed');
  assert.equal(close(updated.revision, 'other'), 'stale');
  assert.equal(close(updated.revision), '');
  assert.equal(close(updated.revision), 'stale');
  assert.equal(gapCheck(p, gap).status, 'done');
  assert.equal(gapCheck(p, gap).callId, call.callId);
  assert.deepEqual(openBandChecks(data), []);
  assert.equal(request(), 'stale');
});
test('离线补传独立于核实，改派后原负责人不能办结，未答复的已补传时段不再发给志愿者', () => {
  const { data, p, gap, request } = fixture('offline');
  assert.equal(request(), '');
  const [row] = openBandChecks(data);
  const before = trends(data, p.id, day, 'day', now).worn;
  assert.equal(restoreGap(data, p.id, team[0], gap.id, day, now), '');
  assert.equal(trends(data, p.id, day, 'day', now).worn, before + 40);
  assert.deepEqual(bandPrompts(data, p.id), []);
  const [after] = openBandChecks(data);
  assert.equal(after.receivedAt, now);
  const close = (actor, token) =>
    resolveBandCheck(
      data,
      p.id,
      actor,
      team,
      { id: row.id, revision: token, result: '已核实离线补传' },
      now,
    );
  assert.equal(close(team[0], row.revision), 'stale');
  const assignment = data.taskAssignments[bandTaskId(row.id)];
  assignment.staffRef = team[1].ref;
  assignment.operator = team[1].name;
  const [next] = openBandChecks(data);
  assert.equal(next.activeName, team[1].name);
  assert.equal(close(team[0], next.revision), 'owner');
  assert.equal(close(team[1], next.revision), '');
  assert.equal(gapCheck(p, gap).staffRef, team[1].ref);
  const late = fixture('offline');
  assert.equal(restoreGap(late.data, late.p.id, team[0], late.gap.id, day, now), '');
  assert.equal(late.request(), 'stale');
});
test('同一中断跨天仅建一次，重复登记的相同时段共用核实结果', () => {
  const { p, data, request } = fixture();
  const gap = {
    start: day + 'T23:00',
    end: '2026-11-09T01:30',
    kind: 'missing',
    binding: equipment(data, p).assignments[0].id,
  };
  assert.equal(addGap(data, p.id, team[0], gap, now), '');
  const gapId = p.wearable.gaps[0].id;
  assert.equal(request({ gapId }), '');
  assert.equal(request({ day: '2026-11-09', gapId }), 'stale');
  assert.equal(addGap(data, p.id, team[0], { ...gap, kind: 'removed' }, now), '');
  assert.equal(request({ gapId: p.wearable.gaps[1].id }), 'stale');
  assert.equal(openBandChecks(data).length, 1);
});
test('设备快照和零覆盖不作为当次报告依据，设备快照更新不影响已签发资料', (ctx) => {
  ctx.mock.method(Date, 'now', () => Date.parse('2026-12-26T04:00Z'));
  const { data, p, visit } = fixture();
  const entry = {
    binding: equipment(data, p).assignments[0].id,
    start: day + 'T00:00',
    end: '2026-11-09T00:00',
    kind: 'missing',
  };
  assert.equal(addGap(data, p.id, team[0], entry, now), '');
  const zero = wearableReport(data, p.id, visit.id, 'zh', now);
  assert.equal(zero.coverage, 0);
  assert.equal(zero.available, false);
  p.records = [];
  delete p.wearable;
  const wear = individualReports(data, p.id, visit.id).find((r) => r.key === 'wear');
  assert.equal(wear.status, 'missing');
  assert.equal(wear.mode, 'snapshot');
  const draft = () => compose(data, p.id, visit.id);
  data.assessments = [
    {
      patientId: p.id,
      visitId: visit.id,
      date: visit.date,
      id: 'official',
      type: 'SECONDs',
      score: 4,
      reviewed: true,
      source: '专业评估表',
    },
  ];
  const d = draft();
  assert.ok(d.ready.length);
  assert.ok(!d.ready.some((x) => x.key === 'wear'));
  assert.equal(
    signReport(data, p.id, visit.id, team[0], {
      token: d.token,
      physician: '测试',
      brief: '核对记录',
      confirmed: true,
    }),
    '',
  );
  for (const lang of ['zh', 'en']) {
    const r = p.reportReleases[0].reports[lang].find((x) => x.key === 'wear');
    assert.deepEqual(r.findings, []);
    assert.deepEqual(r.sources, []);
  }
  data.devices[0].battery = 23;
  assert.equal(draft().current, true);
});
