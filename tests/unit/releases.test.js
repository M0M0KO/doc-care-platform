import test from 'node:test';
import assert from 'node:assert/strict';
import { initialState } from '../../src/data/defaults.js';
import { restoreGap } from '../../src/features/wearable/stream.js';
import { compose, signReport, signedReports, synthesis } from '../../src/features/agents/releases.js';
const pid = 'DOC-0001',
  vid = 'VIS-DOC-0001-01';
const actor = { ref: 'staff' };
test('签发必须复核最新内容和患者，已签发双语版随来源变化保留', (ctx) => {
  ctx.mock.method(Date, 'now', () => Date.parse('2026-12-26T04:00Z'));
  const d = initialState(),
    p = d.patients[0],
    get = () => compose(d, pid, vid);
  const input = { token: get().token, physician: '林医生', brief: '请记录观察时间', confirmed: true };
  const sign = (object = input) => signReport(d, pid, vid, actor, object);
  assert.equal(compose(d, 'DOC-0002', vid), null);
  assert.equal(signReport(d, pid, vid, null, input), 'access');
  assert.equal(sign({ ...input, confirmed: false }), 'review');
  assert.equal(sign({ ...input, brief: '   ' }), 'review');
  assert.equal(sign(), '');
  const old = structuredClone(signedReports(p, vid));
  assert.equal(sign(), 'outdated');
  assert.equal(compose(d, pid, vid, 'en').current, true);
  const w = d.devices.find((x) => x.patientId === pid);
  w.battery = 13;
  assert.equal(get().current, true);
  assert.equal(
    restoreGap(d, pid, { ...actor, name: '林晓' }, 'original-DOC-0001:2026-11-08:offline', '2026-11-08'),
    '',
  );
  assert.deepEqual(
    get().changes.map((x) => x.after.key),
    ['wear'],
  );
  assert.equal(get().current, false);
  assert.equal(sign(), 'outdated');
  assert.equal(sign({ ...input, token: get().token }), '');
  assert.equal(signedReports(p, vid).length, 2);
  assert.deepEqual(signedReports(p, vid)[0], old[0]);
  assert.equal(signedReports(p, 'other').length, 0);
});
test('跨日期说明保留资料限制且不使用待核对内容', () => {
  const rows = [
    { status: 'ready', title: 'EEG', dates: ['2026-12-01', '2026-12-03'] },
    { status: 'failed', title: 'PET', summary: 'PRIVATE' },
  ];
  const s = synthesis(rows, 'zh').join('|');
  assert.match(s, /跨越 2 天/);
  assert.doesNotMatch(s, /PRIVATE/);
  assert.match(s, /未纳入/);
});
