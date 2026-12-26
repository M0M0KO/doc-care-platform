import { recordRef } from '../../core/records.js';
import {
  eligible,
  applyCall,
  workTime,
  dueBucket,
  timelineStamp,
  scheduledTime,
  validFuture,
} from '../staff/schedule.js';
import {
  assignedCaller,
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
  const allowed = (p) => eligible(p) && identity()?.assigned.includes(p.id);
  const canCall = (id, callId = '') => {
    const p = patient(id);
    if (!allowed(p)) return false;
    if (callId) return calls(p).some((r) => r.callId === callId && r.review?.status === 'returned');
    return assignedCaller(state, p, identity());
  };
  const calls = (p) => p.records.filter((r) => volunteerRecord(r, identity())).reverse();
  const due = (p) => timelineStamp(p.followUp?.at || p.due);
  const callResults = [
    ['contacted', 'ok', '已接通', 'Reached'],
    ['unreachable', 'phone', '未接通', 'No answer'],
    ['retry', 'calendar', '约好回拨', 'Call back'],
    ['transfer', 'staff', '转交工作人员', 'Refer to staff'],
  ];
  const callKey = 'care.volunteer.calls.v1';
  const demoCalls = () => JSON.parse(sessionStorage.getItem(callKey) || '[]');
  function appendCall(p, r) {
    if (p.records.some((row) => row.callId === r.callId)) return;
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
  ${r.notes ? `<p>${h(r.notes)}</p>` : ''}
  ${r.nextContact ? `<p>${t('回拨时间', 'Call back at')} · ${h(scheduledTime(r.nextContact))}</p>` : ''}
  ${question ? `<div class="v-row">${tag(t('转交进度', 'Referral') + ' · ' + transfer)}${h(r.question || '')}</div>` : ''}
  ${(r.review?.history || [])
    .filter((x) => x.status !== 'approved' && x.note)
    .map(
      (x) =>
        `<p>${x.status === 'returned' ? t('补充要求', 'Please clarify') : t('我的补充', 'My update')} · ${h(x.note)}</p>`,
    )
    .join('')}
  ${returned && canCall(p.id, r.callId) ? `<div>${btn('edit', t('补充并重交', 'Add details'), action('vol-note', p.id) + ` data-call="${h(r.callId)}"`, 'soft')}</div>` : ''}</div>`;
  }
  function card(p) {
    const at = due(p),
      done = p.status === 'done',
      held = waitingContact(p),
      mine = calls(p);
    const when = dueBucket(at);
    const other = !done && !canCall(p.id);
    const status = other
      ? t('由其他成员跟进', 'Handled by another team member')
      : held
        ? t('等待审核', 'Under review')
        : done
          ? t('本轮随访已完成', 'Follow-up completed')
          : when === 'late'
            ? t('已逾期', 'Overdue')
            : when === 'today'
              ? t('今天', 'Today')
              : when === 'later'
                ? t('已预约', 'Scheduled')
                : t('时间待定', 'Time not set');
    const actions = !other && !held && !done;
    const records = mine.filter((r, i) => i === 0 || r.review?.status === 'returned');
    return `<article class="v-box v-stack vol-patient" data-vol-patient="${h(p.id)}">
     <div class="v-between"><div class="v-stack"><div class="v-row"><h2>${h(p.id)}</h2>${tag(status, actions && when === 'late' ? 'warm' : '')}</div>
     ${actions && at ? `<p>${p.followUp?.kind === 'callback' ? t('预约回拨', 'Call back') : t('计划随访', 'Follow-up')} · ${h(scheduledTime(at))} ${at.length > 10 ? t('（北京时间）', '(UTC+8)') : ''}</p>` : ''}</div>
     ${actions ? `<div class="v-row">${btn('phone', t('模拟拨打', 'Simulate call'), action('vol-call', p.id), 'soft')}${btn('notes', t('记录随访', 'Log call'), action('vol-note', p.id), 'solid')}${btn('staff', t('转交工作人员', 'Refer to staff'), action('vol-transfer', p.id), 'plain')}</div>` : ''}</div>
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
          : (today.map(card).join('') || nothing(t('今天没有待打的电话。', 'No calls due today.'))) +
            (next.length
              ? `<h2>${t('后续预约', 'Upcoming calls')}</h2>${next.map(card).join('')}`
              : '') +
            (records.length && !today.includes(records[0].p) && !next.includes(records[0].p)
              ? more(
                  t('最近的记录', 'Latest call'),
                  `<b>${h(records[0].p.id)}</b>${item(records[0].p, records[0].r)}`,
                  !today.includes(records[0].p) && !next.includes(records[0].p),
                  'time',
                )
              : '');
    return `<section class="v-area v-stack vol-hub"><header class="v-intro">${pic('call')}<div><h1>${t('我的电话随访', 'My follow-up calls')}</h1><p>${h(who.name)} · ${t('仅显示分配给您的患者编号', 'Only your assigned patient IDs')}</p></div></header>
  <nav class="vol-nav" aria-label="${t('随访导航', 'Call navigation')}">${sections.map(([key, ic, cn, en]) => `<button ${action('vol-section', key)} aria-pressed="${key === section}">${icon(ic)}<span>${t(cn, en)}</span><b>${count[key]}</b></button>`).join('')}</nav>
  ${people.length ? `<p class="v-note">${t('演示模式下不会拨出电话。仅记录虚构情况，报告和专业问题请转交工作人员。', 'No real calls. Use fictional notes and refer professional questions to staff.')}</p>${list}` : nothing(t('暂未分配患者，请等待管理人员安排。', 'No patients assigned yet.'))}</section>`;
  }

  const available = (id) => canCall(id) && !waitingContact(patient(id)) && patient(id).status !== 'done';
  handlers['vol-call'] = (id) => {
    if (!available(id)) return;
    modal(
      id,
      `<div class="v-stack">${pic('call')}<h2>${t('模拟电话随访', 'Practice call')}</h2>
    <p>${t('您好，我是照护平台的随访志愿者。现在方便接听电话吗？', 'Hello, I’m a volunteer calling from the care platform. Is now a good time to talk?')}</p>
    <p>${t('仅模拟通话，未拨出电话。', 'No actual call is placed.')}</p></div>`,
      '',
      '',
      btn('notes', t('记录随访', 'Log call'), action('vol-note', id), 'solid'),
    );
  };
  function note(id, callId = '', transfer = false) {
    if (!canCall(id, callId)) return;
    const r =
      callId && calls(patient(id)).find((x) => x.callId === callId && x.review?.status === 'returned');
    if (callId ? !r : !available(id)) return;
    const question = r
      ? `<p>${h(r.notes)}</p><p>${h(r.review.history.at(-1).note)}</p>${field(t('补充说明', 'Additional details'), area('addition', '', '', 'required maxlength="1000"'))}`
      : `
    <h2>${t('通话结果', 'Call result')}</h2>
    <div class="v-choices v-four">${callResults.map(([key, art, cn, en]) => choice('result', key, art, t(cn, en), key === 'transfer' && transfer ? 'checked required' : 'required')).join('')}</div>
    ${field(t('随访记录（供工作人员审核）', 'Call notes for staff review'), area('notes', '', '', 'maxlength="2000"'))}
    <div id="vol-slot" hidden>${field(t('回拨时间（北京时间）', 'Call back at (UTC+8)'), input('nextContact', '', `type="datetime-local" disabled min="${workTime(Date.now() + 60000)}"`))}</div>
    <div id="vol-referral" ${transfer ? '' : 'hidden'}>${field(t('家属的问题（家属可见）', 'Question visible to the family'), area('question', '', '', transfer ? 'required maxlength="1000"' : 'disabled maxlength="1000"'))}</div>`;
    modal(
      t('记录随访', 'Log call') + ' · ' + id,
      `<form id="vol-note" data-ui-form="volNote" data-id="${h(id)}" data-call="${h(callId)}" class="v-stack">${question}</form>`,
      'vol-note',
      r ? t('重新提交', 'Resubmit') : t('提交记录', 'Submit call'),
    );
  }
  handlers['vol-note'] = (id, b) => note(id, b?.dataset.call);
  handlers['vol-transfer'] = (id) => note(id, '', true);
  document.addEventListener('change', (e) => {
    if (!e.target.matches('#vol-note [name="result"]')) return;
    const f = e.target.form;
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
    const p = patient(id),
      who = identity();
    if (callId) {
      const row = calls(p).find((r) => r.callId === callId);
      if (!checkCall(p, row, who, 'resubmit', val('addition').slice(0, 1000)))
        return error(t('请填写补充说明。', 'Add a clarification.'));
    } else {
      const key = val('result');
      if (!available(id) || !callResults.some((item) => item[0] === key)) return;
      const refer = key === 'transfer',
        result = refer ? 'contacted' : key;
      const notes = val('notes').slice(0, 2000),
        nextContact = result === 'contacted' ? '' : val('nextContact');
      if (result !== 'contacted' && !validFuture(nextContact))
        return error(
          t('请填写未来的回拨时间。', 'Choose a future callback time.'),
          form.elements.nextContact,
        );
      const question = refer ? val('question').slice(0, 1000) : '';
      if (refer && !question)
        return error(t('请输入家属想了解的问题。', 'Enter the question.'), form.elements.question);
      if (!notes && !question && result === 'contacted')
        return error(t('请填写通话记录。', 'Enter call notes.'), form.elements.notes);
      const r = {
        callId: recordRef(),
        volunteerRef: who.ref,
        patientId: id,
        result,
        notes,
        date: workTime(),
        nextContact,
        operator: who.name,
        question,
        text:
          t('志愿者', 'Volunteer') + ' · ' + who.name + ' · ' + resultLabel({ result }) + ' · ' + notes,
      };
      if (!recordVolunteerCall(state, p, r, who)) return;
      if (refer) {
        const a = state.taskAssignments[r.taskId];
        const req = openQuestion(state, id, '随访转交的问题', question, {
          origin: 'volunteer',
          callId: r.callId,
        });
        r.transferId = req.id;
        const owner = a?.staffRef ? { ref: a.staffRef, name: a.operator } : p.coordinator;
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
