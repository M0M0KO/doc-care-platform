import { wearableReport } from '../wearable/report.js';
import { imagingKinds } from '../../config/imaging.js';
import { assessmentTotal, CRS_R_FIELDS } from '../assessments/scoring.js';
import { assessmentWhen, compareAssessments } from '../assessments/visits.js';
import { collectionName, categories, contextFields, offsetLabel } from '../collection/labels.js';
import { getCollection } from '../collection/model.js';
import { canonicalReportInput, inReportWindow } from '../reports/inputs.js';
import { clinicalValue, sampleExcerpt, simulatedScan } from './samples.js';

const series = [
  ['自发行为观察', 'Observation'],
  ['遵嘱运动', 'Command following'],
  ['交流', 'Communication'],
  ['视觉追踪', 'Visual pursuit'],
  ['视觉固定', 'Visual fixation'],
  ['疼痛定位', 'Pain localization'],
  ['定向行为', 'Oriented behavior'],
  ['觉醒', 'Arousal'],
];
const results = [
  ['未记录', 'Not recorded'],
  ['达到', 'Met'],
  ['未达到', 'Not met'],
  ['按流程跳过', 'Skipped per protocol'],
  ['观察记录', 'Observed'],
];
const domains = ['Auditory', 'Visual', 'Motor', 'Oromotor / verbal', 'Communication', 'Arousal'];
const metadataLabels = {
  sampling: 'Sampling rate (Hz)',
  channels: 'Channels',
  reference: 'Reference',
  duration: 'Duration (s)',
  state: 'Recording conditions / medication',
  events: 'Event markers',
  tracer: 'Tracer',
  uptake: 'Uptake interval (min)',
  units: 'Units / quantification',
  reconstruction: 'Reconstruction',
  sequence: 'Sequence',
  resolution: 'Resolution (mm)',
  orientation: 'Orientation and coverage',
  tr: 'TR (s)',
  volumes: 'Volumes',
  condition: 'Resting conditions',
  phase: 'Phase encoding / correction',
  task: 'Task / stimulus',
  bval: 'b-values',
  bvec: 'Gradient directions',
  labeling: 'Labeling',
  pld: 'Post-label delay (s)',
  m0: 'M0 / calibration',
  protocol: 'Protocol',
};
const text = (s) => (typeof s === 'string' || typeof s === 'number' ? String(s).trim() : '');
const unique = (values) => [...new Set(values.filter(Boolean))];
const sourceId = (id) => (/^[a-z0-9_-]{1,64}$/i.test(text(id)) ? ' · ' + id : '');
const dayTime = (s) => s.replace('T', ' ');

// A local change detector, never a signature or an access-control decision. Only
// include projected report inputs, not UI language, generation time or workflow logs.
function version(input) {
  const value = JSON.stringify(canonicalReportInput(input));
  let a = 0x811c9dc5;
  let b = 5381;
  for (let i = 0; i < value.length; i++) {
    a = Math.imul(a ^ value.charCodeAt(i), 16777619);
    b = Math.imul(b, 33) ^ value.charCodeAt(i);
  }
  return [a, b].map((n) => (n >>> 0).toString(16).padStart(8, '0')).join('');
}

function blank(key, t) {
  const title = key === 'wear' ? t('手环佩戴', 'Wristband') : collectionName(key, t);
  return {
    key,
    title,
    kind: key,
    mode: 'none',
    status: 'missing',
    summary: '',
    findings: [],
    limits: [],
    sources: [],
    dates: [],
  };
}

function observations(record) {
  return series.map((_, i) => {
    const item = record.seconds?.items?.[i];
    const flag = results[Number(item?.flag)] ? Number(item.flag) : 0;
    const count = text(item?.count);
    // Free-text observations and assessor notes stay in the assessment detail.
    return { flag, count: /^\d+(?:\s*\/\s*\d+)?(?:\s*·\s*\d+\s*\/\s*\d+)*$/.test(count) ? count : '' };
  });
}

