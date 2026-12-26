import { eligible, scheduledTime, workTime } from '../staff/schedule.js';
import { dialog } from '../../core/dom.js';
import { legacyHooks } from '../../core/hooks.js';
import { state } from '../../data/store.js';
import { activeCareAlerts } from '../../legacy/care.js';
import { updatePatientInformationReport } from '../../legacy/professional.js';
import { assessmentVisit } from '../assessments/visits.js';
import { inReportWindow } from '../reports/inputs.js';

function registerForms(ui) {
  const {
    person,
    pid,
    select,
    h,
    t,
    staff,
    ctx,
    handlers,
    pic,
    opt,
    field,
    input,
    area,
    date,
    tick,
    modal,
    choice,
    more,
    hint,
    label,
    options,
    settings,
  } = ui;
  const note = (cn, en) => field(t(cn, en), area('notes', '', '', 'required maxlength="1000"'));
  const setting = (p) =>
    field(
      t('照护地点', 'Care location'),
      `<select name="setting">${options(settings, settings.includes(p.setting) ? p.setting : settings.at(-1))}</select>`,
    );
  const statusCheck = (text) => hint(t(text, 'Record the outcome after the call.'));
  legacyHooks.showFollowup = (id) => handlers.follow(id);
  handlers.follow = (id) => {
    const p = state.patients.find((p) => p.id === id);
    if (!staff() || !eligible(p) || ui.held(p) || ui.delegatedCall(p)) return;
    modal(
      `${staff() ? ui.patientOption(id) : id} · ${t('电话随访', 'Follow-up')}`,
      `<form id="followup-form" data-ui-form="staffFollow" data-id="${h(id)}" class="v-stack">
      ${p.followUp ? `<p class="v-note">${ui.planLabel(p)} · ${h(scheduledTime(p.followUp.at))} ${h(p.followUp.note || '')}</p>` : ''}
      <h2>${t('电话结果如何？', 'What happened on the call?')}</h2>
      <div class="v-choices v-four">${[
        ['contacted', 'ok', '已核对', 'Checked'],
        ['incomplete', 'folder', '待补资料', 'Need records'],
        ['unreachable', 'phone', '未接通', 'No answer'],
        ['retry', 'calendar', '已约好回拨', 'Agreed callback'],
      ]
        .map(([value, art, cn, en]) => choice('contact', value, art, t(cn, en), 'required'))
        .join('')}</div>
      ${setting(p)}${note('通话记录', 'Call notes')}
      ${p.recurrence ? `<small>${t('已设置每 ' + p.recurrence.days + ' 天随访。已核对时留空将自动排期，另填时间会重设起点。', 'Repeats every ' + p.recurrence.days + ' days. Leave blank after a completed call to schedule automatically, or set a new start.')}</small>` : ''}
      ${ui.timeFields(t('下次联系时间', 'Next contact'), '', false)}
      ${field(t('下次随访要点（选填）', 'Next call agenda (optional)'), input('nextNote', '', 'maxlength="500"'))}
      ${hint(t('未接通后安排的重试仅供团队查看。只有与家属约好时间，才选「已约好回拨」。', 'Retries after no answer are internal. Select an agreed callback only after confirming a time with the family.'))}
      </form>`,
      'followup-form',
      t('保存结果', 'Save call'),
    );
  };
  const reasons = [
    ['removed', '暂时摘下或充电', 'Off or charging'],
    ['fault', '手表故障', 'Watch fault'],
    ['transfer', '住院或转院，仅更新地点', 'Hospital or transfer · Location only'],
    ['alive', '已联系，确认存活', 'Contacted and confirmed alive'],
    ['death', '家属报告死亡，待核实', 'Family reports a death · To check'],
    ['unreachable', '未接通，稍后回拨', 'No answer · Try again'],
  ];
  handlers.contact = (id) => {
    const a = activeCareAlerts().find((a) => a.id === id);
    if (!staff() || !a) return;
    const response = a.familyResponse;
    const reason = reasons.find((r) => r[0] === response?.reason);
    modal(
      `${staff() ? ui.patientOption(a.patientId) : a.patientId} · ${t('手表随访', 'Watch follow-up')}`,
      `<form id="care-contact-form" data-id="${h(id)}" class="v-stack">
      <section class="v-task-lead">${pic('watch')}<div><b>${h(a.deviceId)} · ${a.elapsed} min</b>
        <p>${t('缺测只提示联系，结局要另行核实。', 'A missed reading prompts a call. Verify the outcome separately.')}</p></div></section>
      ${response ? hint(`${t('家属反馈', 'Family reply')} · ${reason ? t(reason[1], reason[2]) : t('请联系我', 'Please call')} ${h(response.notes)}`) : ''}
      ${a.contactRecords.length ? more(t('上次联系', 'Previous calls'), a.contactRecords.map((r) => `<p>${h(scheduledTime(r.date) || r.date)} · ${h(label(r.reason))} · ${h(r.operator)} · ${h(r.notes)}</p>`).join(''), false, 'phone') : ''}
      ${field(t('通话结果', 'Call result'), select('reason', reasons))}
      <div class="v-two">${person('工作人员', 'Staff member')}${person('联系人或来源', 'Contact or source', 'informant')}</div>
      <div id="v-callback" hidden>${ui.timeFields(t('下次联系时间', 'Call back at'), '', false)}</div>
      ${note('联系记录', 'Notes')}${statusCheck('请在通话结束后记录联系情况。')}</form>`,
      'care-contact-form',
      t('保存通话', 'Save call'),
    );
  };
  document.addEventListener('change', (e) => {
    if (
      e.target.closest('#care-contact-form') &&
      e.target.name === 'reason' &&
      document.getElementById('v-callback')
    ) {
      const retry = e.target.value === 'unreachable';
      document.getElementById('v-callback').hidden = !retry;
      const next = e.target.form.elements.nextContact;
      next.required = retry;
      next.disabled = !retry;
      if (!retry) next.value = '';
    }
    if (
      e.target.closest('#outcome-record-form') &&
      e.target.name === 'vital' &&
      document.getElementById('v-verify')
    ) {
      const f = e.target.form,
        need = e.target.value === 'deceased-verified';
      document.getElementById('v-verify').hidden = !need;
      f.elements.confirmed.required = need;
      f.elements.confirmed.checked = false;
      f.elements.eventDate.required = ['alive', 'deceased-verified'].includes(e.target.value);
    }
  });
  handlers.outcome = (id) => {
    const p = state.patients.find((p) => p.id === id);
    if (!staff() || !p) return;
    const today = workTime().slice(0, 10);
    const modes = [
      ['unknown', '未核实', 'Unknown'],
      ['alive', '已核实存活', 'Confirmed alive'],
      ['death-reported', '死亡报告待核实', 'Death reported · To verify'],
      ['deceased-verified', '已核实死亡', 'Death verified'],
    ];
    modal(
      `${staff() ? ui.patientOption(id) : id} · ${t('核实结局', 'Check outcome')}`,
      `<form id="outcome-record-form" class="v-stack">
      ${pid(id)}${hint(t('根据联系和证据填写。不能用手表数据推断结局。', 'Use contact records and evidence. Watch data alone cannot establish an outcome.'), true)}
      ${field(t('核实结果', 'Result'), select('vital', modes))}
      <div class="v-two">${field(t('事件日期', 'Event date'), date('eventDate', '', `max="${today}"`))}
        ${field(t('核实日期', 'Check date'), date('date', today, `max="${today}" required`))}</div>
      ${setting(p)}
      ${field(t('意识状态来源', 'Reported awareness'), `<select name="awareness">${opt('待专业评估', label('待专业评估'))}${['昏迷', 'UWS', 'MCS−', 'MCS＋', 'eMCS'].map((s) => opt('专业报告：' + s, t(`专业报告 · ${s}`, `Professional report · ${s === '昏迷' ? 'Coma' : s}`))).join('')}</select>`)}
      ${person('证据来源', 'Evidence source', 'source')}${person('核实人', 'Checked by')}${note('核实说明', 'Verification notes')}
      <div id="v-verify" hidden>${tick('confirmed', t('已人工核对死亡事件日期和来源证据', 'I verified the date of death and supporting evidence.'), '')}</div>
      </form>`,
      'outcome-record-form',
      t('保存结果', 'Save result'),
    );
  };
  handlers.service = (id) => {
    const r = state.serviceRequests.find((x) => x.id === id);
    if (!staff() || !r) return;
    const statuses = [
      '待处理',
      '已联系',
      '待寄回 / 待补资料',
      '已收到 / 处理中',
      '已发出 / 待确认',
      '已完成',
    ];
    const snapshot = r.contextSnapshot;
    modal(
      `${staff() ? ui.patientOption(r.patientId) : r.patientId} · ${t('家属求助', 'Family request')}`,
      `<form id="service-request-form" data-ui-form="replyRequest" data-id="${h(id)}" class="v-stack">
      <section class="v-task-lead">${pic('family')}<div><b>${h(ui.requestTitle(r))}</b><p>${h(r.quickTopic ? [label(r.quickTopic), ui.requestDetails(r)].filter(Boolean).join(' · ') : r.notes)}</p></div></section>
      ${ui.requestExtras(r)}
      ${snapshot ? more(t('家属同意附带的资料', 'Shared by the family'), `<p>${h(snapshot.visitId)} · ${h(snapshot.reportId || '—')}</p>` + snapshot.messages.map((m) => `<p>${h(m.date)} · ${m.role === 'user' ? t('家属', 'Family') : t('助手', 'Assistant')} · ${h(m.text)}</p>`).join(''), false, 'chat') : ''}
      ${r.history?.length ? more(t('已办记录', 'Earlier replies'), r.history.map((item) => `<p>${h(item.date)} · ${h(item.operator)} · ${h(item.notes)}</p>`).join(''), false, 'time') : ''}
      ${field(t('办理进度', 'Status'), `<select name="status">${options(statuses, r.status)}</select>`)}
      ${person('处理人', 'Handled by')}${note('给家属的回复', 'Note for the family')}
      ${hint(t('家属可在「联系工作人员」查看回复。选择「已完成」后，这条求助会移入「已处理记录」。', 'Families can read replies under Contact staff. Choose Completed to move this request to Work history.'))}</form>`,
      'service-request-form',
      t('保存回复', 'Save reply'),
    );
  };
  // Existing submit handlers persist records. Refresh only the affected patient and visit.
  document.addEventListener('submit', (e) => {
    const f = e.target;
    if (
      !['assessment-record-form', 'review-assessment-form', 'outcome-record-form'].includes(f.id) ||
      dialog.open
    )
      return;
    // Review may start in the team queue or a different visit from the one on screen.
    const assessment =
      f.id === 'outcome-record-form' ? null : state.assessments.find((a) => a.id === f.dataset.id);
    if (!assessment && f.id !== 'outcome-record-form') return;
    const visit = assessment ? assessmentVisit(assessment, state.imaging.visits) : ctx().visit;
    const id = assessment?.patientId || f.elements.patient?.value;
    if (
      visit &&
      id === visit.patientId &&
      (assessment ? inReportWindow(assessment, visit) : f.elements.date?.value <= visit.date)
    ) {
      updatePatientInformationReport(id, visit.id, '评估或随访记录更新');
      legacyHooks.save();
      legacyHooks.render();
    }
    if (!staff() && f.id === 'assessment-record-form' && id === state.portal.patientId) {
      if (f.dataset.type === 'SECONDs') handlers['scale-detail'](assessment.id);
      else ui.openBrief(f.dataset.type);
    }
  });
}
export { registerForms };
