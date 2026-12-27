import { createChecklist } from './checklist-view.js';
import { createMessages } from './messages.js';
import { workTime } from '../staff/schedule.js';
import { legacyHooks } from '../../core/hooks.js';
import { currentRoute, currentPanel } from '../../core/navigation.js';
import { newCareId, companionNow } from '../../core/records.js';
import { state, demoWorkspace } from '../../data/store.js';
import { patientDailyRecords, addCompanionMessage, familyMessages } from '../../legacy/companion.js';
import { careJourney } from '../../legacy/journey.js';
import { familyContext } from '../../legacy/portal.js';
import { updatePatientInformationReport } from '../../legacy/professional.js';
import { CareCloud } from '../../services/demo-cloud.js';

function registerFamily(ui) {
  const {
    h,
    t,
    staff,
    icon,
    pic,
    tile,
    action,
    go,
    btn,
    tag,
    field,
    input,
    date,
    area,
    tick,
    submit,
    choice,
    hint,
    modal,
    error,
    register,
    show,
    handlers,
    forms,
    more,
    label,
    stageButton,
    intro,
  } = ui;
  ui.careTopics = [
    ['temperature', 'thermo', '量体温', 'Temperature', 'temperature'],
    ['turning', 'family', '翻身照护', 'Positioning', 'plan'],
    ['oral', 'oral', '口腔护理', 'Oral care', 'plan'],
    ['feeding', 'nutrition', '营养和管路', 'Feeding and tubes', 'help'],
    ['complications', 'inpatient', '并发症', 'Complications', 'help'],
    ['rehab', 'rehab', '康复活动', 'Rehabilitation', 'help'],
  ];
  const checklist = createChecklist(ui);
  const { summary, requests } = createMessages(
    ui,
    () => state,
    CareCloud.active ? 'cloud' : demoWorkspace ? 'demo' : 'local',
  );
  function alertBlock(c) {
    const a = c.alerts.find((a) => !a.familyResponse && a.status !== 'review');
    if (!a)
      return c.alerts.length
        ? hint(t('已在联系清单中，等工作人员核对。', 'Waiting for staff to check the watch alert.'))
        : '';
    return `<div class="v-priority">${icon('alert', 27)}<div><b>${a.recovered ? t('手表已恢复，仍需核对', 'Readings resumed. Please check.') : t('手表没有持续传回数据', 'The watch missed readings')}</b><p>${t(`中断 ${a.elapsed} 分钟，请告诉我们原因。`, `${a.elapsed} minutes without data. What happened?`)}</p></div>${btn('watch', t('反馈情况', 'Reply'), action('reply', a.id), 'solid')}</div>`;
  }
  register('care-home', () => {
    const c = familyContext();
    if (currentPanel() === 'checklist')
      return intro('care-home', 'calendar', '', t('今日清单', 'Daily checklist')) + checklist(c.patient);
    if (currentPanel() === 'journey')
      return (
        intro('care-home', 'home', '', t('照护历程', 'Care history')) +
        ui.familyJourney(c) +
        ui.recovery(c.patient)
      );
    const j = careJourney(c.patient.id);
    const { unread, open, banner } = summary(c.patient.id);
    const badge = (text, count = '!') =>
      `<span class="v-stamp" aria-label="${h(text)}" title="${h(text)}">${h(count)}</span>`;
    return `<section class="v-hero">
      <div class="v-hero-text"><h1>${t('今天的照护', 'Today’s care')}</h1>
        <div class="v-hero-profile"><span>${icon('person', 18)}${h(ui.displayName())}</span>${stageButton(c.patient.id)}</div>
      </div></section>
      <div class="family-today">
        ${checklist(c.patient, true)}
        <div class="v-stack family-notices">
          ${banner}
          ${ui.familyScheduling(c.patient, unread ? 0 : open)}
          ${alertBlock(c)}
        </div>
      </div>
      <section class="v-tiles family-actions" aria-label="${t('照护服务', 'Care actions')}">
        ${ui.familyActions
          .map(([route, art, tone]) => {
            const stamp =
              route === 'my-report' && c.report && !c.matchingReport
                ? badge(t('可更新', 'Update'))
                : route === 'care-watch' &&
                    c.alerts.some((a) => !a.familyResponse && a.status !== 'review')
                  ? badge(t('请查看', 'Check'))
                  : route === 'care-help' && unread
                    ? badge(t(`${unread} 条未读`, `${unread} unread`), unread)
                    : route === 'care-help' && open
                      ? badge(t(`${open} 条处理中`, `${open} pending`), open)
                      : '';
            return tile(art, ...ui.titles[route], go(route), tone, stamp);
          })
          .join('')}
      </section>
      ${ui.familyRecent(c)}
      ${j.contact || j.stage === 'discharge' ? `<div class="v-box v-between"><div><h2>${icon('family')}${t('出院交接', 'Going home')}</h2><p>${j.contact ? `${t('联系人', 'Contact')} · ${h(j.contact)}` : t('和团队确认照护计划、手表和下次联系。', 'Check your plan, watch and next call with the team.')}</p></div>${btn('phone', t('找工作人员', 'Get help'), go('care-help/request'), 'soft')}</div>` : ''}`;
  });
  const observations = [
    ['眼睛睁开过', 'eye'],
    ['手有动作', 'hand'],
    ['有声音后动了', 'ear'],
    ['没看到新变化', 'calendar'],
  ];
  const noteDrafts = new Map();
  const noteKey = (c) => `${c.patient.id}@${c.visit.id}`;
  function readNote(f) {
    const d = new FormData(f);
    return {
      selections: d.getAll('seen'),
      time: d.get('time'),
      requestReview: d.has('requestReview'),
      detail: d.get('detail'),
      temperature: d.get('temperature'),
      date: d.get('date'),
    };
  }
  document.addEventListener('input', (e) => {
    const f = e.target.closest('#v-daily');
    if (!f) return;
    if (e.target.name === 'seen' && e.target.checked) {
      for (const other of f.querySelectorAll('[name="seen"]')) {
        if (other !== e.target && (other.value === '没看到新变化' || e.target.value === '没看到新变化'))
          other.checked = false;
      }
    }
    noteDrafts.set(f.dataset.key, readNote(f));
    f.querySelector('[data-error]').textContent = '';
  });
  register('care-note', () => {
    if (currentPanel() === 'notes')
      return intro('care-note', 'note', '', t('历史记录', 'Past notes')) + noteHistory();
    const c = familyContext(),
      key = noteKey(c),
      d = noteDrafts.get(key) || {};
    return `${intro('care-note', 'note')}
      <form class="v-box v-stack" id="v-daily" data-key="${h(key)}" data-ui-form="daily">
        <div class="v-between"><h2>${t('您看到了什么？', 'What did you notice?')}</h2>
          ${field(t('观察日期', 'Observed on'), date('date', d.date ?? workTime().slice(0, 10), `required aria-label="${t('观察日期', 'Observed on')}"`), 'inline')}</div>
        <div class="v-choices v-four">${observations.map(([word, art]) => choice('seen', word, art, label(word), d.selections?.includes(word) ? 'checked' : '', 'checkbox')).join('')}</div>
        <div class="daily-fields">
          <label class="v-field daily-text">
            <span>${pic('note')}${t('还观察到了什么？', 'More details')}<small>${t('选填', 'Optional')}</small></span>
            ${area('detail', d.detail, t('例如，上午叫他时，他睁了两次眼。', 'For example, she opened her eyes twice this morning.'))}
          </label>
          <label class="v-field daily-temp">
            <span>${pic('thermo')}${t('体温计读数', 'Thermometer reading')}<small>${t('选填', 'Optional')}</small></span>
            <span class="reading">${input('temperature', d.temperature, `type="number" min="20" max="50" step="0.1" inputmode="decimal" placeholder="${t('例如 36.5', 'e.g. 36.5')}"`)}<b>°C</b></span>
          </label>
        </div>
        <div class="observation-option"><div class="v-between">${field(t('观察时间（选填）', 'Time observed (optional)'), input('time', d.time, 'type="time"'), 'inline')}${btn('book', t('学习记录行为', 'Learn to observe'), go('care-learning'), 'plain')}</div>
        ${tick('requestReview', t('请工作人员复核这次观察', 'Request a professional review of this observation'), d.requestReview ? 'checked' : '')}
        <small>${t('仅记录日常看到的变化。此处不进行量表评分。', 'Share everyday observations here. This does not score a scale.')}</small></div>
        <p class="v-error" role="alert" data-error></p>
        <div class="v-end">${submit('v-daily', t('保存记录', 'Save note'))}</div>
      </form>`;
  });
  function noteHistory() {
    const rows = patientDailyRecords(familyContext().patient.id)
      .slice()
      .reverse()
      .sort((a, b) => b.date.localeCompare(a.date));
    const body = rows
      .map((r) => {
        const temp = r.temperature != null,
          words =
            !r.detail && r.selections?.length === 1 && r.selections[0] === '测量了体温'
              ? ''
              : ui.noteText(r);
        return `<article class="v-line daily-history" data-note-id="${h(r.id)}"><div class="v-between"><b>${h([r.date, r.time].filter(Boolean).join(' '))}</b>${temp ? `<span>${pic('thermo')}${h(r.temperature)} °C</span>` : ''}</div>${words ? `<p>${h(words)}</p>` : ''}${ui.observationProgress(r)}</article>`;
      })
      .join('');
    return `<section class="v-box v-stack" id="family-notes"><h2>${icon('time')}${t('日常观察与体温', 'Observations and temperature')}</h2>
      ${body || `<p>${t('保存后，您可以在这里回看记录。', 'Your saved notes will appear here.')}</p>`}</section>`;
  }
  handlers.logtemp = () => {
    window.addEventListener(
      'hashchange',
      () => {
        const target = document.querySelector('#v-daily [name="temperature"]');
        if (!target) return;
        target.focus({ preventScroll: true });
        target.scrollIntoView({ block: 'center' });
      },
      { once: true },
    );
    show('care-note');
  };
  forms.daily = (f, val, d) => {
    const c = familyContext();
    if (staff() || f.dataset.key !== noteKey(c)) return;
    const selections = d.getAll('seen'),
      detail = val('detail');
    const temp = val('temperature') === '' ? null : Number(val('temperature'));
    if (!selections.length && !detail && temp === null) {
      error(
        t(
          '点一张图、写一句话或填体温，任选一项。',
          'Pick a picture, write a note or add a temperature.',
        ),
        f.querySelector('input[name=seen]'),
      );
      return;
    }
    if (!val('date') || (temp !== null && (!Number.isFinite(temp) || temp < 20 || temp > 50))) return;
    const time = val('time'),
      requestReview = d.has('requestReview');
    if (
      requestReview &&
      ((!selections.length && !detail) || val('date') + (time ? 'T' + time : '') > workTime())
    )
      return error(
        t(
          '请记录已发生的行为和正确日期，或取消复核。',
          'Include an observation that has already occurred or uncheck review.',
        ),
      );
    const observation = [selections.join('、'), detail].filter(Boolean).join(' · ') || '测量了体温';
    const id = newCareId('DAILY', state.dailyCareRecords);
    state.dailyCareRecords.push({
      id,
      patientId: c.patient.id,
      visitId: c.visit.id,
      date: val('date'),
      ...(time && { time }),
      ...(requestReview && { requestReview: true }),
      observation,
      selections: selections.length || detail ? selections : ['测量了体温'],
      detail,
      temperature: temp,
      source: '家属日常观察',
      createdAt: companionNow(),
    });
    const result = updatePatientInformationReport(c.patient.id, c.visit.id, '家属日常照护记录');
    addCompanionMessage(c.patient.id, 'assistant', '已保存照护记录。', {
      intent: 'daily',
      reportId: result?.report.id,
      visitId: c.visit.id,
      actions: ['report', 'daily'],
      references: [{ title: id, date: val('date') }],
    });
    noteDrafts.delete(f.dataset.key);
    legacyHooks.save();
    legacyHooks.render();
    ui.success(
      t('记好了', 'Note saved'),
      `${h(val('date'))} · ${h(ui.noteText(state.dailyCareRecords.at(-1)))}${temp !== null ? ` · ${temp} °C` : ''}`,
      result?.report,
    );
  };
  register('care-watch', () => {
    const c = familyContext();
    if (currentPanel() === 'monitor') return intro('care-watch', 'watch') + ui.wearablePanel(c);
    const device = c.device,
      w = device?.wear;
    const worn = w ? Math.max(0, Math.min(w.wornMinutes, 1440 - (w.removedMinutes || 0))) : 0;
    const hours = Math.floor(worn / 60),
      mins = worn % 60;
    const wornText = t(hours + ' 小时 ' + mins + ' 分', hours + ' h ' + mins + ' min');
    return `${intro('care-watch', 'watch')}${alertBlock(c)}
      ${
        w
          ? `<section class="v-box v-stack"><div class="v-between"><h2>${h(device.id)}</h2>${tag(device.online ? t('已连接', 'Connected') : t('未连接', 'Offline'), device.online ? '' : 'warm')}</div>
       <div class="v-readings">
         <div><div aria-hidden="true" class="v-watch-ring" style="--worn:${worn / 14.4}%">${pic('watch')}</div><b>${wornText}</b><span>${t('过去 24 小时佩戴', 'Worn in 24 hours')}</span></div>
         <div>${pic('thermo')}<b>${w.skinTemperature === null ? t('暂无读数', 'No data') : w.skinTemperature.toFixed(1) + ' °C'}</b><span>${t('手表贴肤温度', 'Skin temperature')}</span></div>
         <div><div class="v-power" aria-hidden="true"><i style="width:${Math.min(100, Math.max(0, Number(device.battery)))}%"></i></div><b>${Number(device.battery)}%</b><span>${t('剩余电量', 'Battery')}</span></div>
       </div>
       <p class="v-muted">${t('上次同步', 'Last sync')} · ${h(t(device.lastSeen, device.lastSeen.replace('今天', 'Today').replace('12月07日', 'Dec 7')))}</p>
       ${hint(t('贴肤温度和手测体温分开记录。设备没读数时，需要联系核实情况。', 'Skin and body temperatures are separate. Staff check missed readings with the family.'))}
       </section>`
          : ui.empty('watch', t('还没关联手表', 'No watch linked'))
      }
      <div class="v-row">${btn('phone', t('手表需要帮助', 'Watch help'), action('help-topic', '手表需要帮助'), 'solid')}${btn('edit', t('记手测体温', 'Log temperature'), action('logtemp'))}</div>`;
  });
  handlers.reply = (id) => {
    if (
      staff() ||
      !familyContext().alerts.some((a) => a.id === id && !a.familyResponse && a.status !== 'review')
    )
      return;
    const items = [
      ['removed', 'charge', '摘下或充电', 'Off or charging'],
      ['fault', 'watch', '手表有问题', 'Watch problem'],
      ['transfer', 'inpatient', '住院或转院', 'In hospital'],
      ['other', 'call', '请联系我', 'Please call'],
    ];
    modal(
      t('发生了什么？', 'What happened?'),
      `<form id="family-response-form" class="v-stack" data-id="${h(id)}">
      <div class="v-choices v-two">${items.map(([value, art, cn, en]) => choice('reason', value, art, t(cn, en), 'required')).join('')}</div>
      <div class="v-sensitive">${more(t('其他重要情况', 'Other important changes'), `<label class="v-tick"><input name="reason" type="radio" value="death">${t('家属报告患者已去世，需人工核实', 'Report a death for staff verification')}</label>`, false, 'info')}</div>
      ${field(t('补充说明（选填）', 'Note (optional)'), area('notes', '', '', 'maxlength="1000"'))}
      ${hint(CareCloud.active ? t('这条反馈将同步到模拟库，请勿填写真实信息。', 'This feedback syncs to the sandbox. Use fictional information only.') : t('这条反馈会保存在当前设备上。', 'Your reply stays on this device.'))}</form>`,
      'family-response-form',
      t('确认反馈', 'Save reply'),
    );
  };
  // Closing the extra panel cancels that selection and its confirmation.
  document.addEventListener(
    'toggle',
    (e) => {
      const extra = e.target;
      if (!extra.matches?.('.v-sensitive details') || extra.open) return;
      const radio = extra.querySelector('input[value="death"]');
      if (radio) radio.checked = false;
      extra.querySelector('[data-confirm]')?.remove();
    },
    true,
  );
  // A sensitive report always needs a distinct, intentional confirmation.
  document.addEventListener('change', (e) => {
    const f = e.target.closest('#family-response-form');
    if (!f || e.target.name !== 'reason') return;
    f.querySelector('[data-confirm]')?.remove();
    if (e.target.value === 'death')
      e.target
        .closest('label')
        .insertAdjacentHTML(
          'afterend',
          `<div data-confirm>${tick('verify', t('确认提交此报告，等待人工核实', 'Confirm this report for staff verification'))}</div>`,
        );
  });
  const helpNotes = new Map();
  const helpOptions = [
    ['我想问照护问题', 'family'],
    ['手表需要帮助', 'watch'],
    ['请帮我看报告', 'report'],
    ['希望工作人员联系我', 'call'],
  ];
  // A callback can be requested while drafting any topic. Keep that topic and
  // the rest of the draft scoped to the current patient and visit.
  ui.openFamilyHelp = ({ topic = '', question = '' }) => {
    const key = noteKey(familyContext());
    const draft = helpNotes.get(key) || {};
    const callback = topic === '希望工作人员联系我';
    if (topic && !(callback && draft.topic)) draft.topic = topic;
    const details = [draft.details, question].filter(Boolean).join('\n');
    const append = question && !draft.details?.includes(question);
    if (append && details.length <= 1000) draft.details = details;
    if (question) draft.attach = false;
    helpNotes.set(key, draft);
    const focus = () => {
      const form = document.getElementById('v-help');
      if (!form || currentRoute() !== 'care-help' || form.dataset.key !== key) return;
      const target = callback
        ? form.elements.preferred || form
        : topic || question
          ? form.elements.details
          : form;
      target.focus({ preventScroll: true });
      target.scrollIntoView({ block: target === form ? 'start' : 'center' });
      if (append && details.length > 1000)
        legacyHooks.toast(
          t(
            '原草稿已保留，字数超限，未加入这条提问。',
            'Draft preserved. The question would exceed the character limit.',
          ),
        );
    };
    if (currentRoute() === 'care-help' && currentPanel() === 'request') {
      const form = document.getElementById('v-help');
      if (!form || form.dataset.key !== key) return;
      if (draft.topic) form.elements.topic.value = draft.topic;
      focus();
    } else {
      window.addEventListener('hashchange', focus, { once: true });
      show('care-help/request');
    }
  };
  handlers['help-topic'] = (topic) => ui.openFamilyHelp({ topic });
  register('care-help', () => {
    const c = familyContext(),
      d = helpNotes.get(noteKey(c)) || {};
    if (currentPanel() === 'inbox') {
      const callback = ui.requestCallback(c.patient);
      const actions = callback ? `<div class="family-callback">${callback}</div>` : '';
      return (
        intro('care-help', 'call', actions) +
        (callback ? '' : ui.familyScheduling(c.patient)) +
        requests(c.patient.id)
      );
    }
    return `${intro('care-help', 'call')}
      <form class="v-box v-stack" id="v-help" tabindex="-1" data-key="${h(noteKey(c))}" data-ui-form="help">
      <h2>${icon('chat')}${t('提交非紧急问题', 'Submit a non-urgent question')}</h2>
      <div class="v-choices v-four">${helpOptions.map(([word, art]) => choice('topic', word, art, label(word), d.topic === word ? 'checked' : '')).join('')}</div>
      ${field(t('具体问题（选填）', 'Your question (optional)'), area('details', d.details, '', 'maxlength="1000"'))}
      ${ui.preferredField(c.patient.id, d.preferred)}
      ${tick('includeContext', t('附上本次最近 6 条对话和报告编号', 'Include up to 6 messages from this visit and the report ID'), d.attach ? 'checked' : '')}
      ${hint(t('如遇紧急情况，请立即联系现场医护人员或当地急救服务，不要等待回复。', 'In an emergency, contact on-site medical staff or local emergency services immediately. Do not wait for a reply.'), true)}
      <p class="v-error" role="alert" data-error></p><div class="v-end">${submit('v-help', t('提交问题', 'Submit question'), 'chat')}</div></form>`;
  });
  document.addEventListener('input', (e) => {
    const f = e.target.closest('#v-help');
    if (!f) return;
    const d = new FormData(f);
    helpNotes.set(f.dataset.key, {
      topic: d.get('topic'),
      details: d.get('details'),
      preferred: d.get('preferred'),
      attach: d.has('includeContext'),
    });
  });
  forms.help = (f, v, d) => {
    if (
      ui.role() !== 'family' ||
      f.dataset.key !== noteKey(familyContext()) ||
      !ui.checkPreferred(ui.familyId(), v('preferred'))
    )
      return;
    if (!v('topic') && !v('details')) {
      error(t('选一张图，或写下问题。', 'Choose a picture or enter a question.'));
      return;
    }
    const c = familyContext(),
      messages = familyMessages(c.patient.id).filter((m) => m.visitId === c.visit.id);
    const text = [v('topic'), v('details')].filter(Boolean).join(' · '),
      attach = d.has('includeContext');
    const sig = JSON.stringify([
      c.patient.id,
      c.visit.id,
      text,
      ...(v('preferred') ? [v('preferred')] : []),
      attach,
      attach ? messages.filter((m) => m.intent !== 'help').at(-1)?.id : '',
    ]);
    const duplicate = state.serviceRequests.find(
      (r) => r.handoffSignature === sig && r.status !== '已完成',
    );
    if (duplicate) {
      legacyHooks.toast(t('这条求助已经登记过了', 'Already requested'));
      return;
    }
    const id = newCareId('SRV', state.serviceRequests);
    state.serviceRequests.push({
      id,
      patientId: c.patient.id,
      type: '照护助手转人工',
      localCallback: true,
      createdAt: workTime(),
      preferred: v('preferred'),
      notes: text,
      quickTopic: v('topic'),
      details: v('details'),
      status: '待工作人员处理',
      chatMessageId: messages.at(-1)?.id || 'general',
      handoffSignature: sig,
      contextSnapshot: attach
        ? {
            date: companionNow(),
            reportId: c.matchingReport?.id || '',
            visitId: c.visit.id,
            messages: messages
              .slice(-6)
              .map((m) => ({ role: m.role, text: ui.chatText(m, c), date: m.date })),
          }
        : null,
    });
    ui.routeRequest(state.serviceRequests.at(-1));
    addCompanionMessage(
      c.patient.id,
      'assistant',
      t('已提交求助，可在「联系工作人员」查看回复。', 'Request saved. Check Contact staff for replies.'),
      { intent: 'help', requestId: id, visitId: c.visit.id, actions: [] },
    );
    helpNotes.delete(noteKey(c));
    legacyHooks.save();
    window.addEventListener(
      'hashchange',
      () => {
        if (
          currentRoute() === 'care-help' &&
          currentPanel() === 'inbox' &&
          ui.familyId() === c.patient.id
        )
          ui.success(
            t('问题已保存', 'Question saved'),
            t(
              '可在本页查看进度与回复。演示不会发出真实通知。',
              'Check this page for updates. No real notification is sent.',
            ),
          );
      },
      { once: true },
    );
    show('care-help');
  };
  Object.assign(ui, { messageSummary: summary, alertBlock });
}
export { registerFamily };