function scoreInput(record) {
  const crsr = record.type === 'CRS-R';
  return {
    id: record.id,
    when: assessmentWhen(record),
    total: assessmentTotal(record),
    index: !crsr && Number.isFinite(record.index) ? record.index : null,
    items: crsr ? CRS_R_FIELDS.map(([k]) => record.scores[k]) : observations(record),
    sample: crsr
      ? record.evidence === 'CRS-R' && ['康复科', 'Rehabilitation team'].includes(record.examiner)
      : record.seconds?.sample === true,
  };
}

function scale(out, row, records, t) {
  const crsr = row.key === 'CRS-R';
  const all = records.filter((a) => a.type === row.key).sort(compareAssessments);
  const scores = all.filter((a) => a.reviewed === true && assessmentTotal(a) !== null).map(scoreInput);
  const pending = all.length - scores.length;
  if (pending)
    out.limits.push(
      t(
        `另有 ${pending} 份量表待核对或补全，未纳入。`,
        `${pending} incomplete or unreviewed form(s) excluded.`,
      ),
    );
  if (!scores.length) {
    out.status = pending ? 'pending' : 'missing';
    out.summary = pending
      ? t('等待核对原始评估表。', 'Awaiting review of the original form.')
      : t('本次访视及前六天内没有可用评估。', 'No assessment in the seven-day visit window.');
    return { pending };
  }
  out.status = 'ready';
  out.mode = row.sample && scores.every((a) => a.sample) ? 'sample' : 'summary';
  out.sources = scores.map((a) => t('已核对评估表', 'Checked form') + sourceId(a.id) + ' · ' + a.when);
  out.dates = unique(scores.map((a) => a.when.slice(0, 10)));
  const last = scores.at(-1);
  const latest = last.total + (crsr ? ' / 23' : ' / 8');
  out.summary = t(
    `已核对 ${scores.length} 次评估，最近一次 ${latest}。`,
    `${scores.length} checked assessment(s). Latest score ${latest}.`,
  );
  out.findings.push(
    scores
      .map((a) => `${a.when} · ${a.total}${a.index === null ? '' : ' (Index ' + a.index + ')'}`)
      .join(' → '),
  );
  if (crsr) {
    CRS_R_FIELDS.forEach(([, name, max], i) => {
      out.findings.push(
        `${t(name, domains[i])} · ${scores.map((a) => a.items[i]).join(' → ')} / ${max}`,
      );
    });
  } else {
    series.forEach((name, i) => {
      const items = scores.map((a) => a.items[i]);
      if (items.every((x) => !x.flag && !x.count)) return;
      const labels = items.map((x) => [t(...results[x.flag]), x.count].filter(Boolean).join(' '));
      out.findings.push(t(...name) + ' · ' + labels.join(' → '));
    });
    if (scores.some((a) => a.items.every((x) => !x.flag && !x.count)))
      out.limits.push(
        t(
          '部分评估缺少行为分项，未从总分推算。',
          'Behavior items missing on some forms. None inferred from the score.',
        ),
      );
  }
  if (scores.length === 1)
    out.limits.push(t('只有一次评估，尚不能比较变化。', 'A single assessment cannot show change.'));
  if (
    new Set(scores.map((a) => a.when)).size < scores.length ||
    scores.some((a) => a.when.length === 10 && scores.some((b) => a !== b && b.when.startsWith(a.when)))
  )
    out.limits.push(
      t(
        '同日时刻不完整或重合，排列不代表当天实际先后。',
        'Missing or tied times do not establish order within the day.',
      ),
    );
  return { scores, pending };
}

