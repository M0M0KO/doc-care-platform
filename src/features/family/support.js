import { state } from '../../data/store.js';
import { legacyHooks } from '../../core/hooks.js';
import { dialog } from '../../core/dom.js';
import { assignTask, taskOwner } from '../staff/ownership.js';
import { familyAppointment, planCall, scheduledTime, validFuture, workTime } from '../staff/schedule.js';
import { isClosed, openQuestion, requestTitle } from '../coordination/requests.js';
import { waitingContact } from '../coordination/work.js';

export function registerSupport(ui) {
  const {
    h,
    t,
    btn,
    action,
    field,
    input,
    area,
    opt,
    go,
    modal,
    forms,
    handlers,
    tag,
    error,
    signedInStaff,
    staffMembers,
  } = ui;
  const patient = (id) => state.patients.find((p) => p.id === id);
  const family = (id) => ui.role() === 'family' && ui.familyId() === id && state.portal.patientId === id;
  const getRequest = (id) => state.serviceRequests.find((r) => r.id === id);
  const nextSeq = (r) => (r.history?.length || 0) + (r.questions?.length || 0);
  const activePlan = (p) => (p?.followUp && !waitingContact(p) ? familyAppointment(p) : null);
  const pending = (id) =>
    state.serviceRequests.find(
      (r) => r.patientId === id && !isClosed(r) && (r.change || r.preferred) && !r.decision,
    );
  const timeText = (at) => scheduledTime(at) + ' ' + t('（北京时间）', '(UTC+8)');
  const invalidTime = (t) => t('请填写将来的北京时间。', 'Enter a future time in UTC+8.');
  const timeField = (name, label, at = '', required = false) =>
    field(
      label,
      input(
        name,
        at,
        `type="datetime-local" min="${workTime(Date.now() + 60000)}" ${required ? 'required' : ''}`,
      ),
    );
  ui.requestTitle = (r) => requestTitle(r, ui);
  ui.routeRequest = (r) => {
    const owner = patient(r.patientId)?.coordinator;
    if (owner?.ref) assignTask(state, r, owner, { name: t('按档案分配', 'By coordinator') });
  };
  ui.preferredField = (id, value) =>
    pending(id) || activePlan(patient(id))
      ? ''
      : timeField(
          'preferred',
          t(
            '期望回拨时间（选填，北京时间，待工作人员确认）',
            'Preferred callback (optional, UTC+8, subject to confirmation)',
          ),
          value,
        );
  ui.checkPreferred = (id, at) => {
    if (!at) return true;
    if (!validFuture(at) || pending(id)) {
      error(
        pending(id) ? t('已有预约申请，请等待确认。', 'A request is already pending.') : invalidTime(t),
      );
      return false;
    }
    return true;
  };
  ui.requestCallback = (p) =>
    activePlan(p) || pending(p.id)
      ? ''
      : btn(
          'phone',
          t('预约回拨', 'Request a call'),
          action('help-topic', '希望工作人员联系我'),
          'soft',
        );
  ui.familyScheduling = (p, openRequests = 0) => {
    const plan = activePlan(p),
      change = pending(p.id);
    const progress = openRequests
      ? `<div class="v-between callback-progress"><b>${t('还有 ' + openRequests + ' 条求助在处理中', openRequests + ' open requests')}</b>${ui.progressLink()}</div>`
      : '';
    if (!plan && !change) {
      return `<section class="v-box v-stack family-callback">
        <div class="v-between"><h2>${ui.icon('phone')}${t('联系工作人员', 'Contact staff')}</h2>
        ${ui.requestCallback(p)}</div>
        <p class="v-muted">${t('提交问题时，可以选择方便接听的时间。', 'Choose a time for a call when submitting your question.')}</p>
        ${progress}
      </section>`;
    }
    return `<section class="v-box v-stack family-callback"><div class="v-between"><h2>${ui.icon('phone')}${t('预约回拨', 'Callback')}</h2>${change ? tag(t('等待确认', 'Awaiting confirmation'), 'warm') : plan ? tag(t('已确认', 'Confirmed')) : ''}</div>
    ${plan ? `<p>${t('当前安排', 'Scheduled for')} · <strong>${h(timeText(plan.at))}</strong></p>` : ''}
    ${change ? `<p>${t('申请时间', 'Requested time')} · ${h(timeText(change.change?.desired || change.preferred))}</p>${plan ? `<small>${t('工作人员确认前，原预约仍有效。', 'Your current slot stays in place until staff confirm.')}</small>` : ''}` : btn('calendar', t('申请改约', 'Request a change'), action('family-change', p.id), 'soft')}
    ${progress}
   </section>`;
  };
  const finish = (message) => {
    if (dialog.open) dialog.close();
    legacyHooks.save();
    legacyHooks.render();
    legacyHooks.toast(message);
  };
  handlers['family-change'] = (id) => {
    const plan = activePlan(patient(id));
    if (!family(id) || !plan || pending(id)) return;
    modal(
      t('申请改约', 'Request a change'),
      `<form class="v-stack" id="family-change" data-ui-form="changeTime" data-patient="${h(id)}" data-from="${h(plan.at)}" data-task="${h(plan.id)}">
    <p>${t('当前安排', 'Current time')} · ${h(timeText(plan.at))}</p>
    ${timeField('desired', t('期望时间（北京时间）', 'Preferred time (UTC+8)'), '', true)}
    ${field(t('补充说明（选填）', 'Notes (optional)'), area('notes', '', '', 'maxlength="500"'))}
    <small>${t('工作人员确认后，新的回拨时间才会生效。', 'The new time takes effect once confirmed by staff.')}</small>
   </form>`,
      'family-change',
      t('提交改约申请', 'Request change'),
    );
  };
  forms.changeTime = (f, v) => {
    const { patient: id, from, task } = f.dataset,
      plan = activePlan(patient(id)),
      desired = v('desired');
    if (!family(id) || !desired || !ui.checkPreferred(id, desired)) return;
    if (!plan || plan.at !== from || plan.id !== task)
      return error(t('原预约已变动，请刷新后重试。', 'This slot has changed. Refresh and try again.'));
    if (desired === from) return error(t('请另选一个时间。', 'Choose a different time.'));
    ui.routeRequest(
      openQuestion(state, id, '申请调整回拨时间', v('notes'), {
        change: { from, desired, taskId: task },
      }),
    );
    finish(t('已申请改约，等待工作人员确认', 'Request sent for confirmation'));
  };
  handlers['family-question'] = (id) => {
    const r = getRequest(id);
    if (!r || !family(r.patientId)) return;
    modal(
      t('继续追问', 'Ask a follow-up'),
      `<form id="family-question" class="v-stack" data-ui-form="followQuestion" data-id="${h(id)}" data-patient="${h(r.patientId)}">
    <strong>${h(ui.requestTitle(r))}</strong><p>${h(r.history?.at(-1)?.notes || r.notes || '')}</p>
    ${field(t('想继续了解什么？', 'Your follow-up question'), area('question', '', '', 'required maxlength="1000"'))}
   </form>`,
      'family-question',
      t('提交追问', 'Send follow-up'),
    );
  };
  forms.followQuestion = (f, v) => {
    const r = getRequest(f.dataset.id),
      notes = v('question');
    if (!r || !family(r.patientId)) return;
    if (!notes) return error(t('请填写追问内容。', 'Enter your question.'));
    if (isClosed(r)) {
      const next = openQuestion(state, r.patientId, '继续追问', notes, { parentId: r.id });
      ui.routeRequest(next);
    } else {
      (r.questions ??= []).push({ notes, date: workTime(), seq: nextSeq(r) });
      r.needsReply = true;
    }
    finish(t('追问已提交，等候工作人员回复', 'Follow-up sent to staff'));
  };
  ui.publicUpdates = (r) => {
    const parent = r.parentId && getRequest(r.parentId);
    const context =
      parent && parent.patientId === r.patientId
        ? `<p class="v-muted">${t('上次回复', 'Previous reply')} · ${h(parent.history?.at(-1)?.notes || ui.requestTitle(parent))}</p>`
        : '';
    const desired = r.change?.desired || r.preferred;
    const time = desired
      ? `<p>${r.change ? `${t('原预约', 'Original time')} · ${h(scheduledTime(r.change.from))} → ` : ''}${t('申请时间', 'Requested time')} · ${h(timeText(desired))}</p>${r.decision === 'confirmed' ? tag(t('已确认', 'Confirmed') + ' · ' + scheduledTime(r.confirmedAt)) : r.decision === 'declined' ? tag(t('本次未安排，请查看回复', 'Not scheduled. See reply.'), 'warm') : tag(t('等待确认', 'Awaiting confirmation'), 'warm')}`
      : '';
    const more = (r.questions || [])
      .map(
        (x) =>
          `<div class="family-question"><strong>${t('家属追问', 'Follow-up question')}</strong> · <small>${h(scheduledTime(x.date))}</small><p>${h(x.notes)}</p></div>`,
      )
      .join('');
    return context + time + more;
  };
  ui.requestExtras = (r) => {
    const take =
      !isClosed(r) && !r.acceptedAt && !r.history?.length
        ? btn('check', t('确认接手', 'Take request'), action('take-request', r.id), 'soft')
        : '';
    const desired = r.change?.desired || r.preferred;
    return (
      ui.publicUpdates(r) +
      take +
      (!desired || r.decision
        ? ''
        : `<div class="v-stack coord-box">
    ${field(t('回拨安排', 'Schedule callback'), `<select name="decision">${opt('', t('暂不调整，继续沟通', 'Keep discussing'))}${opt('confirmed', t('确认回拨时间', 'Confirm time'))}${opt('declined', t('无法安排，在回复中说明', 'Decline and explain in reply'))}</select>`)}
    ${field(t('确认时间（北京时间）', 'Confirmed time (UTC+8)'), input('confirmAt', desired, 'type="datetime-local"'))}
    <small>${t('选择确认后，回拨时间会同步到随访计划和家属首页。', 'Confirm to update the follow-up plan and family home.')}</small>
    </div>`)
    );
  };
  function take(r, user, now) {
    if (!taskOwner(state.taskAssignments, r.id, staffMembers()).ref)
      assignTask(state, r, user, user, now);
    r.acceptedAt ??= now;
    r.acceptedBy ??= user.name;
  }
  handlers['take-request'] = (id) => {
    const r = getRequest(id),
      user = signedInStaff();
    if (!user || !r || isClosed(r) || r.acceptedAt) return;
    take(r, user, workTime());
    ui.commitWork(t('已接手，等待回复', 'Request accepted'));
  };
  forms.replyRequest = (f, v) => {
    const r = getRequest(f.dataset.id),
      user = signedInStaff(),
      now = workTime(),
      notes = v('notes'),
      status = v('status'),
      decision = v('decision');
    if (!user || !r || isClosed(r) || !status) return;
    if (!notes || !v('operator'))
      return error(t('请填写处理人和给家属的回复。', 'Enter a handler and a reply for the family.'));
    if ((r.change || r.preferred) && !r.decision) {
      if (decision === 'confirmed') {
        const p = patient(r.patientId),
          plan = activePlan(p),
          at = v('confirmAt');
        if (!validFuture(at)) return error(invalidTime(t));
        if (
          r.change ? r.change.from !== plan?.at || r.change.taskId !== plan?.id : plan && plan.at !== at
        )
          return error(
            t(
              '原预约已变动，请核对当前计划后再回复。',
              'The appointment changed. Check the current plan before replying.',
            ),
          );
        const id =
          plan?.at === at
            ? plan.id
            : planCall(p, {
                at,
                kind: 'callback',
                operator: user.name,
                now,
                note: plan?.note || '',
              });
        if (!id)
          return error(
            t(
              '当前无法安排回拨，请先核对患者状态和随访审核。',
              'Check patient eligibility and any pending review before scheduling.',
            ),
          );
        if (!taskOwner(state.taskAssignments, id, staffMembers()).ref)
          assignTask(state, { id, patientId: p.id }, user, user, now);
        r.confirmedAt = at;
        r.decision = decision;
      } else if (decision === 'declined') r.decision = decision;
      else if (status === '已完成')
        return error(t('请先明确回拨安排，再办结求助。', 'Confirm or decline the time before closing.'));
    }
    take(r, user, now);
    r.status = status;
    r.needsReply = false;
    (r.history ??= []).push({
      date: now,
      operator: v('operator'),
      notes,
      status,
      staffRef: user.ref,
      seq: nextSeq(r),
    });
    ui.commitWork(t('已保存回复，家属可查看', 'Reply saved for the family'));
  };
  ui.progressLink = () => btn('chat', t('查看进度', 'Request status'), go('care-help'), 'soft');
}
