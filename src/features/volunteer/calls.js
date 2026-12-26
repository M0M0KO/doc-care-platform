import { callSource, mountVolunteerAI } from './model.js';
import { demoNames } from '../../demo/patients.js';
import { recordRef } from '../../core/records.js';
import {
  eligible,
  applyCall,
  appointment,
  followId,
  workTime,
  dueBucket,
  timelineStamp,
  scheduledTime,
  validFuture,
} from '../staff/schedule.js';
import {
  assignedCaller,
  canClaimVolunteerCall,
  claimVolunteerCall,
  returnVolunteerCall,
  volunteerReturn,
  volunteerRecord,
  waitingContact,
  recordVolunteerCall,
  checkCall,
} from '../coordination/work.js';
import { assignTask } from '../staff/ownership.js';
import { openQuestion } from '../coordination/requests.js';
import { dialog } from '../../core/dom.js';
import { legacyHooks } from '../../core/hooks.js';
import { state, demoWorkspace } from '../../data/store.js';
import { CareCloud } from '../../services/demo-cloud.js';
import { pic } from '../../ui/illustrations.js';
import { mountCallGuide, callReviewFields, callReviewTag } from '../guidance/review-call.js';
import { readSurvey, showQuestions, surveyDetails, surveyForm, validSurvey } from './survey.js';
import { callPrompts, guideQuestion, unanswered } from './guide.js';
import { guideDetails, mountQuestions, readGuide } from './guide-view.js';