function deviceReport(out, data, patient, t) {
  const devices = (data.devices || []).filter((d) => d.patientId === patient.id);
  const device = devices[0];
  if (devices.length > 1 || (device && patient.device && device.id !== patient.device)) {
    out.status = 'pending';
    out.summary = t('请核对患者与手环的绑定关系。', 'Check the patient–device link.');
    return null;
  }
  const w = device?.wear;
  if (!w) {
    out.summary = t('尚无手环记录。', 'No wristband record.');
    return null;
  }
  out.status = 'ready';
  out.mode = 'sample';
  out.sources.push(t('演示设备快照', 'Demo device snapshot') + sourceId(device.id));
  const connected =
    device.online === true
      ? t('已连接', 'Online')
      : device.online === false
        ? t('未连接', 'Offline')
        : t('连接状态未知', 'Connection unknown');
  const contact =
    w.contact === 'on'
      ? t('佩戴中', 'Worn')
      : w.contact === 'removed'
        ? t('已摘下', 'Removed')
        : t('佩戴状态未知', 'Wear status unknown');
  out.summary = connected + ' · ' + contact;
  const minutes = (n) => (Number.isInteger(n) && n >= 0 ? n : null);
  const removed = minutes(w.removedMinutes);
  const worn =
    minutes(w.wornMinutes) === null ? null : Math.max(0, Math.min(w.wornMinutes, 1440 - (removed ?? 0)));
  const missing = minutes(w.missingMinutes);
  const temp = Number.isFinite(w.skinTemperature) ? w.skinTemperature : null;
  const battery = Number.isFinite(device.battery) ? device.battery : null;
  if (battery !== null) out.findings.push(t('剩余电量', 'Battery') + ' · ' + battery + '%');
  if (worn !== null)
    out.findings.push(t('近 24 小时佩戴', 'Worn in the last 24 h') + ' · ' + worn + ' min');
  if (removed !== null) out.findings.push(t('摘下时长', 'Removed') + ' · ' + removed + ' min');
  if (missing !== null) out.findings.push(t('缺测时长', 'Missing readings') + ' · ' + missing + ' min');
  out.findings.push(
    t('贴肤温度', 'Skin temperature') +
      ' · ' +
      (temp === null ? t('暂无读数', 'No reading') : temp + ' °C'),
  );
  out.limits.push(
    t(
      '仅为当前模拟设备快照，缺少采样起止时间，无法判断访视当天或 EEG 检查期间的覆盖情况。',
      'Current demo snapshot only. No timed samples to establish coverage during this visit or EEG.',
    ),
  );
  return {
    id: device.id,
    online: device.online,
    contact: w.contact,
    battery,
    worn,
    removed,
    missing,
    temp,
  };
}

function clinicalDetails(out, clinical, t) {
  const gaps = [];
  for (const [key, cn, en] of contextFields) {
    const label = t(cn, en);
    if (clinical[key]) out.findings.push(label + ' · ' + clinicalValue(clinical[key], t));
    else gaps.push(label);
  }
  if (gaps.length)
    out.limits.push(t('未登记项目', 'Unrecorded fields') + ' · ' + gaps.join(t('、', ', ')));
}

// Only explicitly registered fields from this modality can reach the report.
// Never expose raw storage references, file names, QC notes or internal task text.
function assetDetails(row, source, assets) {
  if (!source.verified || !source.id || !['raw', 'derived', 'report'].includes(source.level))
    return null;
  const sample = sampleExcerpt(row, source);
  if (sample) return { id: source.id, level: source.level, date: source.date, sample };
  const matches = assets.filter((a) => a.id === source.id && a.kind === row.key);
  if (matches.length !== 1) return null;
  const asset = matches[0];
  if (asset.identityChecked !== true || asset.permission !== 'approved' || !text(asset.reference))
    return null;
  const fields = row.key === 'clinical' ? [] : imagingKinds[row.key]?.fields || [];
  const metadata = fields.map(([key]) => text(asset.metadata?.[key]));
  const excerpt =
    source.level === 'report'
      ? source.summary || (row.key === 'clinical' ? text(asset.metadata?.report) : '')
      : '';
  return { id: source.id, level: source.level, date: source.date, metadata, excerpt };
}

