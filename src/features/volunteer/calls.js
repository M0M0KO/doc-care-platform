import { recordRef } from '../../core/records.js';
import { eligible, applyCall, workTime, scheduledTime, validFuture } from '../staff/schedule.js';
import { dialog } from '../../core/dom.js';
import { legacyHooks } from '../../core/hooks.js';
import { state, demoWorkspace } from '../../data/store.js';
import { CareCloud } from '../../services/demo-cloud.js';
import { pic } from '../../ui/illustrations.js';

function createCalls({
  getRole,
  enabled,
  assignedIds,
  currentIssued,
  t,
  h,
  sampleName,
  patientOption,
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
}) {
  const canCall = (id) =>
    getRole() === 'volunteer' &&
    enabled(getRole()) &&
    assignedIds(currentIssued()).includes(id) &&
    eligible(state.patients.find((p) => p.id === id));
  const callResults = [
    ['contacted', 'ok', '已接通', 'Reached'],
    ['unreachable', 'phone', '未接通', 'No answer'],
    ['retry', 'calendar', '约好回拨', 'Call back'],
  ];
  const callKey = 'care.volunteer.calls.v1';
  const demoCalls = () => JSON.parse(sessionStorage.getItem(callKey) || '[]');
  function appendCall(p, r) {
    if (p.records.some((row) => row.callId === r.callId)) return;
    applyCall(p, r);
  }
  function volunteerView() {
    const a = currentIssued(),
      ids = assignedIds(a).filter((id) => eligible(state.patients.find((p) => p.id === id)));
    return `<section class="v-area v-stack"><header class="v-intro">${pic('call')}<div><h1>${t('我的电话随访', 'My follow-up calls')}</h1>
      <p>${h(a.sample ? sampleName(a) : a.alias)} · ${t('已分配', 'Assigned')} ${ids.length} ${t('位患者', 'patients')}</p></div></header>
      ${ids.length ? `<p class="v-note">${t('演示模式下不会拨出电话。请使用虚构内容练习记录随访。', 'Demo only. No calls are placed. Use fictional notes.')}</p>` : ''}
      ${
        ids
          .map((id) => {
            const p = state.patients.find((row) => row.id === id);
            const own = p.records.filter((r) => r.volunteerId === a.id).reverse();
            return `<article class="v-box v-stack"><div class="v-between"><div class="v-stack">
          <h2>${h(patientOption(id))}</h2><p>${p.status === 'done' ? t('本轮随访已完成', 'Follow-up completed') : (p.followUp ? t('计划随访时间', 'Call due') : t('计划随访日期', 'Call due')) + ' · ' + h(scheduledTime(p.followUp?.at || p.due)) + (p.followUp ? t('（北京时间）', ' (UTC+8)') : '')}</p></div>
          <div class="v-row">${btn('phone', t('模拟拨打', 'Simulate call'), action('vol-call', id), 'solid')}
          ${btn('notes', t('记录随访', 'Log call'), action('vol-note', id), 'soft')}</div></div>
          ${own.map((r) => `<div class="v-line"><strong>${h(scheduledTime(r.date) || r.date)} · ${h(t(...callResults.find((x) => x[0] === r.result).slice(2)))}</strong><p>${h(r.notes)}</p>${r.nextContact ? `<p>${t('回拨时间', 'Call back at')} · ${h(scheduledTime(r.nextContact))}</p>` : ''}</div>`).join('')}
        </article>`;
          })
          .join('') ||
        `<p class="v-box">${t('暂未分配患者，请等待管理员安排。', 'No patients assigned yet.')}</p>`
      }</section>`;
  }
  handlers['vol-call'] = (id) => {
    if (!canCall(id)) return;
    modal(
      patientOption(id),
      `<div class="v-stack">${pic('call')}<h2>${t('模拟电话随访', 'Practice call')}</h2>
      <p>${t('您好，我是照护平台的随访志愿者。现在方便接听电话吗？', 'Hello, I’m a volunteer calling from the care platform. Is now a good time to talk?')}</p>
      <p>${t('仅模拟通话，未拨出电话。', 'No actual call is placed.')}</p></div>`,
      '',
      '',
      btn('notes', t('记录随访', 'Log call'), action('vol-note', id), 'solid'),
    );
  };
  handlers['vol-note'] = (id) => {
    if (!canCall(id)) return;
    modal(
      t('记录随访', 'Log call') + ' · ' + patientOption(id),
      `<form id="vol-note" data-ui-form="volNote" data-id="${h(id)}" class="v-stack">
      <h2>${t('通话结果', 'Call result')}</h2>
      <div class="v-choices">${callResults.map(([key, art, cn, en]) => choice('result', key, art, t(cn, en))).join('')}</div>
      ${field(t('随访情况', 'Call notes'), area('notes', '', t('例如，家属希望明天下午再联系。', 'For example, call again tomorrow afternoon.')))}
      <div id="vol-slot" hidden>${field(t('回拨时间（北京时间）', 'Call back at (UTC+8)'), input('nextContact', '', `type="datetime-local" disabled min="${workTime(Date.now() + 60000)}"`))}</div>
      </form>`,
      'vol-note',
      t('保存随访', 'Save call'),
    );
  };
  document.addEventListener('change', (event) => {
    if (!event.target.matches('#vol-note [name="result"]')) return;
    const needsTime = event.target.value !== 'contacted';
    const form = event.target.form;
    form.querySelector('#vol-slot').hidden = !needsTime;
    form.elements.nextContact.disabled = !needsTime;
    form.elements.nextContact.required = needsTime;
  });
  forms.volNote = (f, val) => {
    const id = f.dataset.id,
      result = val('result'),
      item = callResults.find((r) => r[0] === result);
    if (f.id !== 'vol-note' || !canCall(id) || !item) return;
    const a = currentIssued(),
      p = state.patients.find((row) => row.id === id);
    const notes = val('notes').slice(0, 2000);
    const nextContact = result === 'contacted' ? '' : val('nextContact');
    if (result !== 'contacted' && !validFuture(nextContact))
      return error(
        t('请填写未来的回拨时间。', 'Choose a future callback time.'),
        f.elements.nextContact,
      );
    const r = {
      callId: recordRef(),
      volunteerId: a.id,
      patientId: id,
      result,
      notes,
      date: workTime(),
      nextContact,
      operator: a.sample ? sampleName(a) : a.alias,
      text:
        t('志愿者', 'Volunteer') +
        ' ' +
        (a.sample ? sampleName(a) : a.alias) +
        ' · ' +
        t(...item.slice(2)) +
        ' · ' +
        notes,
    };
    if (demoWorkspace && !CareCloud.active)
      sessionStorage.setItem(callKey, JSON.stringify([...demoCalls(), r]));
    appendCall(p, r);
    legacyHooks.save();
    dialog.close();
    legacyHooks.render();
    legacyHooks.toast(t('随访记录已保存', 'Call saved'));
  };
  return { canCall, demoCalls, appendCall, volunteerView };
}
export { createCalls };
