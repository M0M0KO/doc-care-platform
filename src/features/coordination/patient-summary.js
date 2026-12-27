import { scaleArt } from '../../ui/scale-art.js';
import { patientEvents } from '../staff/events.js';
import { appointment, scheduledTime, timelineStamp } from '../staff/schedule.js';
import { lastReadingDay } from '../wearable/stream.js';
import { latestDataCollection } from './patient-content.js';

const day = (value) => timelineStamp(value).slice(0, 10);

export function patientListHeading({ rows, symbol, label }, page, last, { t, h, icon }) {
  const total = t(`共 ${rows.length} 位患者`, `${rows.length} patient${rows.length === 1 ? '' : 's'}`);
  return `<div class="patient-list-head" role="status"><strong>${icon(symbol, 19)}${h(label)}</strong><b>${total}</b>${last > 1 ? `<span class="page-count">${page} / ${last}</span>` : ''}</div>`;
}

export function patientEntry(
  data,
  patient,
  { section, label, editions },
  ui,
  { staff, pick = '', badges, details, actions },
) {
  const { h, t, action, patientOption } = ui;
  const id = patient.id;
  const name = h(patientOption(id));
  const target = staff ? action('patient-name', id) : action('admin-view', 'file:' + id);
  const title = staff ? t('查看', 'Open ') : t('只读查看', 'View ');
  const reports = section === 'report';
  const summary = reports
    ? ui.patientReportSummary(editions.get(id))
    : patientSummary(data, patient, section, ui);
  return `<article class="patient-entry v-line${staff ? ' v-task' : ''}${reports ? ' report-entry' : ''}" data-${staff ? 'staff' : 'admin'}-patient="${h(id)}"${reports ? ` data-report-patient="${h(id)}"` : ''}>
    <div class="patient-identity">
      <div class="v-row">${pick}<button type="button" class="patient-file-name${staff ? '' : ' admin-file-name'}" ${target} aria-label="${name} · ${title}${h(label)}">${name}</button>${badges}</div>
      ${details}
    </div>
    <div class="patient-summary">${summary}</div>
    <div class="patient-actions v-row">${actions}</div>
  </article>`;
}

// Use the visit the file will open. An older scale may have no matching visit.
function recordSummary(data, id, { t }, add) {
  const collection = latestDataCollection(data, id);
  const rows = collection?.rows || [];
  const has = (...keys) => rows.some((r) => keys.includes(r.key));
  if (has('clinical')) add('note', t('病历', 'Clinical notes'));
  if (has('eeg')) add('eeg', 'EEG');
  const mri = has('mri', 't1', 't2', 'diffusion', 'asl', 'other');
  const functional = has('rest', 'task');
  if (mri || functional) add('mri', [mri && 'MRI', functional && 'fMRI'].filter(Boolean).join(' · '));
  if (has('pet')) add('pet', 'PET');
  const legacy = collection ? [] : data.assessments.filter((a) => a.patientId === id);
  for (const type of ['CRS-R', 'SECONDs']) {
    const count = collection
      ? rows.find((r) => r.key === type)?.sources.length
      : legacy.filter((a) => a.type === type).length;
    if (count) add(type, type + (count > 1 ? ' ×' + count : ''));
  }
  const date =
    day(collection?.visitDate) ||
    legacy
      .map((a) => day(a.date))
      .sort()
      .at(-1);
  return date && t('资料日期 ', 'Record date ') + date;
}

export function patientSummary(data, patient, section, ui) {
  const { t, h, pic, label } = ui;
  const { id } = patient;
  const mine = (r) => r.patientId === id;
  const items = [];
  function add(key, text) {
    const image = key === 'CRS-R' || key === 'SECONDs' ? scaleArt(key) : pic(key);
    items.push(`<span>${image}${h(text)}</span>`);
  }
  let meta;
  switch (section) {
    case 'overview': {
      const stage = data.careJourneys?.[id]?.stage;
      const location = ['discharge', 'transfer', 'inpatient'].includes(stage)
        ? ui.stageTitle(stage)
        : label(stage === 'home' ? '居家照护' : patient.setting);
      const age = Number.isInteger(patient.age) ? patient.age + t(' 岁', ' years') : '';
      meta = [label(patient.sex), age, location].filter(Boolean).join(' · ');
      const enrolled = day(patient.enrolled);
      if (enrolled) add('folder', t('建档 ', 'Enrolled ') + enrolled);
      break;
    }
    case 'timeline': {
      const events = patientEvents(data, id, ui);
      const latest = events[0]?.stamp.slice(0, 10);
      meta = t(`${events.length} 条记录`, `${events.length} event${events.length === 1 ? '' : 's'}`);
      if (latest) add('calendar', t('最近记录 ', 'Latest event ') + latest);
      break;
    }
    case 'care': {
      const notes = data.dailyCareRecords.filter(mine);
      const plans = data.personalCarePlans.filter(mine);
      const decisions = patient.careDecisions || [];
      const latest = [...notes, ...plans, ...decisions]
        .map((r) => day(r.date || r.at))
        .sort()
        .at(-1);
      if (latest) meta = t('最近照护日期 ', 'Latest care date ') + latest;
      if (notes.length) add('note', t('照护记录', 'Care notes') + ' ×' + notes.length);
      if (plans.length) add('calendar', t('照护计划', 'Plans') + ' ×' + plans.length);
      if (decisions.length) add('report', t('照护决定', 'Decisions') + ' ×' + decisions.length);
      break;
    }
    case 'followup': {
      const previous = day(patient.lastFollowup) || day(patient.importedFollowupDate);
      const next = scheduledTime(appointment(patient)?.at);
      if (previous) meta = t('上次随访 ', 'Last follow-up ') + previous;
      if (next) add('calendar', ui.planLabel(patient) + ' ' + next);
      if (!next && !previous) {
        const outcomes = data.outcomeRecords.filter(mine);
        if (outcomes.length) add('report', t('结局记录', 'Outcomes') + ' ×' + outcomes.length);
        else add('call', t('随访记录', 'Follow-up history'));
      }
      break;
    }
    case 'data':
      meta = recordSummary(data, id, ui, add);
      break;
    case 'watch': {
      const latest = lastReadingDay(data, patient);
      const device = data.devices.find(mine);
      if (latest) meta = t('最近数据 ', 'Latest readings ') + latest;
      add(
        'watch',
        device ? t('当前手环 ', 'Current band ') + device.id : t('历史数据', 'Past readings'),
      );
      break;
    }
  }
  return (
    (meta ? `<div class="summary-meta">${h(meta)}</div>` : '') +
    (items.length ? `<div class="summary-items">${items.join('')}</div>` : '')
  );
}
