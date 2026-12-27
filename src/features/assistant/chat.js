import { legacyHooks } from '../../core/hooks.js';
import { currentRoute } from '../../core/navigation.js';
import { state } from '../../data/store.js';
import { familyMessages, askCareQuestion } from '../../legacy/companion.js';
import { familyContext } from '../../legacy/portal.js';
import { renderMarkdown } from '../../ui/markdown.js';
import { hostedAgentEnabled } from '../../services/hosted-agent.js';
import { createFamilyModel } from './family-model.js';
import { localCareIntent } from './care-boundary.js';

function registerAssistant(ui) {
  const {
    h,
    t,
    pic,
    tile,
    action,
    go,
    btn,
    hint,
    submit,
    handlers,
    show,
    register,
    intro,
    forms,
    area,
    version,
  } = ui;
  // Classify common English prompts before using the same report and answer cache.
  const originalRoute = legacyHooks.routeCareQuestion;
  let model;
  legacyHooks.routeCareQuestion = (q) => {
    const local = localCareIntent(q);
    if (local) return local;
    if (
      /watch|charg|device|wear|sensor|bluetooth|missing (reading|data)|skin temp|手表|腕表|手环/i.test(q)
    )
      return 'device';
    if (/report|result|summar|test record|检查单|资料齐/i.test(q)) return 'report';
    if (/record|observation|note|care|plan|assess|hygiene|rehab|temperature|today/i.test(q))
      return 'care';
    return originalRoute(q);
  };
  const topics = ui.careTopics;
  const tips = {
    temperature: [
      '把测量时间、体温计读数和测量部位记在一起，方便下次对照。',
      'Note the time, thermometer reading and where you measured it so you can compare later.',
    ],
    turning: [
      '按照护团队的安排记录上次翻身的时间和体位。交接时，告诉下一位照护者。',
      'Follow the care plan. Write down the last position change and time for the next caregiver.',
    ],
    oral: [
      '把口腔护理的时间和看到的变化记下来。用什么用品、怎么清洁，请让护士示范。',
      'Note when mouth care was given and any changes you saw. Ask a nurse to show you what to use and how.',
    ],
    feeding: [
      '换人照护时，一起核对医护人员写下的喂养计划，交代上次喂养的时间和用量。',
      'At handover, review the written feeding plan together and share the time and amount of the last feed.',
    ],
    complications: [
      '和医护人员确认哪些变化要马上求助、该联系谁。把联系方式放在床边。',
      'Ask the care team which changes need immediate help and whom to call. Keep the number by the bed.',
    ],
    rehab: [
      '把康复师安排的活动、完成时间和家人的反应记下来，下次见面时一起回顾。',
      'Write down the activities planned by the therapist, when they were done and how your family member responded. Review these notes together.',
    ],
  };
  const questions = [
    ['report', '我的报告有什么？', 'What is in my report?', '报告要点', 'My report'],
    ['watch', '手表怎么了？', 'How is my watch?', '手表情况', 'My watch'],
    ['calendar', '今天的照护计划是什么？', 'What is the care plan today?', '今日计划', 'Today’s plan'],
  ];
  function chatText(message, c) {
    if (message.intent === 'family-model')
      return (
        t('AI 整理 · 请对照原始记录核实', 'AI summary · Check the original records') +
        '\n\n' +
        message.text
      );
    if (message.role === 'user') {
      const fixed = questions.find((q) => q[1] === message.text || q[2] === message.text);
      return fixed ? t(fixed[1], fixed[2]) : message.text;
    }
    const r = c.reports.find((x) => x.id === message.reportId),
      w = message.snapshot?.wear;
    if (!message.snapshot && ['care', 'device'].includes(message.intent))
      return t('当时的答复 · ', 'Original reply · ') + message.text;
    if (message.reportId && !r)
      return t(
        '这份报告属于另一次记录。请先选择对应日期。',
        'This report belongs to another visit. Select that date first.',
      );
    if (r)
      return `${message.intent === 'daily' ? t('已记下这次观察。', 'Observation saved. ') : ''}${t(`${version(r)}报告有 ${r.sources.length} 条资料和 ${r.assessmentSnapshot?.length || 0} 份评估。`, `${version(r)} has ${r.sources.length} record(s) and ${r.assessmentSnapshot?.length || 0} assessment(s).`)}${message.reusedAnswer || message.reusedReport ? t('资料没变，已沿用上次的报告。', ' No changes. Using the saved report.') : ''}`;
    if (message.intent === 'help' || String(message.text).startsWith('已登记协助'))
      return t(
        '请在「联系工作人员」查看求助进度与回复。演示不会发出真实通知。',
        'Check Contact staff for updates and replies. No real notifications are sent.',
      );
    if (message.intent === 'urgent')
      return t(
        '情况紧急时请直接联系当地急救或现场医护，不要等待线上回复。',
        'For urgent help, contact local emergency services or on-site staff now. Do not wait for a reply.',
      );
    if (message.intent === 'report')
      return t('先记一条情况或写下检查结果。', 'Start with a note or enter an existing test result.');
    if (message.intent === 'device') {
      if (!w)
        return t(
          '还没有关联手表。可以请工作人员帮忙。',
          'No watch is linked. You can ask staff for help.',
        );
      return (
        (w.skinTemperature === null
          ? t(
              `手表缺少读数 ${w.missingMinutes} 分钟。`,
              `No watch reading for ${w.missingMinutes} minutes. `,
            )
          : t(
              `当时的贴肤温度 ${w.skinTemperature} °C。`,
              `Skin temperature at the time ${w.skinTemperature} °C. `,
            )) +
        (message.snapshot.waiting
          ? t('已反馈，等待工作人员核实。', 'Your reply is waiting for staff review.')
          : message.snapshot.alerts
            ? t('请打开手表页面，告诉我们发生了什么。', 'Open Watch to check the alert.')
            : t('有佩戴或连接问题，可以找工作人员。', 'Ask staff about wear or connection problems.'))
      );
    }
    if (message.intent === 'care') {
      const { total, done } = message.snapshot;
      return total
        ? t(
            `今天有 ${total} 项安排，已完成 ${done} 项。请在“今日清单”查看。`,
            `Today’s plan: ${done} of ${total} done. Open the daily checklist.`,
          )
        : t(
            '还没有今天的个人计划。可以先记录观察，或请工作人员补充安排。',
            'No plan for today yet. Add an observation or ask staff for the plan.',
          );
    }
    if (message.intent === 'professional')
      return t(
        '这个问题需要专业人员判断。请向医生咨询诊断、恢复情况或用药。',
        'Please ask the clinical team. Your doctor can discuss diagnosis, recovery and medication.',
      );
    if (message.intent === 'question')
      return t(
        '我可以帮你查报告、手表和照护记录。其他问题可以找工作人员。',
        'I can show reports, watch readings and care notes. Ask staff about other questions.',
      );
    return t(message.text, 'Previous care entry saved. Open the related record to check the original.');
  }
  ui.chatText = chatText;
  function chatMessage(m, c) {
    const sender = m.role === 'user';
    const links = {
      report: ['file', '看报告', 'Report', 'my-report'],
      info: ['folder', '补资料', 'Add records', 'my-info'],
      daily:
        m.intent === 'care' && m.snapshot?.total
          ? ['calendar', '今日清单', 'Daily checklist', 'care-home/checklist']
          : ['edit', '记一笔', 'Daily note', 'care-note'],
      handoff: ['phone', '联系工作人员', 'Contact staff', 'care-help'],
      learning: ['book', '照护知识', 'Care topics', 'care-learning'],
      alert: ['watch', '看手表', 'Watch', 'care-watch'],
    };
    const actions =
      sender || m.intent === 'urgent'
        ? []
        : m.intent === 'device'
          ? ['alert', 'handoff']
          : m.intent === 'help'
            ? ['handoff']
            : m.intent === 'professional' || m.intent === 'question'
              ? ['handoff']
              : (m.actions || []).slice(0, 2);
    const ai = !sender && m.intent === 'family-model';
    const text = ai ? m.text : chatText(m, c);
    const body =
      m.role === 'assistant'
        ? `<div class="assistant-md">${renderMarkdown(text)}</div>`
        : `<p>${h(text)}</p>`;
    return `<article class="v-bubble ${sender ? 'v-user' : ''}">${sender ? '' : pic('assistant')}<div>
      ${ai ? `<p class="v-muted">${t('AI 整理 · 请对照原始记录核实', 'AI summary · Check the original records')} · ${h(m.model)}</p>` : ''}
      ${body}${ai && m.modelContext && model ? model.sources(m) : ''}
      ${
        actions.length
          ? `<div class="v-row">${actions
              .filter((a) => links[a])
              .map((a) => {
                const [s, cn, en, route] = links[a];
                return btn(
                  s,
                  t(cn, en),
                  a === 'handoff' && m.intent !== 'help'
                    ? action('handoff', m.id)
                    : a === 'report' && m.reportId
                      ? action('chat-report', m.reportId)
                      : go(route),
                  'soft',
                );
              })
              .join('')}</div>`
          : ''
      }</div></article>`;
  }
  const draft = new Map();
  const draftKey = (c) => `${c.patient.id}@${c.visit.id}`;
  const recordTypes = [
    [
      'clinical',
      '病历',
      'Clinical notes',
      /病历|出院|入院|病程|discharge|admission|clinical notes/i,
      '出院小结、入院记录都选「病历」。可以写下住院经过或最近的变化。',
      'Choose Clinical notes for a discharge summary or admission record. Add a short note about recent changes.',
    ],
    [
      'eeg',
      '脑电图 EEG',
      'EEG',
      /脑电|eeg|electroenceph/i,
      '标题有“脑电图”或“EEG”，选「脑电图」。把报告上的结论填进「写文字」。',
      'Choose EEG for an electroencephalogram. Use Add text for the findings.',
    ],
    [
      'mri',
      '磁共振 MRI',
      'MRI',
      /磁共振|核磁|mri|\bmr\b|dti|flair/i,
      '标题有“核磁”“磁共振”或“MRI”，选「磁共振」。不知道具体类型可以选「不清楚」。',
      'Choose MRI for a magnetic resonance scan. If you do not know the scan type, choose Not sure.',
    ],
    [
      'pet',
      'PET 检查',
      'PET',
      /pet|正电子/i,
      '标题有“PET”或“PET/CT”，选「PET 检查」。只有“CT”字样时请先核对。',
      'Choose PET if the title says PET or PET/CT. CT alone is a different label.',
    ],
    [
      'CRS-R',
      'CRS-R',
      'CRS-R',
      /crs[\s‑–-]*r|昏迷恢复量表/i,
      '找一下表头的“CRS-R”。选同名卡片，点「录入评分」，照抄已有分项，空白项不用猜。',
      'Look for CRS-R in the heading. Choose Enter scores and copy the recorded items. Leave missing ones blank.',
    ],
    [
      'SECONDs',
      'SECONDs',
      'SECONDs',
      /seconds|简短意识评估/i,
      '表头有“SECONDs”，就选同名卡片。点「录入评分」，按原表填写等级和已有的 Index。',
      'Choose SECONDs if it appears in the heading. Copy the level and the Index if recorded.',
    ],
  ];
  let guide = null;
  handlers['record-guide'] = () => {
    guide = { id: familyContext().patient.id, key: '' };
    show('care-assistant');
  };
  window.addEventListener('hashchange', () => {
    if (currentRoute() !== 'care-assistant') guide = null;
  });
  handlers['guide-choice'] = (key) => {
    if (!guide) return;
    if (key === 'exit') guide = null;
    else guide.key = key;
    legacyHooks.render();
  };
  const guideMatch = (q) => {
    const found = recordTypes.filter((r) => r[3].test(q));
    return found.length === 1 ? found[0][0] : 'unknown';
  };
  function recordGuide() {
    const row = recordTypes.find((r) => r[0] === guide.key);
    const answer = row
      ? t(row[4], row[5])
      : guide.key
        ? t(
            '只看这些字还不能确定。请对照报告标题，或点下方按钮请工作人员帮忙。',
            'I cannot identify a single match. Check the heading or ask staff below.',
          )
        : t(
            '先看看报告最上面一行。点一下您看到的名称，或输入标题里的几个字。',
            'Look at the heading on your report. Tap a matching name or type a few words from the title.',
          );
    return `<section class="v-box v-stack guide-chat">
      <h2>${t('这份资料该选哪一项？', 'Which record should I choose?')}</h2>
      <div class="v-row">${recordTypes.map((r) => btn('', t(r[1], r[2]), action('guide-choice', r[0]), row === r ? 'solid' : 'soft')).join('')}</div>
      <p class="v-hint" role="status">${pic('assistant')}${h(answer)}</p>
      <form id="v-chat" class="v-row" data-ui-form="chat">${area('question', '', t('例如，头颅核磁检查', 'For example, brain MRI'), `aria-label="${t('资料标题', 'Record title')}" required maxlength="150"`)}${submit('v-chat', t('问助手', 'Ask'), 'chat')}</form>
      <div class="v-row">${btn('folder', t('返回传资料', 'Back to records'), go('my-info'), 'solid')}${btn('chat', t('问其他问题', 'Other questions'), action('guide-choice', 'exit'))}${btn('phone', t('仍不确定？联系工作人员', 'Still unsure? Ask staff'), action('help-topic', '请帮我看报告'), 'plain')}</div>
    </section>`;
  }
  register('care-assistant', () => {
    const c = familyContext(),
      messages = familyMessages(c.patient.id).filter((m) => !m.visitId || m.visitId === c.visit.id);
    if (guide?.id === c.patient.id) return intro('care-assistant', 'assistant') + recordGuide();
    if (import.meta.env.CARE_LOCAL_TRIAL || hostedAgentEnabled()) model ??= createFamilyModel(ui);
    const { unread, open } = ui.messageSummary(c.patient.id);
    const updates = unread
      ? btn('chat', t(`${unread} 条新消息`, `${unread} unread`), action('inbox-open'), 'soft')
      : open
        ? ui.progressLink()
        : '';
    return `${intro('care-assistant', 'assistant')}
      ${model?.panel(c) || ''}
      ${state.preferences?.shortcuts === false ? '' : `<div class="v-asks">${questions.map(([art, cn, en, short, shortEn], i) => `<button type="button" title="${t(cn, en)}" ${action('ask', i)}>${pic(art)}<strong>${t(short, shortEn)}</strong></button>`).join('')}</div>`}
      <section class="v-box v-stack assistant-conversation">
        ${
          messages.length
            ? `<div class="v-thread" role="log" aria-live="polite">${messages
                .slice(-18)
                .map((m) => chatMessage(m, c))
                .join('')}</div>`
            : ''
        }
        <form id="v-chat" class="v-row" data-ui-form="chat">${area('question', draft.get(draftKey(c)), t('想问什么？', 'What would you like to ask?'), `aria-label="${t('输入问题', 'Question')}" required maxlength="1000"`)}${submit('v-chat', t('发送', 'Send'), 'chat')}</form>
        <div class="v-end assistant-contact">${updates}${btn('phone', t('联系工作人员', 'Contact staff'), ui.admin() ? go('care-help') : action('handoff'), 'plain')}</div>
      </section>
      ${ui.careCoach(c)}`;
  });
  function ask(question) {
    if (ui.staff() || !question) return;
    const c = familyContext();
    const clearDraft = () => draft.delete(draftKey(c));
    if (!guide && !localCareIntent(question) && model?.ask(question, clearDraft)) return;
    clearDraft();
    if (guide?.id === c.patient.id) {
      const intent = legacyHooks.routeCareQuestion(question);
      if (!['urgent', 'professional'].includes(intent)) {
        guide.key = guideMatch(question);
        legacyHooks.render();
        return;
      }
      guide = null;
    }
    askCareQuestion(question);
    const log = document.querySelector('.v-thread');
    if (log) log.scrollTop = log.scrollHeight;
  }
  document.addEventListener('input', (e) => {
    if (!guide && e.target.closest('#v-chat')) draft.set(draftKey(familyContext()), e.target.value);
  });
  handlers.ask = (i) => {
    const q = questions[Number(i)];
    if (q) ask(t(q[1], q[2]));
  };
  forms.chat = (f, v) => {
    if (v('question')) ask(v('question'));
    else ui.error(t('请输入问题', 'Enter a question'), f.elements.question);
  };
  handlers.handoff = (id) => {
    const c = familyContext();
    const question = id
      ? familyMessages(c.patient.id).find((m) => m.id === id && m.visitId === c.visit.id)?.question
      : draft.get(draftKey(c))?.trim();
    ui.openFamilyHelp({ question });
  };
  handlers['chat-report'] = (id) => {
    const c = familyContext();
    if (c.report?.id === id) show('my-report');
    else if (c.reports.some((r) => r.id === id)) handlers['old-report'](id);
    else legacyHooks.toast(t('请先选择对应的资料日期', 'Select the original visit first'));
  };
  register(
    'care-learning',
    () => `${intro('care-learning', 'book')}${ui.observationLesson()}
    <div class="v-tiles">${topics.map(([id, art, cn, en], i) => tile(art, cn, en, action('topic', id), ['mint', 'butter', 'sky', 'peach', 'aqua', 'lilac'][i])).join('')}</div>
    ${hint(t('点开图片看照护提示。具体操作请按医护人员为您家人制定的计划进行。', 'Choose a picture for a tip. Follow your family member’s care plan.'))}`,
  );
  handlers.topic = (key) => {
    const item = topics.find((r) => r[0] === key);
    if (!item) return;
    const [, art, cn, en, type] = item;
    const plan = type === 'temperature' || type === 'plan';
    ui.modal(
      t(cn, en),
      `<div class="v-empty">${pic(art)}<p>${h(t(...tips[key]))}</p></div>`,
      '',
      '',
      btn(
        plan ? 'edit' : 'phone',
        plan ? t('记一笔', 'Daily note') : t('联系工作人员', 'Contact staff'),
        go(plan ? 'care-note' : 'care-help/request'),
        'solid',
      ),
    );
  };
}
export { registerAssistant };
