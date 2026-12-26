import test from 'node:test';
import assert from 'node:assert/strict';
import { messageThreads, receipts } from '../../src/features/family/messages.js';

const question = { date: '2026-12-26T10:00', notes: '追问', seq: 1 };
const replies = [
  { date: '2026-12-26T10:00', notes: '收到问题', seq: 0 },
  { date: '2026-12-26T10:00', notes: '已回复', seq: 2 },
];
const request = { id: 'A', patientId: 'first', questions: [question], history: replies };
const rows = messageThreads([request], 'first')[0].events.filter((e) => e.kind === 'reply');
function memory() {
  const entries = new Map();
  return {
    getItem: (key) => entries.get(key) ?? null,
    setItem: (key, value) => entries.set(key, value),
  };
}

test('同一分钟的追问和回复按原顺序排列，不混入其他患者的记录', () => {
  const threads = messageThreads([request, { ...request, patientId: 'other' }], 'first');
  assert.equal(threads.length, 1);
  assert.deepEqual(
    threads[0].events.map((e) => e.entry.notes),
    ['收到问题', '追问', '已回复'],
  );
  assert.notEqual(rows[0].key, rows[1].key);
  assert.equal(messageThreads([request], 'none').length, 0);
});

test('同一患者的不同家属、不同患者及模拟库分别记录已读状态', () => {
  const storage = memory();
  const read = (account = 'a', patient = 'first', workspace = 'demo') =>
    receipts(storage, workspace, account, patient, rows);
  assert.equal(read().mark('missing'), false);
  assert.equal(read().mark(rows[1].key), true);
  assert.equal(read().mark(rows[1].key), false);
  assert.deepEqual(
    read().unread.map((e) => e.key),
    [rows[0].key],
  );
  assert.equal(read('b').unread.length, 2);
  assert.equal(read('a', 'second').unread.length, 2);
  assert.equal(read('a', 'first', 'cloud').unread.length, 2);
  assert.equal(read('a', 'first', 'local').unread.length, 2);
});

test('旧版已读数只迁移一次，后续新增回复仍为未读', () => {
  const storage = memory();
  const key = 'care.replies.demo.family.first';
  storage.setItem(key, '1');
  const read = () => receipts(storage, 'demo', 'family', 'first', rows);
  assert.deepEqual(
    read().unread.map((e) => e.key),
    [rows[1].key],
  );
  storage.setItem(key, '2');
  assert.equal(read().unread.length, 1);
  const snapshot = storage.getItem('care.replies.v2.' + JSON.stringify(['demo', 'family', 'first']));
  assert.doesNotMatch(snapshot, /收到问题|已回复|追问/);
  assert.equal(read().mark(rows[1].key), true);
  assert.equal(read().unread.length, 0);
});