function material(out, row, view, assets, familyOnly, t) {
  const levels = categories.filter(([key]) => row[key]);
  const clinical =
    row.key === 'clinical' && Object.values(view.clinical).some(Boolean) ? view.clinical : null;
  const register = {
    levels: levels.map(([level]) => level),
    start: row.start,
    end: row.end,
    date: row.date,
    files: row.files,
  };
  if (row.files)
    out.limits.push(
      t(
        `${row.files} 项仅有文件登记，没有读取文件内容。`,
        `${row.files} file registration(s) only. File contents were not read.`,
      ),
    );
  if (!levels.length && !clinical && !row.sources.length) {
    out.summary =
      familyOnly && row.key === 'clinical'
        ? t('只有家属观察，待补专业资料。', 'Only family observations. Clinical records are missing.')
        : row.plannedAt
          ? t('已预约，尚无采集记录。', 'Scheduled. No collection record yet.')
          : row.plan === 'required'
            ? t('计划采集，资料待补。', 'Planned. Records are missing.')
            : t('本次访视尚无此项资料。', 'No record for this visit.');
    return {
      planned: Boolean(row.plannedAt),
      required: row.plan === 'required',
      familyOnly: row.key === 'clinical' && familyOnly,
    };
  }
  const records = row.sources.map((s) => assetDetails(row, s, assets)).filter(Boolean);
  if (
    !row.verified ||
    (!levels.length && !clinical) ||
    (row.sources.length > row.files && !records.length && !clinical)
  ) {
    out.status = 'pending';
    out.summary =
      !row.available && row.files
        ? t(
            '仅登记了文件，待核对原件与来源。',
            'File registration only. Verify the original and its source.',
          )
        : t('资料待核对，暂不生成检查结果。', 'Review required before reporting findings.');
    return { register, count: row.sources.length };
  }
  out.status = 'ready';
  out.mode = records.length && records.every((a) => a.sample) ? 'sample' : 'summary';
  const hasText = records.some((a) => a.excerpt || a.sample);
  out.summary =
    out.mode === 'sample'
      ? t('演示样例，摘录自预置书面报告。', 'Demo excerpt from the bundled written report.')
      : hasText
        ? t('摘录自已核对的书面报告。', 'Excerpt from a checked written report.')
        : clinical
          ? t('已核对的临床登记摘要。', 'Checked clinical history.')
          : t(
              '仅汇总已核对的资料登记，暂无书面结果。',
              'Checked registration only. No written findings available.',
            );
  out.dates = unique([row.date, ...records.map((a) => a.date)]).sort();
  const span = [row.start || row.date, row.end].filter(Boolean).map(dayTime).join(' – ');
  if (span)
    out.findings.push(
      [t('登记时间', 'Recorded date / time'), span, offsetLabel(row.offsetDays, t)]
        .filter(Boolean)
        .join(' · '),
    );
  else out.limits.push(t('采集日期未记录。', 'Collection date not recorded.'));
  if (levels.length)
    out.findings.push(
      t('已登记', 'Registered') + ' · ' + levels.map(([, cn, en]) => t(cn, en)).join(t('、', ', ')),
    );
  if (clinical) clinicalDetails(out, clinical, t);
  if (clinical || levels.some(([k]) => !row.locked[k]))
    out.sources.push(t('本次访视采集登记', 'Visit collection register'));
  for (const record of records) {
    const [, cn, en] = categories.find(([k]) => k === record.level);
    const label = [t(cn, en) + sourceId(record.id), record.date].filter(Boolean).join(' · ');
    out.sources.push(label);
    const excerpt = record.sample ? t(...record.sample) : record.excerpt;
    if (excerpt) out.findings.push(label + ' · ' + excerpt);
    const details = [];
    record.metadata?.forEach((value, i) => {
      const [key, name] = imagingKinds[row.key].fields[i];
      if (value) details.push(t(name, metadataLabels[key]) + ' ' + value);
    });
    if (details.length) out.findings.push(label + ' · ' + details.join(' · '));
  }
  if (row.key === 'mri')
    out.limits.push(
      t('结构像序列待确认，未按 T1 或 T2 归类。', 'Sequence unconfirmed. Not classified as T1 or T2.'),
    );
  if (row.key !== 'clinical') {
    if (!row.raw) out.limits.push(t('未登记原始数据。', 'No raw data registered.'));
    out.limits.push(
      t('未读取或重新计算原始波形、影像。', 'No original waveforms or scans were read or reanalyzed.'),
    );
  }
  if (row.sources.length > row.files + records.length)
    out.limits.push(t('另有未核实的来源，未纳入摘要。', 'Additional unverified sources excluded.'));
  return { register, clinical, records, excluded: row.sources.length - records.length };
}

