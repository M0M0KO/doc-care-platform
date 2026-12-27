import { demoWorkspace, state } from '../../data/store.js';
import { includesFunctionalMRI } from './inputs.js';
import { scaleArt } from '../../ui/scale-art.js';
import { timelineStamp } from '../staff/schedule.js';

// Reports are appended in save order. A visit without a report must not eclipse a saved one.
export function patientReportEditions(data) {
  const visits = new Map(data.imaging.visits.map((v) => [v.id, v.patientId]));
  const editions = new Map();
  for (const report of data.informationReports) {
    if (!visits.has(report.visitId) || visits.get(report.visitId) !== report.patientId) continue;
    if (!editions.has(report.patientId)) editions.set(report.patientId, []);
    editions.get(report.patientId).push(report);
  }
  return editions;
}

const generatedDay = (report) =>
  (timelineStamp(report.generatedAt) || timelineStamp(report.generatedDate)).slice(0, 10);

export function registerAdminLibrary(ui) {
  const { t, h, pic, tag } = ui;
  ui.patientReportEditions = () => patientReportEditions(state);

  // Use only the saved version. Later uploads may belong to another visit.
  function contents(report) {
    const sources = report.sources || [];
    const scales = report.assessmentSnapshot || [];
    const items = [];
    const add = (art, label) => items.push(`<span>${art}${h(label)}</span>`);
    if (sources.some((s) => s.group === 'clinical' && s.title !== '家属日常照护记录'))
      add(pic('note'), t('病历', 'Clinical notes'));
    for (const key of ['eeg', 'mri', 'pet']) {
      if (!sources.some((s) => s.group === key)) continue;
      const label =
        key === 'mri' && includesFunctionalMRI(report, demoWorkspace) ? 'MRI · fMRI' : key.toUpperCase();
      add(pic(key), label);
    }
    for (const type of ['CRS-R', 'SECONDs']) {
      const count = scales.filter((a) => a.type === type).length;
      if (count) add(scaleArt(type), type + (count > 1 ? ' ×' + count : ''));
    }
    if (sources.some((s) => s.title === '家属日常照护记录'))
      add(pic('calendar'), t('照护记录', 'Care notes'));
    if (report.outcomeSnapshot?.length) add(pic('call'), t('随访', 'Follow-up'));
    return items.join('') || t('未列明资料类型', 'No source types listed');
  }

  ui.patientReportSummary = (editions) => {
    const report = editions.at(-1);
    const day = generatedDay(report);
    const count = editions.length;
    const generated = day ? t('生成 ', 'Generated ') + day : '';
    const reference =
      report.referenceDate && report.referenceDate !== day
        ? t('资料日期 ', 'Record date ') + report.referenceDate
        : '';
    const historyLabel =
      count > 1
        ? t(`历史报告 ${count - 1} 份`, `${count - 1} earlier report${count === 2 ? '' : 's'}`)
        : '';
    return `<div class="summary-meta report-dates">
        ${tag(t(`第 ${report.version} 版`, `Version ${report.version}`))}
        ${[generated, reference, historyLabel]
          .filter(Boolean)
          .map((item) => `<span>${h(item)}</span>`)
          .join('')}
      </div>
      <div class="summary-items report-contents" role="group" aria-label="${t('报告收录的资料', 'Included in this report')}">${contents(report)}</div>`;
  };
}
