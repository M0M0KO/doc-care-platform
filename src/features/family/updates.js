import { timelineStamp, scheduledTime, familyAppointment } from '../staff/schedule.js';
import { waitingContact } from '../coordination/work.js';

// Only publish specifically shared fields. Never pass the original staff record to the inbox.
export function familyUpdates(data, id, t) {
  const p = data.patients.find((p) => p.id === id);
  if (!p) return [];
  const list = [];
  function add(type, ref, when, title, body, route, target, visitId = '') {
    const at = timelineStamp(when);
    if (!ref || !at || !body) return;
    list.push({
      kind: 'update',
      type,
      ref,
      key: JSON.stringify(['shared', type, ref, at]),
      at,
      order: list.length,
      title,
      body,
      route,
      target,
      visitId,
    });
  }
  for (const plan of data.personalCarePlans || [])
    if (plan.patientId === id) {
      for (const r of plan.reviews || []) {
        const caption = [plan.date, r.after?.time, r.after?.title].filter(Boolean).join(' · ');
        add(
          'care',
          r.id,
          r.at,
          r.decision === 'add'
            ? t('新增照护安排', 'New care plan')
            : t('照护安排回复', 'Care plan reply'),
          [caption, r.reply].filter(Boolean).join(' — '),
          'care-home/checklist',
          'plan',
        );
      }
    }
  for (const r of data.dailyCareRecords || []) {
    const review = r.behaviorReview;
    if (r.patientId === id && r.requestReview && review?.status === 'reviewed')
      add(
        'care',
        r.id,
        review.at,
        t('日常观察已复核', 'Observation reviewed'),
        review.reply,
        'care-note/notes',
        'note',
        r.visitId,
      );
  }
  for (const r of p.reportReleases || []) {
    if (r.patientId === id)
      add(
        'results',
        r.visitId + '#' + r.version,
        r.at,
        t('已签发家属简报', 'Reviewed family brief') + ' · ' + r.date + ' · V' + r.version,
        r.brief,
        'my-report',
        'release',
        r.visitId,
      );
  }
  for (const r of p.milestones || []) {
    if (r.patientId && r.patientId !== id) continue;
    add(
      'results',
      r.id,
      r.at,
      t('阶段随访小结', 'Follow-up summary') + ' · ' + r.date,
      r.brief,
      'care-home/journey',
      'milestone',
    );
  }
  for (const r of p.insightReviews || [])
    if (r.patientId === id && r.brief)
      add(
        'care',
        r.id,
        r.at,
        t('工作人员复核说明', 'Care team update'),
        r.brief,
        'care-home/journey',
        'history',
      );
  const a = p.followUp && !waitingContact(p) && familyAppointment(p);
  if (a?.at) {
    const r = (p.records || []).findLast((x) => x.scheduledAt === a.at || x.nextContact === a.at);
    add(
      'messages',
      a.id + '@' + a.at,
      r?.date || p.followUp.updatedAt,
      t('已预约回拨', 'Agreed callback'),
      scheduledTime(a.at) + ' UTC+8',
      'care-home',
      'callback',
    );
  }
  return list.reverse().sort((a, b) => b.at.localeCompare(a.at));
}