export function individualReports(data, patientId, visitId, lang = 'zh') {
  const view = getCollection(data, patientId, visitId);
  if (!view) return [];
  const t = (cn, en) => (lang === 'en' ? en : cn);
  const patient = data.patients.find((p) => p.id === patientId);
  const match = (a) => a.patientId === patientId && a.visitId === visitId;
  const visit = data.imaging.visits.find((v) => v.patientId === patientId && v.id === visitId);
  const assets = (data.imaging.assets || []).filter(match);
  const familyOnly = Boolean(data.dailyCareRecords?.some(match));
  const records = (data.assessments || []).filter(
    (a) => a.patientId === patientId && inReportWindow(a, visit, data.imaging.visits),
  );
  return [...view.rows, { key: 'wear' }].map((row) => {
    const out = blank(row.key, t);
    let inputs = null;
    if (row.key === 'wear') {
      const report = wearableReport(data, patientId, visitId, lang);
      if (report.available) {
        out.title = report.title;
        out.summary = report.summary;
        out.status = 'ready';
        out.mode = 'sample';
        out.findings = report.details;
        out.limits = report.limitations;
        out.dates = report.dates;
        out.sources = [
          t('模拟手环分钟记录', 'Simulated wristband minutes') + ' · ' + report.dates.join(' / '),
        ];
        inputs = report.signature;
      } else if (report.conflict) {
        out.status = 'pending';
        out.summary = report.summary;
      } else inputs = deviceReport(out, data, patient, t);
    } else if (row.qc === 'fail') {
      out.status = 'failed';
      out.summary = t('本项质控未通过，未采用结果。', 'Quality check failed. Findings withheld.');
      out.limits.push(
        t('请核对原件或补交资料后重新检查。', 'Verify or replace the source and repeat the check.'),
      );
    } else if (row.plan === 'skip') {
      out.summary = t('本次访视不适用。', 'Not applicable to this visit.');
      inputs = 'skip';
    } else if (row.key === 'CRS-R' || row.key === 'SECONDs') inputs = scale(out, row, records, t);
    else {
      inputs = material(out, row, view, assets, familyOnly, t);
      // Never attach a preset finding to submitted or edited data.
      if (
        row.presetScan &&
        !row.sources.length &&
        !patient.collection?.[visitId]?.rows?.[row.key] &&
        out.status === 'ready' &&
        simulatedScan[row.key]
      ) {
        out.mode = 'sample';
        out.summary = t(
          '模拟流程已完成 · 质控、预处理、派生结果',
          'Demo workflow complete · QC, preprocessing and output',
        );
        out.findings.push(t(...simulatedScan[row.key]));
        out.limits = [
          t(
            '仅展示预置结果，未读取或计算影像。',
            'Preset output only. No images were read or processed.',
          ),
        ];
        out.sources.push(t('内置模拟序列', 'Built-in simulation') + ' · ' + row.key.toUpperCase());
        inputs.preset = simulatedScan[row.key];
      }
    }
    const versionKey = version([patientId, visitId, visit.date, out.key, out.status, out.mode, inputs]);
    return { ...out, versionKey };
  });
}
