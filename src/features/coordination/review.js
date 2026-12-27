import { state } from '../../data/store.js';
import { staffTasks } from '../../legacy/staff.js';
import { scheduledTime } from '../staff/schedule.js';
import { checkCall, isOpenReview, reviewKey, volunteerTasks, waitingContact } from './work.js';
import { legacyHooks } from '../../core/hooks.js';
import { taskDeadline, waitLines } from './overdue.js';
import { callReviewSummary } from '../guidance/review-call.js';
import { surveyDetails, surveyText } from '../volunteer/survey.js';
import { guideText } from '../volunteer/guide.js';
import { guideDetails } from '../volunteer/guide-view.js';

export function registerReviews(ui) {
  const {
    action,
    field,
    h,
    t,
    btn,
    tag,
    area,
    modal,
    opt,
    forms,
    handlers,
    signedInStaff,
    patientOption,
    error,
  } = ui;
  const record = (task) =>
    state.patients.find((p) => p.id === task.patientId)?.records.find((r) => r.callId === task.callId);
  const open = (id) => staffTasks().find((r) => r.id === id && r.callId);
  function model(task) {
    const r = record(task);
    return {
      title:
        r.review.status === 'returned'
          ? t('待志愿者补充', 'Awaiting clarification')
          : t('审核志愿者随访', 'Review volunteer call'),
      why: [
        r.operator,
        scheduledTime(r.date),
        r.transferId
          ? t('已转交问题', 'Referred question')
          : r.result === 'contacted'
            ? t('已接通', 'Reached')
            : r.result === 'unreachable'
              ? t('未接通', 'No answer')
              : t('约好回拨', 'Agreed callback'),
        r.notes || surveyText(r, t) || guideText(r, t),
      ]
        .filter(Boolean)
        .join(' · '),
      art: 'call',
      do: 'read-volunteer',
      id: task.id,
    };
  }
  function reviewLink() {
    const n = volunteerTasks(state).length;
    if (!n) return '';
    return btn(
      'notes',
      t('志愿者审核', 'Call reviews') + ' (' + n + ')',
      action('review-inbox'),
      'soft',
    );
  }
  handlers['review-inbox'] = () => {
    if (!signedInStaff()) return;
    ui.openReviews();
  };
  handlers['read-volunteer'] = (id) => {
    const task = open(id);
    if (!task || !ui.staff()) return;
    const r = record(task),
      who = state.patients.find((p) => p.id === task.patientId);
    const request = state.serviceRequests.find(
      (x) => x.id === r.transferId && x.patientId === task.patientId,
    );
    const ro = !signedInStaff();
    const canReturn =
      ui.volunteers().some((x) => x.ref === r.volunteerRef && x.assigned.includes(who.id)) &&
      r.review.status !== 'returned';
    modal(
      patientOption(who.id) + ' · ' + t('志愿者审核', 'Call review'),
      `<form id="call-check" class="v-stack" data-ui-form="reviewCall" data-id="${h(id)}" data-call="${h(r.callId)}">
    <div class="v-between"><b>${h(r.operator)} · ${h(scheduledTime(r.date))}</b>${tag(r.result === 'contacted' ? t('已接通', 'Reached') : r.result === 'retry' ? t('约好回拨', 'Callback') : t('未接通', 'No answer'))}</div>
    ${waitLines(taskDeadline(task, state), t)}
    ${callReviewSummary(r, ui)}${r.survey ? `<section><b>${t('原始随访表', 'Original answers')}</b>${surveyDetails(r, ui)}</section>` : ''}
    ${r.guide ? `<small>${t('审核通过后，回答会补充到仍待核实的原记录。家属已读、照护结论和手环核实结果仍需分别确认。', 'Approval adds answers to the corresponding open records. Family read receipts, care decisions and wristband resolution stay separate.')}</small>` : ''}
    <p>${h(r.notes || t('没有补充记录', 'No further notes'))}</p>
    ${r.nextContact ? `<p>${r.result === 'unreachable' ? t('内部重试（家属不可见）', 'Internal retry (hidden from family)') : t('通话时约定回拨', 'Callback booked during this call')} · ${h(scheduledTime(r.nextContact))}</p>` : ''}
    ${request ? `<section class="v-note"><b>${t('家属问题需单独回复', 'Reply separately to the family')}</b><p>${h(request.notes)}</p>${request.status !== '已完成' ? btn('chat', t('处理问题', 'View request'), action('service', request.id), 'soft') : tag(t('已办结', 'Resolved'))}</section>` : ''}
    ${r.review.history.map((x) => `<section><b>${x.status === 'returned' ? t('退回说明', 'Clarification requested') : t('志愿者补充', 'Volunteer update')}</b> · ${h(scheduledTime(x.at))} · ${h(x.by)}${x.survey ? surveyDetails(r, ui, x.survey) : ''}${x.answers ? guideDetails(r, ui, x.answers) : ''}${x.note ? `<p>${h(x.note)}</p>` : ''}</section>`).join('')}
    ${r.review.status === 'returned' ? `<p class="v-note">${t('已退回补充。请核实记录后再通过。', 'Returned for clarification. Check the record before approval.')}</p>` : ''}
    ${field(t('审核结果', 'Decision'), `<select name="decision" required>${opt('', t('请选择', 'Choose'))}${opt('approved', t('审核通过', 'Approve'))}${canReturn ? opt('returned', t('退回补充', 'Return for clarification')) : ''}</select>`)}
    ${field(t('审核说明（退回时必填，志愿者可见）', 'Reason (required and shared with volunteer when returning)'), area('reason', '', '', 'maxlength="500"'))}
    <small>${r.result === 'contacted' ? t('审核通过后，本轮电话随访将办结。转交的问题仍需工作人员回复。', 'Approval closes this call. Referred questions stay open until answered.') : t('审核此记录不会取消已安排的下次联系。', 'Reviewing this note keeps the next call scheduled.')}</small>
   </form>`,
      ro ? '' : 'call-check',
      t('保存审核', 'Save review'),
    );
  };
  forms.reviewCall = (form, val) => {
    const user = signedInStaff(),
      task = open(form.dataset.id);
    if (!user || !task || form.id !== 'call-check') return;
    const r = record(task),
      p = state.patients.find((p) => p.id === task.patientId);
    const key = val('decision');
    if (r.callId !== form.dataset.call || !['approved', 'returned'].includes(key)) return;
    if (
      key === 'returned' &&
      !ui.volunteers().some((x) => x.ref === r.volunteerRef && x.assigned.includes(p.id))
    )
      return error(
        t(
          '当前志愿者已不在分配范围，请由工作人员核实。',
          'The volunteer no longer has access. Review with staff.',
        ),
      );
    if (!checkCall(p, r, user, key, val('reason').slice(0, 500), undefined, undefined, { data: state }))
      return error(
        t('请填写退回说明，或检查是否已处理。', 'Enter the reason or check the current status.'),
        form.elements.reason,
      );
    ui.commitWork(
      key === 'approved'
        ? t('已审核通过', 'Approved')
        : t('已退回志愿者补充', 'Sent back to the volunteer'),
    );
    if (key === 'approved' && r.result === 'contacted') ui.offerPhaseReview?.(p, r);
  };
  function hold(p) {
    const r = waitingContact(p);
    if (!r) return false;
    legacyHooks.toast(t('请先审核本轮志愿者随访。', 'Review the volunteer call first.'));
    return true;
  }
  ui.reviewSummary = (p) => {
    const r = !p.archivedAt && p.records?.findLast(isOpenReview);
    return r
      ? `<div class="v-note v-between"><b>${t('志愿者随访待审核', 'Volunteer review pending')}</b>${btn('notes', t('查看记录', 'Review call'), action('read-volunteer', reviewKey(r)), 'soft')}</div>`
      : '';
  };
  Object.assign(ui, { waitingContact, reviewLink, reviewModel: model, held: hold });
}
