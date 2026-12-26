import { familySamples } from '../../demo/family-records.js';
import { assessmentTotal, CRS_R_FIELDS } from '../assessments/scoring.js';
import { compareAssessments, assessmentWhen } from '../assessments/visits.js';
import { getCollection } from '../collection/model.js';
import { checklistDays } from '../family/checklist.js';
import { inReportWindow } from '../reports/inputs.js';
import { timelineStamp, workTime } from '../staff/schedule.js';
import { onePatient, validLink } from '../wearable/devices.js';
import { trends } from '../wearable/stream.js';

// The model receives fixed labels and validated measurements. Never pass arbitrary
// report prose, checklist titles, observation text, file names or identifiers.
const sampleFindings = [
  ['clinical', familySamples.clinical, '住院康复，白天有自发睁眼，持续时间不一'],
  ['eeg', familySamples.eeg, '脑电图以慢波为主，声音刺激后部分时段有短暂节律变化'],
  ['pet', familySamples.pet, 'FDG-PET 记录双侧额顶叶葡萄糖代谢减低，右侧较明显'],
  ['mri', [...familySamples.mri, ...familySamples.mriFull], '结构 MRI 记录双侧额叶损伤后改变'],
];
const secondsItems = [
  '自发行为观察',
  '遵嘱运动',
  '交流',
  '视觉追踪',
  '视觉固定',
  '疼痛定位',
  '定向行为',
  '觉醒',
];
const validDay = (date) =>
  typeof date === 'string' && date.length === 10 && timelineStamp(date) === date;
const validClock = (time) => typeof time === 'string' && /^([01]\d|2[0-3]):[0-5]\d$/.test(time);
const recorded = (r, now) =>
  validDay(r.date) &&
  (!r.time || validClock(r.time)) &&
  (r.time ? r.date + 'T' + r.time : r.date) <= now;

function reports(data, patient, visit, report, now) {
  const lines = [];
  const matches = (r) => r?.patientId === patient.id && r.visitId === visit.id;
  const signed = patient.reportReleases?.findLast(matches);
  if (signed && Number.isSafeInteger(signed.version) && signed.date === visit.date)
    lines.push(visit.date + ' 已签发家属简报第 ' + signed.version + ' 版');
  if (matches(report) && report.referenceDate === visit.date) {
    const sources = report.sources || [];
    const types = ['clinical', 'pet', 'eeg', 'mri']
      .filter((key) => sources.some((s) => s.group === key))
      .map((key) => (key === 'clinical' ? '临床与照护' : key.toUpperCase()));
    if (types.length) lines.push(visit.date + ' 综合报告已收录资料类别（仅目录）' + types.join('、'));
    const board = getCollection(data, patient.id, visit.id);
    for (const [key, samples, summary] of sampleFindings) {
      const row = board?.rows.find((r) => r.key === key && r.status === 'ready');
      if (
        row?.sources.some(
          (s) =>
            s.verified &&
            samples.includes(s.summary) &&
            sources.some((entry) => entry.group === key && entry.text === s.summary),
        ) &&
        validDay(row.date) &&
        row.date <= now
      )
        lines.push(row.date + ' 已核对资料 · ' + summary);
    }
  }
  if (lines.length > 4) lines.splice(0, 2, lines.slice(0, 2).join('，'));
  for (const type of ['CRS-R', 'SECONDs']) {
    const checked = (data.assessments || [])
      .filter(
        (r) =>
          r.patientId === patient.id &&
          r.type === type &&
          r.reviewed === true &&
          recorded(r, now) &&
          inReportWindow(r, visit, data.imaging.visits) &&
          assessmentTotal(r) !== null,
      )
      .sort(compareAssessments);
    if (!checked.length) continue;
    const recent = checked.slice(-5);
    lines.push(
      type +
        ' 已核对 ' +
        checked.length +
        ' 次，最近评分（同日缺时间时先后未知）' +
        recent.map((r) => assessmentWhen(r) + ' ' + assessmentTotal(r) + ' 分').join('，'),
    );
    for (const r of recent.slice(-2)) {
      const parts =
        type === 'CRS-R'
          ? CRS_R_FIELDS.map(([key, name]) => name + r.scores[key])
          : secondsItems
              .filter((_, i) => r.seconds?.items?.[i]?.flag === 1)
              .map((name) => name + '达标');
      if (parts.length) lines.push(assessmentWhen(r) + ' ' + type + ' · ' + parts.join('、'));
    }
  }
  return lines;
}

