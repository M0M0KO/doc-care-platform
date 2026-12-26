import { requestDate } from '../coordination/requests.js';
import { workTime, scheduledTime } from '../staff/schedule.js';
import { dialog } from '../../core/dom.js';
import { legacyHooks } from '../../core/hooks.js';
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
    plans,
    intro,
  } = ui;
  const topics = (ui.careTopics = [
    ['temperature', 'thermo', '量体温', 'Temperature', 'temperature'],
    ['turning', 'family', '翻身照护', 'Positioning', 'plan'],
    ['oral', 'heart', '口腔护理', 'Oral care', 'plan'],
    ['feeding', 'staff', '营养和管路', 'Feeding and tubes', 'help'],
    ['complications', 'inpatient', '并发症', 'Complications', 'help'],
    ['rehab', 'hand', '康复活动', 'Rehabilitation', 'help'],
  ]);
  ui.careShelf = function shelf() {
    return `<section class="care-shelf"><div class="v-between"><h2>${icon('book')} ${t('照护知识', 'Care topics')}</h2>${btn('book', t('查看全部', 'View all'), go('care-learning'), 'plain')}</div>
      <div class="care-links">${topics.map(([id, art, cn, en]) => `<button type="button" ${action('topic', id)}>${pic(art)}<strong>${h(t(cn, en))}</strong></button>`).join('')}</div></section>`;
  };
  const repliesFor = (id) => state.serviceRequests.filter((r) => r.patientId === id);
  const seenKey = (id) =>
    'care.replies.' +
    (demoWorkspace ? 'demo.' : 'local.') +
    (sessionStorage.getItem('care.issued.current') || 'family') +
    '.' +
    id;
  const replyCount = (id) => repliesFor(id).reduce((sum, r) => sum + (r.history?.length || 0), 0);
  function requests(id) {
    const list = repliesFor(id).reverse();
    if (!list.length) return '';
    list.sort((a, b) => requestDate(b).localeCompare(requestDate(a)));
    const progress = (r) => {
      const history = r.history || [];
      const status = r.needsReply
        ? t('追问待回复', 'Awaiting reply')
        : r.status === '待工作人员处理'
          ? r.acceptedAt
            ? t('已接手', 'Accepted')
            : t('待处理', 'Pending')
          : label(r.status);
      const title = ui.requestTitle(r);
      const question = r.quickTopic ? ui.requestDetails(r) : r.notes;
      return `<article class="v-line v-stack">
        <div class="v-between"><h3>${h(title)}</h3>${tag(status, r.status === '已完成' ? '' : 'warm')}</div>
        ${question ? `<p>${h(question)}</p>` : ''}
        ${ui.publicUpdates(r)}
        ${history
          .slice()
          .reverse()
          .map(
            (x) =>
              `<div class="family-reply"><div class="v-between"><strong>${t('工作人员回复', 'Staff reply')} · ${h(label(x.status))}</strong><small>${h(scheduledTime(x.date) || x.date)}</small></div><p>${h(x.notes)}</p></div>`,
          )
          .join('')}
        <div class="v-between">${r.createdAt ? `<small class="v-muted">${t('提交时间', 'Submitted')} · ${h(scheduledTime(r.createdAt) || r.createdAt)}</small>` : ''}${btn('chat', t('继续追问', 'Ask a follow-up'), action('family-question', r.id), 'soft')}</div>
      </article>`;
    };
    return more(
      t('我的求助进度与回复', 'My requests and replies') + ' (' + list.length + ')',
      list.map(progress).join(''),
      true,
      'phone',
    );
  }
  function alertBlock(c) {
    const a = c.alerts.find((a) => !a.familyResponse && a.status !== 'review');
    if (!a)
      return c.alerts.length
        ? hint(t('已在联系清单中，等工作人员核对。', 'Waiting for staff to check the watch alert.'))
        : '';
    return `<div class="v-priority">${icon('alert', 27)}<div><b>${a.recovered ? t('手表已恢复，仍需核对', 'Readings resumed. Please check.') : t('手表没有持续传回数据', 'The watch missed readings')}</b><p>${t(`中断 ${a.elapsed} 分钟，请告诉我们原因。`, `${a.elapsed} minutes without data. What happened?`)}</p></div>${btn('watch', t('反馈情况', 'Reply'), action('reply', a.id), 'solid')}</div>`;
  }
  register('care-home', () => {
    const c = familyContext(),
      j = careJourney(c.patient.id);
    const unread = replyCount(c.patient.id) - Number(sessionStorage.getItem(seenKey(c.patient.id)) || 0);
    const open = repliesFor(c.patient.id).filter((r) => r.status !== '已完成').length;
    const badge = (text, count = '!') =>
      `<span class="v-stamp" aria-label="${h(text)}" title="${h(text)}">${h(count)}</span>`;
    return `<section class="v-hero">
      <div class="v-hero-text"><h1>${t('今天想做什么？', 'How can we help?')}</h1>
        <div class="v-hero-profile"><span>${icon('person', 18)}${h(ui.displayName())}</span>${stageButton(c.patient.id)}</div>
      </div></section>
      ${alertBlock(c)}
      ${unread > 0 ? `<div class="v-box v-between"><b>${t('工作人员有 ' + unread + ' 条新回复', unread + ' new staff replies')}</b>${btn('chat', t('查看回复', 'Read replies'), go('care-help'), 'soft')}</div>` : ''}
      <div class="family-today">${plans(c.patient.id) || ui.noPlans()}${ui.familyScheduling(c.patient)}</div>
      ${!unread && open ? `<div class="v-box v-between"><b>${t('还有 ' + open + ' 条求助在处理中', open + ' open requests')}</b>${ui.progressLink()}</div>` : ''}
      <section class="v-tiles" aria-label="${t('照护服务', 'Care actions')}">
        ${ui.familyActions
          .map(([route, art, tone]) => {
            const stamp =
              route === 'my-report' && c.report && !c.matchingReport
                ? badge(t('可更新', 'Update'))
                : route === 'care-watch' &&
                    c.alerts.some((a) => !a.familyResponse && a.status !== 'review')
                  ? badge(t('请查看', 'Check'))
                  : route === 'care-help' && open
                    ? badge(t(`${open} 条处理中`, `${open} pending`), open)
                    : '';
            return tile(art, ...ui.titles[route], go(route), tone, stamp);
          })
          .join('')}
      </section>
      ${ui.familyRecent(c)}
      ${ui.careShelf()}
      ${j.contact || j.stage === 'discharge' ? `<div class="v-box v-between"><div><h2>${icon('family')}${t('出院交接', 'Going home')}</h2><p>${j.contact ? `${t('联系人', 'Contact')} · ${h(j.contact)}` : t('和团队确认照护计划、手表和下次联系。', 'Check your plan, watch and next call with the team.')}</p></div>${btn('phone', t('找工作人员', 'Get help'), go('care-help'), 'soft')}</div>` : ''}
      ${ui.familyJourney(c)}`;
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
    const c = familyContext(),
      key = noteKey(c),
      d = noteDrafts.get(key) || {};
    return `${intro('care-note', 'note', btn('time', t('以前的记录', 'Past notes'), action('note-history'), 'soft'))}${plans(c.patient.id)}
      <form class="v-box v-stack" id="v-daily" data-key="${h(key)}" data-ui-form="daily">
        <div class="v-between"><h2>${t('您看到了什么？', 'What did you notice?')}</h2>
          ${field(t('观察日期', 'Observed on'), date('date', d.date ?? new Date().toLocaleDateString('sv-SE'), `required aria-label="${t('观察日期', 'Observed on')}"`), 'inline')}</div>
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
        <p class="v-error" role="alert" data-error></p>
        <div class="v-end">${submit('v-daily', t('保存记录', 'Save note'))}</div>
      </form>`;
  });
  handlers['note-history'] = () => {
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
        return `<article class="v-line daily-history"><div class="v-between"><b>${h(r.date)}</b>${temp ? `<span>${pic('thermo')}${h(r.temperature)} °C</span>` : ''}</div>${words ? `<p>${h(words)}</p>` : ''}</article>`;
      })
      .join('');
    legacyHooks.openDialog(
      t('以前的记录', 'Past notes'),
      `<section class="v-area v-stack">${body || t('保存后，您可以在这里回看记录。', 'Your saved notes will appear here.')}</section>`,
      btn('', t('关闭', 'Close'), 'data-action="close-dialog"', 'soft'),
    );
    dialog.querySelector('.dialog-header button').setAttribute('aria-label', t('关闭', 'Close'));
  };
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
    const observation = [selections.join('、'), detail].filter(Boolean).join(' · ') || '测量了体温';
    const id = newCareId('DAILY', state.dailyCareRecords);
    state.dailyCareRecords.push({
      id,
      patientId: c.patient.id,
      visitId: c.visit.id,
      date: val('date'),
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
    const c = familyContext(),
      device = c.device,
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
  let helpTopic = '';
  const helpOptions = [
    ['我想问照护问题', 'family'],
    ['手表需要帮助', 'watch'],
    ['请帮我看报告', 'report'],
    ['希望工作人员联系我', 'call'],
  ];
  handlers['help-topic'] = (value) => {
    helpTopic = value;
    show('care-help');
    if (value === '希望工作人员联系我') {
      const el = document.querySelector('#v-help [name="preferred"]');
      if (el) {
        el.scrollIntoView({ block: 'center' });
        el.focus({ preventScroll: true });
      }
    }
  };
  const helpNotes = new Map();
  register('care-help', () => {
    const c = familyContext(),
      d = helpNotes.get(noteKey(c)) || {};
    if (ui.pendingHelp?.patientId === c.patient.id) {
      d.details = ui.pendingHelp.question || d.details;
      d.attach = false;
      helpNotes.set(noteKey(c), d);
      ui.pendingHelp = null;
    }
    if (!ui.admin()) sessionStorage.setItem(seenKey(c.patient.id), String(replyCount(c.patient.id)));
    return `${intro('care-help', 'call')}${ui.familyScheduling(c.patient)}${requests(c.patient.id)}<section class="callback-info">${pic('call')}<div><h2>${t('提交非紧急问题', 'Submit a non-urgent question')}</h2><p>${t('选择需要的帮助，提交后可在本页查看进度和回复。', 'Choose a topic and check back here for progress and replies.')}</p></div></section>
      ${hint(t('如遇紧急情况，请立即联系现场医护人员或当地急救服务，不要等待回复。', 'In an emergency, contact on-site medical staff or local emergency services immediately. Do not wait for a reply.'), true)}
      <form class="v-box v-stack" id="v-help" data-ui-form="help"><h2>${t('需要什么帮助？', 'How can we help?')}</h2>
      <div class="v-choices v-four">${helpOptions.map(([word, art]) => choice('topic', word, art, label(word), (helpTopic || d.topic) === word ? 'checked' : '')).join('')}</div>
      ${field(t('具体问题（选填）', 'Your question (optional)'), area('details', d.details, '', 'maxlength="1000"'))}
      ${ui.preferredField(c.patient.id, d.preferred)}
      ${tick('includeContext', t('附上本次最近 6 条对话和报告编号', 'Include up to 6 messages from this visit and the report ID'), d.attach ? 'checked' : '')}
      <p class="v-error" role="alert" data-error></p><div class="v-end">${submit('v-help', t('提交问题', 'Submit question'), 'chat')}</div></form>`;
  });
  document.addEventListener('input', (e) => {
    const f = e.target.closest('#v-help');
    if (!f) return;
    const d = new FormData(f);
    helpTopic = '';
    helpNotes.set(noteKey(familyContext()), {
      topic: d.get('topic'),
      details: d.get('details'),
      preferred: d.get('preferred'),
      attach: d.has('includeContext'),
    });
  });
  forms.help = (f, v, d) => {
    if (ui.role() !== 'family' || !ui.checkPreferred(ui.familyId(), v('preferred'))) return;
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
    helpTopic = '';
    helpNotes.delete(noteKey(c));
    legacyHooks.save();
    legacyHooks.render();
    ui.success(
      t('问题已保存', 'Question saved'),
      `${t('可在本页查看进度与回复。演示不会发出真实通知。', 'Check this page for updates. No real notification is sent.')}`,
    );
  };
  Object.assign(ui, { requests, alertBlock });
}
export { registerFamily };
