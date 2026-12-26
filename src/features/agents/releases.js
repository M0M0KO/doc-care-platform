import { individualReports } from './individual.js';
import { workTime } from '../staff/schedule.js';
import { onLeave } from '../coordination/admin-ops.js';

export function signedReports(patient, visitId) {
  return (patient.reportReleases || []).filter(
    (x) => x.patientId === patient.id && x.visitId === visitId,
  );
}

export function contrast(rows, previous) {
  if (!previous) return [];
  const changes = rows.flatMap((r) => {
    const before = previous.find((p) => p.key === r.key);
    if (before?.versionKey === r.versionKey) return [];
    return [{ before, after: r }];
  });
  // A previous local result may no longer apply to this visit or method.
  for (const before of previous) {
    if (before.mode === 'computed' && !rows.some((r) => r.key === before.key)) {
      const after = {
        key: before.key,
        title: before.title,
        status: 'missing',
        summary: '—',
        findings: [],
        limits: [],
      };
      changes.push({ before, after });
    }
  }
  return changes;
}

// Rebuild when opening a view and again at sign-off. Released versions are bilingual snapshots.
export function compose(data, patientId, visitId, lang = 'zh') {
  const patient = data.patients.find((p) => p.id === patientId);
  const visit = data.imaging.visits.find((v) => v.id === visitId && v.patientId === patientId);
  if (!visit || !patient) return null;
  const history = signedReports(patient, visitId),
    latest = history.at(-1);
  const rows = individualReports(data, patientId, visitId, lang, { includeSnapshot: false });
  const ready = rows.filter((x) => x.status === 'ready');
  const changes = contrast(rows, latest?.reports[lang]);
  const current = !!latest && !changes.length;
  const version = history.length + (current ? 0 : 1);
  const token = JSON.stringify([
    patientId,
    visitId,
    visit.date,
    history.length,
    rows.map((r) => [r.key, r.versionKey]),
  ]);
  return { rows, ready, changes, history, latest, current, version, token, date: visit.date };
}

export function signReport(data, patientId, visitId, actor, submission) {
  const draft = compose(data, patientId, visitId);
  const patient = data.patients.find((p) => p.id === patientId);
  if (!actor?.ref || !draft || patient.archivedAt || onLeave(data, actor.ref)) return 'access';
  if (submission.token !== draft.token || draft.current || !draft.ready.length) return 'outdated';
  const { physician, brief, professional = '', confirmed } = submission;
  if (
    confirmed !== true ||
    !physician?.trim() ||
    !brief?.trim() ||
    physician.length > 60 ||
    brief.length > 600 ||
    typeof professional !== 'string' ||
    professional.length > 12000
  )
    return 'review';
  const entry = {
    patientId,
    visitId,
    version: draft.version,
    date: draft.date,
    at: workTime(),
    by: actor.ref,
    physician: physician.trim(),
    brief: brief.trim(),
    // The reviewed professional note is separate from the explicitly shared brief.
    ...(professional.trim() && { professional: professional.trim() }),
    reports: {
      zh: draft.rows,
      en: individualReports(data, patientId, visitId, 'en', { includeSnapshot: false }),
    },
  };
  (patient.reportReleases ??= []).push(entry);
  return '';
}

export function synthesis(rows, lang) {
  const t = (zh, en) => (lang === 'zh' ? zh : en);
  const ready = rows.filter((r) => r.status === 'ready');
  const dates = [...new Set(ready.filter((r) => r.key !== 'wear').flatMap((r) => r.dates))].sort();
  const behavior = ready.filter((x) => ['CRS-R', 'SECONDs'].includes(x.key));
  const hold = rows.filter((x) => ['pending', 'failed'].includes(x.status));
  const days = dates.length ? (Date.parse(dates.at(-1)) - Date.parse(dates[0])) / 86400000 : 0;
  const notes = [
    ready.length
      ? t('已纳入', 'Included') + ' · ' + ready.map((x) => x.title).join(t('、', ', '))
      : t('尚无可汇总的已核对资料。', 'No checked records available.'),
  ];
  if (days > 0)
    notes.push(
      t(
        `资料跨越 ${days} 天（${dates[0]} 至 ${dates.at(-1)}），请结合各自采集时间核对，不能视为同一时刻的表现。`,
        `Sources span ${days} days (${dates[0]} to ${dates.at(-1)}). Compare the collection times before interpreting them together.`,
      ),
    );
  else if (dates.length) notes.push(t('资料日期', 'Source date') + ' · ' + dates[0]);
  for (const r of behavior) notes.push(r.title + ' · ' + r.summary);
  for (const r of ready.filter((r) => r.mode === 'computed')) notes.push(r.title + ' · ' + r.summary);
  if (hold.length)
    notes.push(
      t('待核对或质控未通过，未纳入', 'Withheld pending review or quality checks') +
        ' · ' +
        hold.map((x) => x.title).join(t('、', ', ')),
    );
  if (ready.some((r) => r.key === 'wear'))
    notes.push(
      t('手环记录请按其独立时间范围阅读。', 'Check the wristband report for its own time window.'),
    );
  return notes;
}