function watch(data, patient, now) {
  if (!data.devices?.length || !validLink(data, patient)) return [];
  const device = data.devices.find((d) => d.patientId === patient.id);
  const wear = device?.wear;
  if (!wear) return [];
  const lines = [];
  const date = now.slice(0, 10);
  const status = [];
  if (typeof device.online === 'boolean') status.push(device.online ? '已连接' : '未连接');
  if (wear.contact === 'removed') status.push('已摘下');
  if (Number.isInteger(device.battery) && device.battery >= 0 && device.battery <= 100)
    status.push('电量 ' + device.battery + '%');
  if (Number.isInteger(wear.wornMinutes) && wear.wornMinutes >= 0 && wear.wornMinutes <= 1440) {
    const minutes = Math.max(0, Math.min(wear.wornMinutes, 1440 - (wear.removedMinutes || 0)));
    if (Number.isFinite(minutes)) status.push('过去24小时佩戴 ' + minutes + ' 分钟');
  }
  if (Number.isSafeInteger(wear.missingMinutes) && wear.missingMinutes > 0)
    status.push('缺测 ' + wear.missingMinutes + ' 分钟');
  else if (wear.skinTemperature === null) status.push('暂无贴肤温度');
  else if (
    Number.isFinite(wear.skinTemperature) &&
    wear.skinTemperature >= 0 &&
    wear.skinTemperature <= 60
  )
    status.push('贴肤温度 ' + wear.skinTemperature.toFixed(1) + ' °C（非体温计读数）');
  if (status.length) lines.push(date + ' 当前手环状态 · ' + status.join('，'));
  const stream = trends(data, patient.id, date, 'day', now);
  if (stream?.planned) {
    const heart = stream.groups.heart;
    lines.push(
      now.replace('T', ' ') +
        ' 当日模拟趋势 · 心率有效记录 ' +
        heart.n +
        '/' +
        stream.planned +
        ' 分钟' +
        (heart.n ? '，平均心率 ' + heart.mean + ' 次/分' : ''),
    );
  }
  return lines;
}

const observations = ['眼睛睁开过', '手有动作', '有声音后动了', '没看到新变化', '测量了体温'];
const tasks = ['翻身', '翻身照护', '口腔护理', '量体温', '测量体温', '康复活动', '记录观察', '检查手环'];

function care(data, patient, visit, now) {
  const today = now.slice(0, 10);
  const notes = (data.dailyCareRecords || [])
    .filter(
      (r) => r.patientId === patient.id && (!r.visitId || r.visitId === visit.id) && recorded(r, now),
    )
    .sort(compareAssessments)
    .reverse();
  const [day] = checklistDays(
    { personalCarePlans: data.personalCarePlans || [], dailyCareRecords: notes },
    patient,
    today,
  );
  const lines = [today + ' 今日照护清单完成 ' + day.done + '/' + day.rows.length + ' 项'];
  for (const row of day.rows.slice(0, 4)) {
    const time = row.title?.match(/^([01]\d|2[0-3]):[0-5]\d · /)?.[0] || '';
    const title = row.title?.slice(time.length);
    const label =
      row.key === 'observe'
        ? '日常观察'
        : tasks.includes(title)
          ? title
          : row.key.startsWith('plan-')
            ? '个人照护安排'
            : '自定义事项';
    lines.push(today + ' ' + time + label + (row.done ? '已完成' : '未完成'));
  }
  for (const note of notes.slice(0, 5)) {
    const facts = observations.filter(
      (x) => Array.isArray(note.selections) && note.selections.includes(x),
    );
    if (familySamples.observation.includes(note.detail))
      facts.push('上午呼唤时睁眼两次，下午换衣时右手动了一下');
    if (Number.isFinite(note.temperature) && note.temperature >= 20 && note.temperature <= 50)
      facts.push('体温计读数 ' + note.temperature.toFixed(1) + ' °C');
    lines.push(assessmentWhen(note) + ' 家属观察 · ' + (facts.join('，') || '有文字记录，内容未发送'));
  }
  return lines;
}

export function buildFamilyContext(data, c, now = workTime()) {
  const patient = onePatient(data, c.patient.id);
  const visits = data.imaging.visits.filter((v) => v.patientId === patient?.id && v.id === c.visit.id);
  const visit = visits[0];
  if (
    !patient ||
    patient.archivedAt ||
    visits.length !== 1 ||
    !validDay(visit.date) ||
    c.visit.patientId !== patient.id ||
    data.portal.mode !== 'family' ||
    data.portal.patientId !== patient.id ||
    data.portal.visitId !== visit.id
  )
    return { report: [], watch: [], care: [] };
  return {
    report: reports(data, patient, visit, c.report, now)
      .slice(0, 10)
      .map((line) => line.slice(0, 160)),
    watch: watch(data, patient, now),
    care: care(data, patient, visit, now),
  };
}
