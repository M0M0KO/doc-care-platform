import {
  appointment,
  dueBucket,
  followId,
  scheduledTime,
  timelineStamp,
  workTime,
} from '../staff/schedule.js';
import { volunteerRecord, volunteerReturn, waitingContact } from '../coordination/work.js';
import { state } from '../../data/store.js';
import { pic } from '../../ui/illustrations.js';
import { callReviewTag } from '../guidance/review-call.js';
import { surveyDetails } from './survey.js';
import { callPrompts, guideQuestion } from './guide.js';
import { guideDetails } from './guide-view.js';

export const sections = [
  ['today', 'call', '今日随访', 'Today'],
  ['people', 'folder', '我的患者', 'My patients'],
  ['history', 'notes', '随访记录', 'Call history'],
];

export function focusEntry(target, ui) {
  const entry = [...document.querySelectorAll('.vol-hub [data-vol-target]')].find(
    (el) => el.dataset.volTarget === target,
  );
  if (!entry) return ui.focusMain();
  const group = entry.closest('details');
  if (group) group.open = true;
  entry.focus({ preventScroll: true });
  entry.scrollIntoView({ block: 'center' });
}

// Each render uses the same authorized patients and clock for all three tab counts.
export function renderVolunteer(
  ui,
  { section, who, people, canClaim, canCall, calls, callAction, resultLabel },
) {
  const { h, t, tag, action, btn, icon } = ui;
  const now = workTime();
  const rows = people.map((p) => {
    const held = waitingContact(p);
    const active = !held && canCall(p.id);
    const plan = active ? appointment(p) : null;
    const own = calls(p);
    return {
      p,
      own,
      active,
      claim: canClaim(p),
      awaiting: held && volunteerRecord(held, who),
      corrections: own.filter((r) => r.review?.status === 'returned'),
      // A patient assignment alone does not grant access to appointment times.
      when: active ? dueBucket(plan?.at, now) : '',
      plan,
    };
  });
  const history = rows
    .flatMap(({ p, own }) => own.map((r) => ({ p, r })))
    .sort((a, b) => timelineStamp(b.r.date).localeCompare(timelineStamp(a.r.date)));
  const corrections = history.filter(({ r }) => r.review?.status === 'returned');
  const scheduled = rows
    .filter((row) => row.active)
    .sort((a, b) => Number(!a.plan.at) - Number(!b.plan.at) || a.plan.at.localeCompare(b.plan.at));
  const today = scheduled.filter((row) => row.when !== 'later');
  const upcoming = scheduled.filter((row) => row.when === 'later');
  const available = rows.filter((row) => row.claim);
  const count = {
    today: corrections.length + today.length,
    people: rows.length,
    history: history.length,
  };

  const nextStep = (target, text) =>
    btn('arrow', text, action('vol-section', 'next') + ` data-target="${h(target)}"`, 'soft');
  const editButton = (p, r) =>
    btn(
      'edit',
      t('补充并重交', 'Add details'),
      callAction('vol-note', p.id) + ` data-call="${h(r.callId)}"`,
      'soft',
    );
  function referral(p, r) {
    if (!r.transferId) return '';
    const question = state.serviceRequests.find((x) => x.id === r.transferId && x.patientId === p.id);
    if (!question) return '';
    const progress =
      question.status === '已完成'
        ? t('已办结', 'Resolved')
        : question.history?.length || question.acceptedAt
          ? t('已接手', 'Accepted')
          : t('待接手', 'Awaiting staff');
    return tag(t('转交进度', 'Referral') + ' · ' + progress);
  }
  function record({ p, r }) {
    const review = r.review?.status;
    const returned = review === 'returned';
    const reviewTag =
      review === 'approved'
        ? t('已通过', 'Approved')
        : returned
          ? t('请补充', 'More details needed')
          : t('待审核', 'Awaiting review');
    const progress = referral(p, r);
    return `<article class="v-box v-stack vol-record" tabindex="-1" data-vol-target="history:${h(p.id)}">
      <div class="v-between"><div class="v-row"><h2>${h(p.id)}</h2>${review ? tag(reviewTag, returned ? 'warm' : '') : ''}${progress}</div>
        ${returned ? editButton(p, r) : ''}</div>
      <div class="vol-entry v-stack"><strong>${h(scheduledTime(r.date))} · ${resultLabel(r)}</strong>
      ${r.nextContact ? `<p>${r.result === 'unreachable' ? t('内部重试', 'Internal retry') : t('约好回拨', 'Agreed callback')} · ${h(scheduledTime(r.nextContact))}</p>` : ''}
      ${progress && r.question ? `<p>${t('转交的问题', 'Referred question')} · ${h(r.question)}</p>` : ''}
      ${r.notes ? `<p>${h(r.notes)}</p>` : ''}
      ${surveyDetails(r, ui)}${guideDetails(r, ui)}${callReviewTag(r, ui)}
      ${(r.review?.history || [])
        .filter((x) => ['returned', 'resubmit'].includes(x.status) && (x.note || x.survey || x.answers))
        .map(
          (x) =>
            `<div><p>${x.status === 'returned' ? t('补充要求', 'Please clarify') : t('我的补充', 'My update')} · ${h(scheduledTime(x.at))}${x.note ? ' · ' + h(x.note) : ''}</p>${x.survey ? surveyDetails(r, ui, x.survey) : ''}${x.answers ? guideDetails(r, ui, x.answers) : ''}</div>`,
        )
        .join('')}
      </div></article>`;
  }
  function correction({ p, r }) {
    const note = r.review.history.at(-1)?.note;
    return `<article class="v-stack vol-patient vol-revision" data-vol-patient="${h(p.id)}" tabindex="-1" data-vol-target="fix:${h(p.id)}">
      <div class="v-between"><div class="v-row"><h2>${h(p.id)}</h2>${tag(t('请补充', 'More details needed'), 'warm')}${referral(p, r)}</div>
        ${editButton(p, r)}</div>
      <p>${h(scheduledTime(r.date))} · ${resultLabel(r)}${note ? ' · ' + h(note) : ''}</p>
    </article>`;
  }
  function status({ p, claim, active, awaiting, when }) {
    if (p.status === 'done') return t('本轮随访已完成', 'Follow-up completed');
    if (awaiting) return t('等待审核', 'Under review');
    if (claim) return t('待认领', 'Available to claim');
    if (!active)
      return volunteerReturn(state.taskAssignments[followId(p)])?.ref === who.ref
        ? t('已退回工作人员', 'Returned to staff')
        : t('由其他成员跟进', 'Handled by another team member');
    if (when === 'late') return t('已逾期', 'Overdue');
    if (when === 'today') return t('今天', 'Today');
    if (when === 'later') return t('已安排', 'Scheduled');
    return t('时间待定', 'Time not set');
  }
  function plannedTime(plan) {
    if (!plan?.at) return '';
    const task =
      plan.kind === 'retry'
        ? t('内部重试（家属不可见）', 'Internal retry (hidden from family)')
        : plan.kind === 'callback'
          ? t('预约回拨（家属可见）', 'Agreed callback (visible to family)')
          : t('计划随访', 'Follow-up');
    return `<p class="v-muted">${task} · ${h(scheduledTime(plan.at))}${plan.at.length > 10 ? t('（北京时间）', ' (UTC+8)') : ''}</p>`;
  }
  function patientRow(row, directory = false) {
    const { p, claim, active, plan, corrections, own, awaiting } = row;
    const fix = directory && corrections.length > 0;
    const id = h(p.id);
    const name = fix ? t('请补充', 'More details needed') : status(row);
    const badge =
      claim && !directory ? '' : tag(name, fix || row.when === 'late' ? 'warm' : claim ? 'quiet' : '');
    let controls = '';
    if (fix) {
      controls = nextStep('fix:' + p.id, t('查看补充要求', 'See request'));
    } else if (directory) {
      if (active || claim) controls = nextStep('round:' + p.id, t('查看随访', 'Open call'));
      else if (own.length && (awaiting || p.status === 'done'))
        controls = nextStep('history:' + p.id, t('查看记录', 'View history'));
    } else if (claim) {
      controls = btn(
        'person',
        t('认领本轮', 'Claim this round'),
        callAction('vol-claim', p.id),
        'solid',
      );
    } else if (active) {
      controls = `<div class="v-row vol-round-actions">
        ${btn('phone', t('模拟拨打', 'Simulate call'), callAction('vol-call', p.id), 'soft')}
        ${btn('notes', t('记录随访', 'Log call'), callAction('vol-note', p.id), 'solid')}
        ${btn('staff', t('转交家属问题', 'Refer family question'), callAction('vol-transfer', p.id), 'plain')}
        ${btn('arrow', t('退回任务', 'Return task'), callAction('vol-return', p.id), 'plain')}
      </div>`;
    }
    const prompts = !directory && active ? callPrompts(state, p, who) : [];
    return `<article class="v-stack vol-patient ${directory || claim || row.when === 'later' ? 'v-line' : 'v-box'}" data-vol-patient="${id}" tabindex="-1" data-vol-target="round:${id}">
      <div class="v-between">
        <div class="v-stack vol-identity"><div class="v-row"><h2>${id}</h2>${badge}</div>
        ${plannedTime(plan)}</div>${controls}
      </div>
      ${
        prompts.length
          ? `<details class="vol-call-focus"><summary>${t('本轮重点问题', 'Questions for this call')} · ${prompts.length}</summary>
        <ul>${prompts.map((q) => `<li>${h(guideQuestion(q, t))}</li>`).join('')}</ul></details>`
          : ''
      }
    </article>`;
  }
  function group(key, label, rows, symbol, opened = false) {
    if (!rows.length) return '';
    return `<details class="v-more vol-call-focus vol-group" data-vol-group="${key}" ${opened ? 'open' : ''}>
      <summary>${icon(symbol)}<span>${label}</span>${tag(rows.length)}</summary>
      <div class="v-stack">${rows.map((row) => patientRow(row)).join('')}</div>
    </details>`;
  }
  const nothing = (text) => `<p class="v-box v-muted">${h(text)}</p>`;
  function list() {
    if (!rows.length)
      return nothing(t('暂未分配患者，请等待管理人员安排。', 'No patients assigned yet.'));
    if (section === 'history')
      return history.length
        ? history.map(record).join('')
        : nothing(t('还没有本人的随访记录。', 'No calls recorded yet.'));
    if (section === 'people')
      return `<div class="v-box v-stack vol-directory">${rows.map((row) => patientRow(row, true)).join('')}</div>`;
    const empty = available.length
      ? t('今天暂无待办，可以从下方认领随访。', 'Nothing due today. You can claim a call below.')
      : t('今天暂无待办。', 'Nothing due today.');
    return `
      ${!count.today ? `<p class="v-muted">${empty}</p>` : ''}
      ${corrections.map(correction).join('')}
      ${today.map((row) => patientRow(row)).join('')}
      ${group('upcoming', t('后续预约', 'Upcoming calls'), upcoming, 'calendar')}
      ${group('available', t('可认领的随访', 'Available follow-ups'), available, 'person', !count.today)}
      <p class="v-muted">${t('模拟拨打不会接通真实电话。', 'Simulation only. No real calls are placed.')}</p>`;
  }
  const [, art, zh, en] = sections.find(([id]) => id === section);
  return `<section class="v-area v-stack vol-hub">
    <header class="v-intro">${pic(art)}<div><h1>${t(zh, section === 'today' ? 'Today’s calls' : en)}</h1>
      <p class="v-muted">${h(who.name)} · ${t('仅显示分配给您的患者编号', 'Only your assigned patient IDs')}</p>
    </div></header>
    <nav class="vol-nav" aria-label="${t('随访导航', 'Call navigation')}">${sections
      .map(
        ([key, ic, cn, en]) =>
          `<button type="button" ${action('vol-section', key)} aria-pressed="${key === section}"${key === section ? ' aria-current="page"' : ''}>${pic(ic)}<span>${t(cn, en)}</span><b>${count[key]}</b></button>`,
      )
      .join('')}</nav>
    ${list()}
  </section>`;
}