export function createCalls(ui) {
  const {
    getRole,
    enabled,
    assignedIds,
    currentIssued,
    volunteerProfile,
    t,
    h,
    btn,
    action,
    handlers,
    modal,
    choice,
    field,
    input,
    error,
    area,
    forms,
    tag,
    icon,
    more,
  } = ui;
  let section = 'today';
  const identity = () =>
    getRole() === 'volunteer' && enabled('volunteer')
      ? { ...volunteerProfile(currentIssued()), id: currentIssued().id }
      : null;
  const patient = (id) => state.patients.find((p) => p.id === id);
  const allowed = (p) => {
    const who = identity();
    return eligible(p) && who?.assigned.includes(p.id) && p.volunteerScope?.[who.ref] !== false;
  };
  const canCall = (id, callId = '') => {
    const p = patient(id);
    if (!allowed(p)) return false;
    if (callId) return calls(p).some((r) => r.callId === callId && r.review?.status === 'returned');
    return assignedCaller(state, p, identity());
  };
  const canClaim = (p) => canClaimVolunteerCall(state, p, identity());
  const calls = (p) => p.records.filter((r) => volunteerRecord(r, identity())).reverse();
  const due = (p) => timelineStamp(p.followUp?.at || p.due);
  const callResults = [
    ['contacted', 'ok', '已接通', 'Reached'],
    ['unreachable', 'phone', '未接通', 'No answer'],
    ['retry', 'calendar', '约好回拨', 'Call back'],
    ['transfer', 'staff', '转交家属问题', 'Refer family question'],
  ];
  const callKey = 'care.volunteer.calls.v1';
  const demoCalls = () => JSON.parse(sessionStorage.getItem(callKey) || '[]');
  function appendCall(p, r) {
    if (p.archivedAt || p.records.some((row) => row.callId === r.callId)) return;
    if (r.review) return;
    applyCall(p, r);
  }
  const sections = [
    ['today', 'phone', '今日随访', 'Today'],
    ['people', 'person', '我的患者', 'My patients'],
    ['history', 'notes', '随访记录', 'Call history'],
  ];
  handlers['vol-section'] = (key) => {
    if (identity() && sections.some((x) => x[0] === key)) {
      section = key;
      legacyHooks.render();
      ui.focusMain();
    }
  };
  const callAction = (name, id) =>
    action(name, id) + ' data-call-action' + (CareCloud.callsReady ? '' : ' disabled');
  window.addEventListener('care-cloud-calls', () => {
    if (!identity()) return;
    for (const button of document.querySelectorAll('[data-call-action]')) {
      button.disabled = !CareCloud.callsReady;
    }
  });
  const resultLabel = (r) =>
    t(
      ...(
        callResults.find((x) => x[0] === (r.transferId ? 'transfer' : r.result)) || callResults[0]
      ).slice(2),
    );
  function item(p, r) {
    const review = r.review?.status,
      returned = review === 'returned';
    const question =
      r.transferId && state.serviceRequests.find((x) => x.id === r.transferId && x.patientId === p.id);
    const transfer =
      question?.status === '已完成'
        ? t('已办结', 'Resolved')
        : question?.history?.length || question?.acceptedAt
          ? t('已接手', 'Accepted')
          : t('待接手', 'Awaiting staff');
    const reviewTag =
      review === 'approved'
        ? t('已通过', 'Approved')
        : returned
          ? t('请补充', 'More details needed')
          : t('待审核', 'Awaiting review');
    return `<div class="vol-entry v-stack"><div class="v-between"><strong>${h(scheduledTime(r.date))} · ${resultLabel(r)}</strong>${review ? tag(reviewTag, review === 'approved' ? '' : 'warm') : ''}</div>
  ${surveyDetails(r, ui)}${guideDetails(r, ui)}${callReviewTag(r, ui)}
  ${r.notes ? `<p>${h(r.notes)}</p>` : ''}
  ${r.nextContact ? `<p>${r.result === 'unreachable' ? t('内部重试', 'Internal retry') : t('约好回拨', 'Agreed callback')} · ${h(scheduledTime(r.nextContact))}</p>` : ''}
  ${question ? `<div class="v-row">${tag(t('转交进度', 'Referral') + ' · ' + transfer)}${h(r.question || '')}</div>` : ''}
  ${(r.review?.history || [])
    .filter((x) => ['returned', 'resubmit'].includes(x.status) && (x.note || x.survey || x.answers))
    .map(
      (x) =>
        `<div><p>${x.status === 'returned' ? t('补充要求', 'Please clarify') : t('我的补充', 'My update')} · ${h(scheduledTime(x.at))}${x.note ? ' · ' + h(x.note) : ''}</p>${x.survey ? surveyDetails(r, ui, x.survey) : ''}${x.answers ? guideDetails(r, ui, x.answers) : ''}</div>`,
    )
    .join('')}
  ${returned && canCall(p.id, r.callId) ? `<div>${btn('edit', t('补充并重交', 'Add details'), callAction('vol-note', p.id) + ` data-call="${h(r.callId)}"`, 'soft')}</div>` : ''}</div>`;
  }
  function card(p) {
    const at = due(p),
      done = p.status === 'done',
      held = waitingContact(p),
      when = dueBucket(at),
      who = identity(),
      claim = canClaim(p),
      mine = calls(p),
      assigned = canCall(p.id),
      active = assigned && !held;
    const returned = volunteerReturn(state.taskAssignments[followId(p)])?.ref === who.ref;
    const status = done
      ? t('本轮随访已完成', 'Follow-up completed')
      : held && volunteerRecord(held, who)
        ? t('等待审核', 'Under review')
        : claim
          ? t('待认领', 'Available to claim')
          : !active
            ? returned
              ? t('已退回工作人员', 'Returned to staff')
              : t('由其他成员跟进', 'Handled by another team member')
            : when === 'late'
              ? t('已逾期', 'Overdue')
              : when === 'today'
                ? t('今天', 'Today')
                : when === 'later'
                  ? t('已安排', 'Scheduled')
                  : t('时间待定', 'Time not set');
    const kind = appointment(p)?.kind;
    const timing =
      kind === 'retry'
        ? t('内部重试（家属不可见）', 'Internal retry (staff and volunteer only)')
        : kind === 'callback'
          ? t('预约回拨（家属可见）', 'Agreed callback (visible to family)')
          : t('计划随访', 'Follow-up');
    const records = mine.filter((r, i) => i === 0 || r.review?.status === 'returned');
    const prompts = active ? callPrompts(state, p, who) : [];
    const buttons = claim
      ? btn('person', t('认领本轮', 'Claim this round'), callAction('vol-claim', p.id), 'solid')
      : active
        ? `<div class="v-row vol-round-actions">
         ${btn('phone', t('模拟拨打', 'Simulate call'), callAction('vol-call', p.id), 'soft')}
         ${btn('notes', t('记录随访', 'Log call'), callAction('vol-note', p.id), 'solid')}
         ${btn('staff', t('转交家属问题', 'Refer family question'), callAction('vol-transfer', p.id), 'plain')}
         ${btn('arrow', t('退回任务', 'Return task'), callAction('vol-return', p.id), 'plain')}
       </div>`
        : '';
    return `<article class="v-box v-stack vol-patient" data-vol-patient="${h(p.id)}">
     <div class="v-between"><div class="v-stack"><div class="v-row"><h2>${h(p.id)}</h2>${tag(status, active && when === 'late' ? 'warm' : '')}</div>
     ${active && at ? `<p>${timing} · ${h(scheduledTime(at))} ${at.length > 10 ? t('（北京时间）', '(UTC+8)') : ''}</p>` : ''}</div>
     ${buttons}</div>
     ${
       prompts.length
         ? `<details class="vol-call-focus"><summary>${t('本轮重点问题', 'Questions for this call')} · ${prompts.length}</summary>
       <ul>${prompts.map((q) => `<li>${h(guideQuestion(q, t))}</li>`).join('')}</ul></details>`
         : ''
     }
     ${records.map((r) => item(p, r)).join('')}</article>`;
  }
  function volunteerView() {
    const who = identity();
    if (!who) return '';
    const people = assignedIds(currentIssued())
      .map(patient)
      .filter(allowed)
      .sort((a, b) => due(a).localeCompare(due(b)));
    const today = people.filter(
      (p) =>
        (canCall(p.id) && p.status !== 'done' && dueBucket(due(p)) !== 'later') ||
        calls(p).some((r) => r.review?.status === 'returned'),
    );
    const next = people.filter((p) => canCall(p.id) && !today.includes(p) && p.status !== 'done');
    const availableRounds = people.filter((p) => canClaim(p) && !today.includes(p));
    const records = people
      .flatMap((p) => calls(p).map((r) => ({ p, r })))
      .sort((a, b) => timelineStamp(b.r.date).localeCompare(timelineStamp(a.r.date)));
    const count = {
      today: today.filter(
        (p) => !waitingContact(p) || calls(p).some((r) => r.review?.status === 'returned'),
      ).length,
      people: people.length,
      history: records.length,
    };
    const claimHint =
      availableRounds.length && section !== 'history'
        ? t('先认领，再随访。', 'Claim a task before calling. ')
        : '';
    const nothing = (text) => `<p class="v-box v-muted">${h(text)}</p>`;
    const list =
      section === 'history'
        ? records
            .map(
              ({ p, r }) => `<article class="v-box v-stack"><h2>${h(p.id)}</h2>${item(p, r)}</article>`,
            )
            .join('') || nothing(t('还没有本人的随访记录。', 'No calls recorded yet.'))
        : section === 'people'
          ? people.map(card).join('')
          : (today.map(card).join('') ||
              (availableRounds.length
                ? ''
                : nothing(t('今天没有待打的电话。', 'No calls due today.')))) +
            (availableRounds.length
              ? `<h2>${t('可认领的随访', 'Available follow-ups')} · ${availableRounds.length}</h2>${availableRounds.map(card).join('')}`
              : '') +
            (next.length
              ? `<h2>${t('后续预约', 'Upcoming calls')}</h2>${next.map(card).join('')}`
              : '') +
            (records.length &&
            !today.includes(records[0].p) &&
            !next.includes(records[0].p) &&
            !availableRounds.includes(records[0].p)
              ? more(
                  t('最近的记录', 'Latest call'),
                  `<b>${h(records[0].p.id)}</b>${item(records[0].p, records[0].r)}`,
                  !today.includes(records[0].p) && !next.includes(records[0].p),
                  'time',
                )
              : '');
    return `<section class="v-area v-stack vol-hub"><header class="v-intro">${pic('call')}<div><h1>${t('我的电话随访', 'My follow-up calls')}</h1><p>${h(who.name)} · ${t('仅显示分配给您的患者编号', 'Only your assigned patient IDs')}</p></div></header>
  <nav class="vol-nav" aria-label="${t('随访导航', 'Call navigation')}">${sections.map(([key, ic, cn, en]) => `<button ${action('vol-section', key)} aria-pressed="${key === section}">${icon(ic)}<span>${t(cn, en)}</span><b>${count[key]}</b></button>`).join('')}</nav>
  ${people.length ? `<p class="v-note">${claimHint}${t('模拟拨打不会接通真实电话。', 'Simulation only. No real calls are placed.')}</p>${list}` : nothing(t('暂未分配患者，请等待管理人员安排。', 'No patients assigned yet.'))}</section>`;
  }

  const available = (id) => canCall(id) && !waitingContact(patient(id)) && CareCloud.callsReady;
  const syncHint = () =>
    t(
      '请先核对同步状态，读取最新分工后再继续。',
      'Check sync status and load the latest assignments first.',
    );
  function finishRound(message) {
    legacyHooks.save();
    if (dialog.open) dialog.close();
    legacyHooks.render();
    legacyHooks.toast(CareCloud.active ? t('正在同步分工…', 'Saving assignment…') : message);
  }
  handlers['vol-claim'] = (id) => {
    if (!CareCloud.callsReady || !claimVolunteerCall(state, patient(id), identity())) return;
    finishRound(t('已认领本轮随访', 'Round claimed'));
  };
  handlers['vol-return'] = (id) => {
    if (!available(id)) return;
    modal(
      t('退回任务', 'Return task') + ' · ' + id,
      `<form class="v-stack" id="vol-return" data-ui-form="volReturn" data-id="${h(id)}" data-round="${h(followId(patient(id)))}">
        <p>${t('退回后由工作人员接手，保留原计划。您不能自行重新认领本轮。', 'Staff will take over. The schedule is kept and you cannot reclaim this round.')}</p>
        ${field(t('退回原因（工作人员可见）', 'Reason for staff'), area('reason', '', '', 'required maxlength="500"'))}
      </form>`,
      'vol-return',
      t('确认退回', 'Confirm return'),
    );
  };
  forms.volReturn = (form, val) => {
    const { id, round } = form.dataset;
    if (form.id !== 'vol-return' || !available(id) || followId(patient(id)) !== round)
      return error(syncHint());
    if (!returnVolunteerCall(state, patient(id), identity(), val('reason'))) {
      return error(t('请填写退回原因。', 'Enter a reason.'), form.elements.reason);
    }
    finishRound(t('已退回工作人员', 'Returned to staff'));
  };
  dialog.addEventListener('close', () => {
    if (!dialog.open) dialog.querySelector('.vol-ai')?.remove();
  });
  function roundActive(id) {
    const who = identity().ref,
      round = followId(patient(id));
    return () =>
      demoNames.has(id) &&
      dialog.open &&
      available(id) &&
      identity()?.ref === who &&
      followId(patient(id)) === round;
  }
  handlers['vol-call'] = async (id) => {
    if (!available(id)) return;
    if (CareCloud.active && !(await CareCloud.verifyCall())) return legacyHooks.toast(syncHint());
    if (!available(id) || dialog.open) return;
    modal(
      id,
      `<div class="v-stack">${pic('call')}<h2>${t('模拟电话随访', 'Practice call')}</h2>
    <p>${t('您好，我是照护平台的随访志愿者。现在方便接听电话吗？', 'Hello, I’m a volunteer calling from the care platform. Is now a good time to talk?')}</p>
    <p>${t('仅模拟通话，未拨出电话。', 'No actual call is placed.')}</p><div id="vol-outline"></div></div>`,
      '',
      '',
      btn('notes', t('记录随访', 'Log call'), callAction('vol-note', id), 'solid'),
    );
    mountVolunteerAI(ui, dialog.querySelector('#vol-outline'), 'outline', roundActive(id), () => {
      const p = patient(id),
        at = due(p);
      const prompts = callPrompts(state, p, identity()).map((q) => guideQuestion(q, t));
      const date = at
        ? t('计划随访（北京时间）', 'Planned follow-up (UTC+8)') + ' · ' + scheduledTime(at)
        : '';
      const fallback = t(
        '询问近期照护安排、需要的帮助和下次方便联系的时间。',
        'Ask about recent care arrangements, support needs and a convenient time to call.',
      );
      return {
        prompts: [date, ...(prompts.length ? prompts : [fallback])].filter(Boolean).slice(0, 10),
      };
    });
  };
  function note(id, callId = '', transfer = false) {
    if (!CareCloud.callsReady || !canCall(id, callId)) return;
    const r =
      callId && calls(patient(id)).find((x) => x.callId === callId && x.review?.status === 'returned');
    if (callId ? !r : !available(id)) return;
    const question = r
      ? `<strong>${h(scheduledTime(r.date))} · ${resultLabel(r)}</strong>
        ${r.notes ? `<p>${h(r.notes)}</p>` : ''}
        <p class="v-note">${t('补充要求', 'Please clarify')} · ${h(r.review.history.at(-1)?.note || '')}</p>
        ${surveyForm(ui, r)}
        ${field(t('补充说明', 'Additional details'), area('addition', '', '', 'maxlength="1000"'))}`
      : `
    <h2>${t('通话结果', 'Call result')}</h2>
    <div class="v-choices v-four">${callResults.map(([key, art, cn, en]) => choice('result', key, art, t(cn, en), key === 'transfer' && transfer ? 'checked required' : 'required')).join('')}</div>
    ${surveyForm(ui)}
    <div id="vol-slot" hidden>${field('<span id="vol-time-label"></span>', input('nextContact', '', `type="datetime-local" disabled min="${workTime(Date.now() + 60000)}"`))}</div>
    <div id="vol-referral" ${transfer ? '' : 'hidden'}>${field(t('转交给工作人员的问题（家属可见）', 'Question for staff (visible to the family)'), area('question', '', '', transfer ? 'required maxlength="1000"' : 'disabled maxlength="1000"'))}</div>
    ${field(t('补充记录（供工作人员审核）', 'Additional notes for staff review'), area('notes', '', '', 'maxlength="2000"'))}`;
    modal(
      t('记录随访', 'Log call') + ' · ' + id,
      `<form id="vol-note" data-ui-form="volNote" data-id="${h(id)}" data-call="${h(callId)}" data-round="${h(followId(patient(id)))}" class="v-stack">${question}</form>`,
      'vol-note',
      r ? t('重新提交', 'Resubmit') : t('提交记录', 'Submit call'),
    );
    const form = dialog.querySelector('#vol-note');
    showQuestions(form, r ? r.result : transfer ? 'transfer' : '');
    mountQuestions(
      form,
      ui,
      r ? r.guide?.prompts || [] : callPrompts(state, patient(id), identity()),
      r,
    );
    mountCallGuide(form, ui, calls(patient(id))[0]);
    if (!r)
      mountVolunteerAI(ui, form, 'callnote', roundActive(id), (scopes) =>
        callSource(form, resultLabel, t, scopes),
      );
  }
  handlers['vol-note'] = (id, b) => note(id, b?.dataset.call);
  handlers['vol-transfer'] = (id) => note(id, '', true);
  document.addEventListener('change', (e) => {
    if (!e.target.matches('#vol-note [name="result"]')) return;
    const f = e.target.form;
    showQuestions(f, e.target.value);
    // An internal retry must never silently become a family-visible appointment.
    f.elements.nextContact.value = '';
    f.querySelector('#vol-time-label').textContent =
      e.target.value === 'unreachable'
        ? t('内部重试时间（北京时间，家属不可见）', 'Internal retry (UTC+8, hidden from family)')
        : t('约好回拨时间（北京时间，家属可见）', 'Agreed callback (UTC+8, visible to family)');
    for (const [field, id, active] of [
      ['nextContact', 'vol-slot', ['unreachable', 'retry'].includes(e.target.value)],
      ['question', 'vol-referral', e.target.value === 'transfer'],
    ]) {
      f.querySelector('#' + id).hidden = !active;
      f.elements[field].disabled = !active;
      f.elements[field].required = active;
    }
  });
  forms.volNote = (form, val) => {
    const { id, call: callId } = form.dataset;
    if (form.id !== 'vol-note' || !canCall(id, callId)) return;
    if (!CareCloud.callsReady || (!callId && form.dataset.round !== followId(patient(id))))
      return error(syncHint());
    const p = patient(id),
      who = identity();
    if (callId) {
      const row = calls(p).find((r) => r.callId === callId);
      const updates = readSurvey(row.result, val);
      const patch = readGuide(form, val)?.answers;
      const answers = patch?.some(Boolean) ? patch : undefined;
      if (
        !checkCall(p, row, who, 'resubmit', val('addition').slice(0, 1000), workTime(), updates, {
          answers,
        })
      )
        return error(t('请补充随访表或填写说明。', 'Update the questionnaire or add a clarification.'));
    } else {
      const key = val('result');
      if (!available(id) || !callResults.some((item) => item[0] === key)) return;
      const refer = key === 'transfer',
        result = refer ? 'contacted' : key;
      const notes = val('notes').slice(0, 2000),
        nextContact = result === 'contacted' ? '' : val('nextContact');
      if (result !== 'contacted' && !validFuture(nextContact))
        return error(
          t('请填写未来的联系时间。', 'Choose a future contact time.'),
          form.elements.nextContact,
        );
      const question = refer ? val('question').slice(0, 1000) : '';
      if (refer && !question)
        return error(t('请输入家属想了解的问题。', 'Enter the question.'), form.elements.question);
      const survey = readSurvey(result, val);
      const guide = result === 'contacted' ? readGuide(form, val) : undefined;
      const referral = callReviewFields(form, val);
      if (!referral) return error(t('请核对行为描述和时间。', 'Check behavior and time.'));
      if (!validSurvey(result, survey))
        return error(t('请检查随访表选项。', 'Please check the answers.'));
      if (
        !survey &&
        !notes &&
        !question &&
        !referral.requestReview &&
        result === 'contacted' &&
        !guide?.answers.some((v) => !unanswered(v))
      )
        return error(
          t('请填写随访表或补充记录。', 'Fill in the questionnaire or add a note.'),
          form.elements.notes,
        );
      const r = {
        callId: recordRef(),
        ...referral,
        volunteerRef: who.ref,
        patientId: id,
        result,
        ...(survey && { survey }),
        ...(guide && { guide }),
        notes,
        date: workTime(),
        nextContact,
        operator: who.name,
        question,
        text: [t('志愿者', 'Volunteer'), who.name, resultLabel({ result }), notes]
          .filter(Boolean)
          .join(' · '),
      };
      if (!recordVolunteerCall(state, p, r, who))
        return error(
          t(
            '本轮问题或分工已更新，请重新打开随访表。',
            'Questions or assignments changed. Reopen the call form.',
          ),
        );
      if (refer) {
        const a = state.taskAssignments[r.taskId];
        const req = openQuestion(state, id, '随访转交的问题', question, {
          origin: 'volunteer',
          callId: r.callId,
        });
        r.transferId = req.id;
        const owner = a?.cover || (a?.staffRef ? { ref: a.staffRef, name: a.operator } : p.coordinator);
        if (owner) assignTask(state, req, owner, who, r.date);
      }
      if (demoWorkspace && !CareCloud.active)
        sessionStorage.setItem(callKey, JSON.stringify([...demoCalls(), r]));
    }
    legacyHooks.save();
    dialog.close();
    legacyHooks.render();
    legacyHooks.toast(t('已提交工作人员审核', 'Sent for review'));
  };
  return { canCall, demoCalls, appendCall, volunteerView };
}
