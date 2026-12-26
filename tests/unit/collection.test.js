import test from 'node:test';
import assert from 'node:assert/strict';
import { initialState } from '../../src/data/defaults.js';
import {
  getCollection,
  saveCollection,
  openCollectionTasks,
} from '../../src/features/collection/model.js';

const first = ['DOC-0001', 'VIS-DOC-0001-01'];
const view = (d) => getCollection(d, ...first);
const find = (d, key) => view(d).rows.find((r) => r.key === key);
const write = (d, key, changes) =>
  saveCollection(d, ...first, key, changes, { ref: 'staff', name: '工作人员' }, '2026-11-18T17:00');
const source = {
  patientId: first[0],
  visitId: first[1],
  date: '2026-11-05',
  permission: 'approved',
  identityChecked: true,
  reference: 'ref-01',
  source: '检查室',
};

test('采集清单分开患者、访视、资料层次与文件登记，分类不依赖文件名或访视日期', () => {
  const d = initialState();
  d.imaging.assets.push(
    { ...source, id: 'A', kind: 'diffusion', level: '派生结果', summary: 'ADC' },
    { ...source, id: 'B', kind: 'eeg', level: '原始采集', date: '2026-11-10' },
    { ...source, id: 'C', kind: 'eeg', level: '已有专业报告' },
    { ...source, id: 'D', kind: 'eeg', level: '派生结果', patientId: 'DOC-0002' },
    { ...source, id: 'E', kind: 'pet', level: '原始采集', visitId: 'another' },
    {
      ...source,
      id: 'F',
      kind: 'clinical',
      level: '已有专业报告',
      metadata: { etiology: '外伤', onsetDate: '2026-10-01' },
    },
  );
  d.fileSubmissions.push({
    ...source,
    id: 'file',
    kind: 'other',
    mriTypeLabel: 'MRI类型未知，待核对',
    name: 'task.nii',
    level: '原始采集',
  });
  d.informationDrafts.push({ ...source, mri: '外院 MRI 摘要', date: undefined });
  const old = structuredClone(d);
  const collection = view(d);
  assert.deepEqual(JSON.parse(JSON.stringify(collection)), collection);
  assert.equal(collection.clinical.etiology, '外伤');
  assert.equal(collection.summary.available, 4);
  assert.equal(find(d, 'mri').files, 1);
  assert.equal(find(d, 'mri').raw, false);
  assert.equal(find(d, 'mri').date, '');
  assert.equal(find(d, 'mri').report, false);
  assert.equal(find(d, 'task').available, false);
  assert.equal(find(d, 'pet').available, false);
  assert.equal(find(d, 'diffusion').raw, false);
  assert.equal(find(d, 'diffusion').derived, true);
  assert.equal(find(d, 'diffusion').offsetDays, -3);
  assert.equal(find(d, 'eeg').offsetDays, 2);
  assert.deepEqual(find(d, 'eeg').locked, { raw: true, report: true, derived: false });
  assert.deepEqual(d, old);
  assert.ok(write(d, 'eeg', { raw: false, report: false, derived: true, qc: 'pass' }).ok);
  assert.equal(find(d, 'eeg').raw, true);
  assert.equal(find(d, 'eeg').status, 'ready');
  assert.deepEqual(d.imaging, old.imaging);
  assert.deepEqual(d.fileSubmissions, old.fileSubmissions);
  assert.deepEqual(d.informationDrafts, old.informationDrafts);
});

test('量表保留多次记录及实际时刻，旧记录同日多次访视不猜归属，未复核不可用采集清单代签', () => {
  const d = initialState();
  const a = { patientId: first[0], type: 'SECONDs', date: '2026-11-08', score: 0, reviewed: true };
  d.assessments.push(
    { ...a, id: 'A' },
    { ...a, id: 'B', visitId: first[1], time: '10:32' },
    { ...a, id: 'C', visitId: first[1], time: '09:05', reviewed: false },
  );
  assert.deepEqual(
    find(d, 'SECONDs').sources.map((x) => [x.id, x.time]),
    [
      ['A', ''],
      ['C', '09:05'],
      ['B', '10:32'],
    ],
  );
  d.imaging.visits.push({ id: 'same-day', date: a.date, patientId: first[0] });
  assert.deepEqual(
    find(d, 'SECONDs').sources.map((x) => x.id),
    ['C', 'B'],
  );
  assert.equal(find(d, 'SECONDs').status, 'pending');
  assert.equal(write(d, 'SECONDs', { qc: 'pass' }).error, 'qc');
  assert.equal(d.assessments[2].reviewed, false);
  d.assessments[2].reviewed = true;
  assert.equal(find(d, 'SECONDs').status, 'ready');
  assert.equal(find(d, 'SECONDs').sources[0].summary, '0 / 8');
});

