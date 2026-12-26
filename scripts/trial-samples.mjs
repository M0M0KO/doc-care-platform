import { careSummary } from '../src/features/insights/summary.js';
import { CRS_R_FIELDS } from '../src/features/assessments/scoring.js';

// Construct the inputs here, never from browser state, cloud rows or user-supplied files.
const instruction =
  '你为照护团队整理虚构案例的交班草稿。只使用所给记录，用中文列出「已记录的变化」「待核对事项」「下次联系要问的问题」，合计不超过 180 字。保留日期和分数，区分计划、已完成和缺失。不得猜测病因、诊断、预后或治疗方案。不要把缺测当成病情变化，检查未收录不能写成未做或正常。';

function brief(gaps) {
  const p = {
    id: 'sample',
    records: [],
    followUp: { at: '2026-11-09T10:30' },
    collection: gaps ? { v: { rows: { eeg: { plan: 'required' }, t1: { plan: 'required' } } } } : {},
  };
  const crs = (date, motor) => ({
    type: 'CRS-R',
    date,
    scores: { auditory: 2, visual: 2, motor, oromotor: 1, communication: 0, arousal: 2 },
  });
  const scores = gaps
    ? []
    : [
        crs('2026-11-07', 2),
        crs('2026-11-08', 3),
        { type: 'SECONDs', date: '2026-11-05', score: 3 },
        { type: 'SECONDs', date: '2026-11-08', score: 4 },
      ];
  const data = {
    patients: [p],
    devices: [],
    personalCarePlans: [],
    dailyCareRecords: [],
    assessments: scores.map((r) => ({ ...r, patientId: p.id, reviewed: true })),
    imaging: { visits: [{ patientId: p.id, id: 'v', date: '2026-11-08' }], assets: [] },
    serviceRequests: [{ patientId: p.id, status: '待处理' }],
    careEvents: gaps
      ? [{ patientId: p.id, deviceId: 'sample', type: 'missing', date: '2026-11-08T09:00', minutes: 45 }]
      : [],
  };
  const { cards } = careSummary(data, p, 'v', (zh) => zh, '2026-11-08T16:00');
  const lines = (key) => {
    const { lines, flags } = cards.find((c) => c.key === key);
    return [...lines, ...flags];
  };
  const changes = CRS_R_FIELDS.filter(
    ([key]) => !gaps && scores[0].scores[key] !== scores[1].scores[key],
  ).map(([key, name]) => `CRS-R ${name}分项 ${scores[0].scores[key]} → ${scores[1].scores[key]}`);
  return [
    '虚构交班记录 · 截至 2026-11-08 16:00',
    ...lines('care'),
    ...lines('scales'),
    ...(changes.length ? [changes.join('，') + '，其余分项不变。'] : []),
    ...(gaps ? [...lines('records'), ...lines('band')] : []),
    ...lines('follow'),
    gaps ? '家属想确认手环何时恢复读数。' : '家属想了解最近两次 CRS-R 哪个分项有变化。',
  ].join('\n');
}

const sample = (label, gaps) => ({
  label,
  maxTokens: 768,
  messages: [
    { role: 'system', content: instruction },
    { role: 'user', content: brief(gaps) },
  ],
});

export const trials = {
  ping: {
    label: '测试连接',
    maxTokens: 64,
    messages: [{ role: 'user', content: '这是一次接口连通性测试。请只回复 OK。' }],
  },
  handoff: sample('量表变化', false),
  gaps: sample('检查与手环缺测', true),
};