test('登记支持日期、跨日采集及临床补充，时间、质控和补采校验失败时原对象不变', () => {
  const d = initialState();
  d.fileSubmissions.push({ ...source, id: 'f', kind: 'pet', level: '原始采集' });
  d.imaging.assets.push({ ...source, id: 'R', kind: 'rest', level: '原始采集', permission: 'pending' });
  assert.equal(find(d, 'pet').available, false);
  const old = structuredClone(d);
  for (const [key, patch, code] of [
    ['pet', { qc: 'pass' }, 'qc'],
    ['rest', { qc: 'pass' }, 'qc'],
    ['pet', { plan: 'skip' }, 'reason'],
    ['pet', { qc: 'fail' }, 'reason'],
    ['pet', { plan: 'extra' }, 'field'],
    ['pet', { date: '2026-02-29' }, 'date'],
    ['pet', { plannedAt: '2026-05-01T24:00' }, 'time'],
    ['pet', { start: '2026-11-05T16:00', end: '2026-11-05T15:00' }, 'time'],
    ['pet', { date: '2026-11-06', start: '2026-11-05T16:00' }, 'time'],
    ['pet', { end: '2026-11-06T16:00' }, 'time'],
    ['pet', { task: true, due: '2026-11-08' }, 'task'],
    ['clinical', { clinical: { onsetDate: '2026-11-09' } }, 'clinical'],
    ['clinical', { clinical: { unknown: 'value' } }, 'clinical'],
    ['pet', { clinical: { history: 'wrong form' } }, 'clinical'],
    ['__proto__', { report: true }, 'field'],
  ])
    assert.equal(write(d, key, patch).error, code);
  assert.deepEqual(d, old);
  assert.ok(
    write(d, 'clinical', {
      date: '2026-11-07',
      clinical: { onsetDate: '2026-10-07', intervention: '康复训练' },
      qc: 'pass',
    }).ok,
  );
  assert.equal(find(d, 'clinical').start, '');
  assert.equal(find(d, 'clinical').offsetDays, -1);
  assert.equal(view(d).clinical.intervention, '康复训练');
  assert.ok(write(d, 'eeg', { start: '2026-11-04T23:30', end: '2026-11-05T00:20', raw: true }).ok);
  assert.equal(find(d, 'eeg').date, '2026-11-04');
  assert.equal(find(d, 'eeg').status, 'pending');
});

test('补采待办独立于随访，任务转派、归档暂停、恢复和办结均保留原始记录', () => {
  const d = initialState();
  const request = {
    task: true,
    reason: '确认能否补交报告',
    owner: 'team-lin',
    due: '2026-12-01',
    plan: 'required',
  };
  assert.ok(write(d, 'pet', request).ok);
  assert.equal(view(d).summary.missing, 1);
  assert.equal(openCollectionTasks(d)[0].owner, 'team-lin');
  assert.ok(write(d, 'pet', { owner: 'team-zhou' }).ok);
  assert.equal(openCollectionTasks(d)[0].owner, 'team-zhou');
  d.patients[0].archivedAt = '2026-11-18T20:00';
  assert.equal(openCollectionTasks(d).length, 0);
  assert.equal(write(d, 'pet', { task: false }).error, 'visit');
  delete d.patients[0].archivedAt;
  assert.equal(openCollectionTasks(d).length, 1);
  assert.ok(write(d, 'pet', { task: false, note: '已补交报告', report: true, qc: 'pass' }).ok);
  assert.equal(openCollectionTasks(d).length, 0);
  const r = find(d, 'pet');
  assert.deepEqual(
    r.history.map((h) => h.event),
    ['opened', 'updated', 'closed'],
  );
  assert.equal(r.history.at(-1).owner, 'team-zhou');
  assert.equal(r.history.at(-1).note, '已补交报告');
  assert.equal(r.status, 'ready');
  assert.equal(d.patients[0].records.length, 1);
  assert.equal(getCollection(d, 'DOC-0002', first[1]), null);
});

test('原九例仅在匹配演示来源时提供差异化登记，新增访视和非示例资料不自动填充', () => {
  const d = initialState();
  d.sampleTasksAdded = true;
  const visits = d.imaging.visits.slice(0, 9);
  for (const [i, { id, patientId, date }] of visits.entries()) {
    const link = { patientId, visitId: id };
    d.dailyCareRecords.push({
      ...link,
      date,
      id: 'DAILY-000' + (i + 1),
      source: '家属日常观察',
      detail: '上午呼唤时睁眼两次，下午换衣时右手动了一下。',
    });
    if (i < 8)
      d.informationDrafts.push({
        ...link,
        source: '院内书面报告',
        clinical: '脑外伤后第六周，正在住院康复。白天有自发睁眼，持续时间不一。',
        eeg: i < 4 ? '脑电图以慢波为主。声音刺激后，部分时段可见短暂的背景节律变化。' : '',
        pet: i === 0 ? 'FDG-PET 报告记录双侧额顶叶葡萄糖代谢减低，右侧较明显。' : '',
        mri:
          i < 2
            ? '结构 MRI 可见双侧额叶损伤后改变。静息态 fMRI 显示前后脑区信号同步性降低，部分片段受头动影响。任务态 fMRI 在听故事时记录到双侧听觉区信号变化。'
            : '',
      });
  }
  assert.equal(find(d, 'eeg').start, '2026-11-07T09:10');
  assert.equal(find(d, 'rest').report, true);
  assert.equal(find(d, 'task').raw, true);
  assert.equal(find(d, 't1').available, false);
  assert.deepEqual(
    openCollectionTasks(d).map((r) => r.key),
    ['pet', 'eeg', 'SECONDs', 'clinical'],
  );
  const second = visits[1];
  assert.equal(
    getCollection(d, second.patientId, second.id).rows.find((r) => r.key === 'pet').available,
    false,
  );
  assert.ok(saveCollection(d, second.patientId, second.id, 'pet', { task: false, note: '未做检查' }).ok);
  assert.equal(openCollectionTasks(d).length, 3);
  d.imaging.visits.push({ ...visits[0], id: 'new' });
  assert.equal(getCollection(d, first[0], 'new').summary.available, 0);
  d.informationDrafts[0].clinical = '外院转入的记录';
  assert.equal(find(d, 'eeg').sample, false);
  assert.equal(find(d, 'eeg').raw, false);
  assert.equal(view(d).clinical.onsetDate, '');
});
