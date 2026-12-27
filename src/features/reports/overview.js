import { imagingKinds } from '../../config/imaging.js';
import { dialog } from '../../core/dom.js';
import { currentPanel, currentRoute } from '../../core/navigation.js';
import { legacyHooks } from '../../core/hooks.js';
import { demoWorkspace, state } from '../../data/store.js';
import { assessmentTotal, CRS_R_FIELDS } from '../assessments/scoring.js';
import { assessmentWhen, compareAssessments } from '../assessments/visits.js';
import { patientDailyRecords } from '../../legacy/companion.js';
import { familyContext } from '../../legacy/portal.js';
import { sourceDifference, openProfessionalWorkspace } from '../../legacy/professional.js';
import { inReportWindow, includesFunctionalMRI } from './inputs.js';
import { staffContext } from '../../legacy/staff.js';
import { registerAdminDetail } from './admin-detail.js';

function registerReports(ui) {
  const {
    t,
    h,
    staff,
    ctx,
    home,
    action,
    go,
    btn,
    tag,
    pic,
    icon,
    more,
    hint,
    modal,
    handlers,
    empty,
    register,
    intro,
    visits,
    label,
  } = ui;
  const version = (r) => t(`第 ${r.version} 版`, `Version ${r.version}`);
  function success(title, content, r) {
    legacyHooks.openDialog(
      h(title),
      `<div class="v-area v-empty v-saved">${icon('ok', 68)}<p>${content}</p>
      ${r ? `<p class="v-muted">${t('初步综合报告', 'Preliminary summary')} · ${version(r)}</p>` : ''}
      <div class="v-row">${btn('home', t('回首页', 'Home'), go(home()), r ? '' : 'solid')}${r ? btn('file', t('看报告', 'View report'), go(staff() ? 'work-reports' : 'my-report'), 'solid') : ''}</div></div>`,
    );
    dialog.querySelector('.dialog-header button').setAttribute('aria-label', t('关闭', 'Close'));
  }
  function outcomeName(status) {
    const names = {
      alive: ['已核实存活', 'Confirmed alive'],
      unknown: ['待核实', 'Unconfirmed'],
      'death-reported': ['收到死亡报告，待核实', 'Death reported, to verify'],
      'deceased-verified': ['已核实死亡', 'Death verified'],
    };
    return t(...(names[status] || names.unknown));
  }
  function assessmentLabel(a) {
    const total = assessmentTotal(a);
    return total === null
      ? t('缺项，无总分', 'Incomplete · No total')
      : a.type === 'CRS-R'
        ? `${total} / 23`
        : `${t('等级', 'Level')} ${total}${a.index == null || a.index === '' ? '' : ' · Index ' + a.index}`;
  }
  function sourceLabel(s) {
    if (s.title === '家属日常照护记录') return label(s.title);
    if (s.text?.startsWith('已有结果描述：[MRI ?]')) return ui.nameOf('unknown');
    if (s.title.startsWith('MRI ·'))
      return ui.nameOf(
        Object.keys(imagingKinds).find((k) => imagingKinds[k].title === s.title) || 'other',
      );
    return label(s.title);
  }
  function sourceBody(s) {
    // Keep all free text in the source language. Translate only the template around it.
    const raw = s.text || '';
    if (s.title === '家属日常照护记录' && s.observationView) {
      const r = s.observationView;
      return `${ui.noteText(r)}${r.temperature !== null ? ` · ${t('手测体温', 'Body temperature')} ${r.temperature} °C` : ''}`;
    }
    if (!s.assetId) return raw;
    if (raw.startsWith('已登记') && raw.includes('，资料层级为')) {
      const details = raw.slice(raw.indexOf('。') + 1);
      const tail = details ? t('', ' Original details · ' + details) : '';
      return t(raw, `${sourceLabel(s)} · ${label(s.type)}. Listed only.${tail}`);
    }
    return t(
      raw,
      raw.replace(/^已有结果描述：/, '').replace('；处理流程／模型版本：', ' · Processing version '),
    );
  }
  function sourceCredit(s) {
    const parts = s.source.split(' · ');
    return [
      label(parts[0]),
      ...parts.slice(1).map((p) => t(p, p.replace(/^来源版本/, 'Source version '))),
    ].join(' · ');
  }
  const originalSources = legacyHooks.informationSources;
  legacyHooks.informationSources = (patientId, visitId, draft) => {
    const result = originalSources(patientId, visitId, draft);
    for (const s of result.sources.filter((s) => s.title === '家属日常照护记录')) {
      const row = patientDailyRecords(patientId, visitId).find((d) => s.source.endsWith(' · ' + d.id));
      if (row?.selections)
        s.observationView = {
          selections: row.selections,
          detail: row.detail,
          temperature: row.temperature,
        };
    }
    return result;
  };
  function sourceList(r) {
    return r.sources
      .map(
        (s, i) => `<article class="v-source v-line">
      ${pic(s.group === 'clinical' ? 'note' : s.group)}
      <div><b>${h(sourceLabel(s))}</b><p>${h(sourceBody(s))}</p>
        <p class="v-muted">${h(s.date)} · ${t('来源', 'Source')} ${i + 1} · ${h(sourceCredit(s))}</p></div></article>`,
      )
      .join('');
  }
  function overview(r, compact = false) {
    const scales = r.assessmentSnapshot || [],
      crs = scales.filter((a) => a.type === 'CRS-R').sort(compareAssessments);
    const types = [
      ['clinical', t('病历', 'History')],
      ['eeg', 'EEG'],
      ['mri', 'MRI'],
      ['pet', 'PET'],
    ];
    const missing = types
      .filter(([g]) => !r.sources.some((s) => s.group === g && s.title !== '家属日常照护记录'))
      .map((x) => x[1]);
    const fmri = includesFunctionalMRI(r, demoWorkspace);
    if (!fmri && demoWorkspace) missing.push('fMRI');
    if (!crs.length) missing.push('CRS-R');
    if (!scales.some((a) => a.type === 'SECONDs')) missing.push('SECONDs');
    const status = [
      compact && crs.length ? `CRS-R × ${crs.length}` : '',
      scales.some((a) => a.type === 'SECONDs') ? 'SECONDs' : '',
      fmri ? 'fMRI' : '',
      missing.length
        ? t('未收录 ', 'Not included: ') + missing.join(' / ')
        : t('病历和检查资料已收录', 'History and tests included'),
    ]
      .filter(Boolean)
      .join(' · ');
    if (compact) return `<small class="case-line">${h(status)}</small>`;
    const totals = crs.map(assessmentTotal).filter(Number.isFinite);
    const period =
      crs.length &&
      crs.every(
        (a) =>
          Date.parse(r.referenceDate) - Date.parse(a.date) <= 518400000 && a.date <= r.referenceDate,
      );
    const range =
      totals.length > 1
        ? t(
            `，总分在 ${Math.min(...totals)} 至 ${Math.max(...totals)} 分之间`,
            ` with scores ranging from ${Math.min(...totals)} to ${Math.max(...totals)}`,
          )
        : '';
    return `<section class="case-summary"><b>${t('本次资料概览', 'At a glance')}</b>
      ${
        crs.length
          ? `<p>${period ? t('截至本次记录日的 7 天内，', 'In the 7 days ending on this visit date, ') : ''}${t(`共记录 ${crs.length} 次 CRS-R 评估${range}。`, `${crs.length} CRS-R assessments were recorded${range}.`)}</p>
`
          : ''
      }
      ${staff() ? `<p>${h(status)}</p>` : missing.length ? `<p>${t('如有以下资料，可以补充', 'If available, you can add')} · ${h(missing.join(' / '))}</p>` : ''}</section>`;
  }
  const findings = (r) =>
    r.sources.filter(
      (s) => s.title !== '家属日常照护记录' && !s.text?.startsWith('已登记') && s.text?.trim(),
    );
  const block = (symbol, cn, en, body) =>
    `<section class="family-finding"><h3>${icon(symbol)} ${t(cn, en)}</h3>${body}</section>`;
  function visitQuestions(r) {
    const rows = r.assessmentSnapshot || [],
      shown = findings(r);
    const questions = [];
    if (rows.length)
      questions.push(
        t(
          '结合这几天的表现，下一次评估时要特别留意哪些反应？',
          'Which responses should we watch for before the next assessment?',
        ),
      );
    if (shown.some((s) => s.group === 'eeg'))
      questions.push(
        t(
          '做脑电图时的清醒程度，会影响这次结果吗？',
          'Could alertness during the EEG have affected the findings?',
        ),
      );
    if (shown.some((s) => ['pet', 'mri'].includes(s.group)))
      questions.push(
        t(
          '影像报告里的发现，和我们平时观察到的反应有什么联系？',
          'How do the imaging findings relate to the responses we see at home?',
        ),
      );
    if (!questions.length)
      questions.push(
        t('下次复诊前，我们可以记录哪些变化？', 'What changes should we record before the next visit?'),
      );
    return block(
      'chat',
      '下次复诊，可以问医生什么？',
      'Questions for the next visit',
      `<ul>${questions.map((q) => `<li>${h(q)}</li>`).join('')}</ul>`,
    );
  }
  function familyGuide(r) {
    const rows = r.assessmentSnapshot || [],
      parts = [];
    for (const type of ['CRS-R', 'SECONDs']) {
      const all = rows.filter((x) => x.type === type).sort(compareAssessments);
      if (!all.length) continue;
      const now = all.at(-1),
        before = all.at(-2);
      const display = (a) =>
        `${h(assessmentWhen(a))} · ${h(assessmentLabel(a))}${a.reviewed ? '' : t('（待核对）', ' (pending review)')}`;
      let note = '';
      if (before && type === 'CRS-R' && [now, before].every((a) => assessmentTotal(a) !== null)) {
        const names = ['Hearing', 'Vision', 'Movement', 'Oral / verbal', 'Communication', 'Arousal'];
        const changes = CRS_R_FIELDS.flatMap(([k, cn], i) =>
          before.scores[k] === now.scores[k]
            ? []
            : [`${t(cn, names[i])} ${before.scores[k]} → ${now.scores[k]}`],
        );
        note = changes.join(' · ') || t('六项评分与上次相同。', 'All six scores are unchanged.');
      }
      if (before && type === 'SECONDs' && now.seconds?.summary) note = t(...now.seconds.summary);
      parts.push(
        `<p><strong>${type}</strong> · ${before ? display(before) + ' → ' : ''}${display(now)}</p>${before ? (note ? `<p>${h(note)}</p>` : '') : `<p>${t('本次报告只有一次该量表的记录，暂时无法比较。', 'This report has only one entry for this scale.')}</p>`}`,
      );
    }
    const shown = findings(r);
    return (
      block(
        'time',
        '和上次相比，有哪些变化？',
        'What changed since the last assessment?',
        parts.join('') ||
          `<p>${t('暂时没有量表评分可以比较。', 'No assessment scores are available to compare.')}</p>`,
      ) +
      block(
        'file',
        '各项检查发现了什么？',
        'What do the records say?',
        shown.map((s) => `<p><b>${h(sourceLabel(s))}</b><br>${h(sourceBody(s))}</p>`).join('') ||
          `<p>${t('还没有检查结论。有报告时，可以在「传资料」里补充。', 'No findings entered yet. Add them in Add records when available.')}</p>`,
      )
    );
  }
  function reportContent(r, forFile = false) {
    const groups = [...new Set(r.sources.map((x) => x.group))];
    const dates = [...new Set(r.sources.map((x) => x.date))].sort();
    const missing = ['clinical', 'eeg', 'mri', 'pet'].filter((x) => !groups.includes(x)).map(ui.nameOf);
    const scales = r.assessmentSnapshot || [],
      outcomes = r.outcomeSnapshot || [];
    const count = r.sources.length;
    const checks = r.sections.find((section) => section.title === '资料范围与核对点')?.paragraphs || [];
    const messages = checks.map(({ text, sourceIds }) => {
      const n = text.match(/\d+/)?.[0] || '';
      if (text.startsWith('本次资料中尚未包含'))
        return t(`暂未提供${missing.join('、')}。`, `Not provided yet: ${missing.join(', ')}.`);
      if (text.startsWith('同患者其他日期') || text.includes('份量表未纳入'))
        return t(text, `Check dates and visits for ${n} assessment(s) omitted from this report.`);
      if (text.startsWith('另有'))
        return t(text, `Check permission or visit details for ${n} other record(s).`);
      if (text.includes('仍需核对'))
        return t(
          text,
          `Some details for ${sourceIds.map((id) => sourceLabel(r.sources.find((s) => s.id === id) || { title: 'Report' })).join(', ')} need checking.`,
        );
      return t(text, 'Compare the source records and dates before sharing.');
    });
    const summary = `<div class="v-summary">
      ${groups.map((g) => `<span>${pic(g === 'clinical' ? 'note' : g)}${h(g === 'clinical' ? t('病历与照护', 'Health and care') : ui.nameOf(g))}</span>`).join('')}
      ${scales.length ? `<span>${pic('notes')}${t('评估', 'Scores')} × ${scales.length}</span>` : ''}
      ${outcomes.length ? `<span>${pic('call')}${t('随访', 'Calls')} × ${outcomes.length}</span>` : ''}</div>`;
    function observations(a) {
      if (a.type !== 'SECONDs') return '';
      const title = t('查看行为记录', 'View observations');
      if (ui.admin()) return more(title, ui.secondsDetail(a, scales), false, 'file');
      const present = state.assessments.some(
        (x) =>
          x.id === a.id &&
          x.patientId === r.patientId &&
          (!x.visitId || x.visitId === r.visitId) &&
          x.score === a.score &&
          assessmentWhen(x) === assessmentWhen(a),
      );
      return present ? btn('file', title, action('scale-detail', a.id), 'soft') : '';
    }
    const detail = [
      ...scales.map(
        (a) =>
          `<article class="v-line"><b>${h(a.type)} · ${h(assessmentLabel(a))}</b><p>${h(assessmentWhen(a))} · ${h(label(a.source))} · ${h(ui.examinerLabel(a))} · ${a.reviewed ? t('已核对', 'Reviewed') : t('待核对', 'To check')}</p>${observations(a)}</article>`,
      ),
      ...outcomes.map(
        (o) =>
          `<article class="v-line"><b>${h(outcomeName(o.vital))}</b><p>${h(o.date)} · ${h(label(o.source))} · ${h(o.notes)}</p></article>`,
      ),
    ].join('');
    const patient = h(staff() ? ui.patientOption(r.patientId) : ui.displayName());
    const heading = t('初步综合报告', 'Preliminary summary');
    const visit = h(label(r.visitLabel)) + ' · ' + h(r.referenceDate);
    return `<article class="v-box v-stack">
      <div class="v-between"><h2>${heading}</h2>${tag(version(r))}</div>
      <p class="v-muted">${ui.browsingFiles() ? visit : patient + ' · ' + visit}</p>
      ${summary}
      ${overview(r)}
      ${ui.crsTrend(r.assessmentSnapshot || [])}
      ${ui.secondsTrend(r.assessmentSnapshot || [])}
      ${staff() ? '' : familyGuide(r)}
      ${!staff() && forFile ? visitQuestions(r) : ''}
      ${dates.some((d) => d !== r.referenceDate) ? hint(t(`本次资料日期为 ${dates.join('、')}，请和档案日期核对。`, `Check the record dates (${dates.join(', ')}) against the visit date.`), true) : ''}
      ${count ? more(t(`已有资料和来源（${count}）`, `Records and sources (${count})`), sourceList(r), staff() || forFile, 'folder') : ''}
      ${detail ? more(t('评估和随访', 'Assessments and follow-up'), detail, staff() || forFile, 'notes') : ''}
      ${staff() && checks.some((c) => !c.text.startsWith('现有描述已按来源整理')) ? more(t('还需核对什么？', 'What needs checking?'), messages.map((msg) => `<p>${h(msg)}</p>`).join(''), forFile, 'question') : ''}
      ${staff() ? more(t('生成信息', 'Report details'), `<p>${h(r.id)} · ${h(r.generatedAt || r.generatedDate)}</p><p>${t('资料按患者和记录日期归在一起。原文按所填语言保留。', 'Records are grouped by patient and visit. Entries stay in their original language.')}</p>`, forFile, 'time') : ''}
      <small class="v-muted">${t('本报告汇总已有资料，不能代替医生诊断。', 'This summary does not replace a medical diagnosis.')}</small></article>`;
  }
  function available(c) {
    return (
      legacyHooks.informationSources(c.patient.id, c.visit.id, c.draft).sources.length > 0 ||
      c.assessments.some((a) => inReportWindow(a, c.visit, state.imaging.visits)) ||
      state.outcomeRecords.some((o) => o.patientId === c.patient.id && o.date <= c.visit.date)
    );
  }
  function differenceText(diff) {
    if (!diff) return '';
    const kinds = [
      ['added', '新增', 'Added'],
      ['changed', '修改', 'Edited'],
      ['reviewed', '已核对', 'Reviewed'],
      ['removed', '移除', 'Removed'],
    ];
    const parts = kinds.flatMap(([key, cn, en]) => {
      const rows = diff[key] || [];
      if (!rows.length) return [];
      const names = [
        ...new Set(
          rows.map((title) => (title === '随访' ? t('随访', 'Follow-up') : sourceLabel({ title }))),
        ),
      ];
      const short =
        names.length > 2 ? names.slice(0, 2).join(t('、', ', ')) + '…' : names.join(t('、', ', '));
      return [
        t(
          cn + ' ' + short + (rows.length > 1 ? '（' + rows.length + ' 条）' : ''),
          en + ' ' + short + (rows.length > 1 ? ' (' + rows.length + ')' : ''),
        ),
      ];
    });
    return parts.length
      ? t('较上版 · ', 'Since the previous version · ') + parts.join(' · ')
      : t('资料关联信息已更新', 'Record details updated');
  }
  function reportPanel(c) {
    if (ui.admin() && currentRoute() === 'work-patient') {
      return c.reports.length
        ? savedReportPanel(c)
        : empty('report', t('本次暂无已保存的报告', 'No saved report for this visit'));
    }
    const r = c.report,
      matching = c.matchingReport || c.matching,
      ready = available(c);
    const build = btn(
      'notes',
      r ? t('更新报告', 'Update report') : t('生成报告', 'Make report'),
      action('summarize'),
      'solid',
    );
    const add = btn(
      'edit',
      t('先写一句情况', 'Start with a note'),
      action('entry', 'clinical'),
      'solid',
    );
    if (!r)
      return empty(
        'report',
        ready ? t('有资料了，可以生成报告', 'Ready to make a report') : t('还没有报告', 'No report yet'),
        ready
          ? t('不需要等所有检查做完。', 'You can start with partial information.')
          : t('写一条近况或检查结果就可以。', 'Add a health note or a test result to start.'),
        (ready ? build : add) +
          (staff() ? '' : btn('camera', t('传资料', 'Add records'), go('my-info'))),
      );
    const previous = c.reports.find((row) => row.id === r.update?.previousReportId);
    const diff = previous ? sourceDifference(previous, r) : r.update?.difference;
    return `<div class="v-between v-report-state">
      <div>${matching ? tag(t('已是最新版', 'Up to date')) : tag(t('资料有变，以下是旧版', 'Changes pending · Previous version'), 'warm')}
        ${diff && r.version > 1 ? `<span class="v-muted"> ${h(differenceText(diff))}</span>` : ''}</div>
      <div class="v-row">${!matching ? (ready ? build : add) : ''}${btn('save', t('导出报告', 'Export'), action('export', r.id))}</div></div>
      ${reportContent(r)}
      ${
        c.reports.length > 1
          ? more(
              t(`查看历史版本（${c.reports.length}）`, `Version history (${c.reports.length})`),
              c.reports
                .slice()
                .reverse()
                .map(
                  (item) =>
                    `<div class="v-line v-between"><span>${version(item)}${staff() ? ' · ' + h(item.generatedAt || item.generatedDate) : ''}</span>${btn('file', t('查看', 'Open'), action('old-report', item.id))}</div>`,
                )
                .join(''),
              false,
              'time',
            )
          : ''
      }
      ${staff() ? '' : `<div class="v-row report-actions">${btn('plus', t('补资料', 'Add records'), go('my-info'))}${btn('chat', t('问助手', 'Ask assistant'), go('care-assistant'), 'soft')}</div>`}`;
  }
  handlers.summarize = () => {
    const c = ctx(),
      result = legacyHooks.getInformationReport(c.patient.id, c.visit.id, c.draft);
    if (!result) {
      legacyHooks.toast(t('先写一条情况', 'Add a note first'));
      return;
    }
    legacyHooks.save();
    legacyHooks.render();
    legacyHooks.toast(
      result.reused ? t('已打开原报告', 'Opened saved report') : t('已生成报告', 'Report ready'),
    );
  };
  // The patient timeline can open an earlier visit without changing the selected visit.
  function selectedReport(id) {
    const c = ctx();
    const records = staff() ? state.informationReports : c.reports;
    return records.find((r) => r.id === id && r.patientId === c.patient.id);
  }
  handlers['old-report'] = (id) => {
    const r = selectedReport(id);
    if (!r) return;
    modal(
      version(r),
      reportContent(r) + (!staff() ? visitQuestions(r) : ''),
      '',
      '',
      ui.admin() ? '' : btn('save', t('导出此版', 'Export this version'), action('export', id)),
    );
  };
  handlers.export = (id) => {
    const r = selectedReport(id);
    if (!r) return;
    const html = `<!doctype html><html lang="${t('zh-CN', 'en')}"><head><meta charset="UTF-8"><meta name="viewport" content="width=device-width, initial-scale=1"><title>${h(staff() ? ui.patientOption(r.patientId) : ui.displayName())} · ${version(r)}</title><style>body{font:17px/1.7 system-ui,sans-serif;max-width:800px;margin:2rem auto;padding:0 1.2rem;color:#163c39}h2{margin:0}svg,.v-art,.v-graphic{display:none}summary{font-weight:700;color:#116859}details,.v-hint{margin:1rem 0;border-top:1px solid #cadeda;padding-top:.8rem}.v-summary span,.v-tag{display:inline-block;padding:.3rem .55rem;background:#e4f4ed;margin:.3rem;border-radius:8px}.v-source p{white-space:pre-wrap;overflow-wrap:anywhere;margin:0}.v-source{margin:1rem 0}.v-muted{color:#516c68;font-size:15px}</style></head><body>${reportContent(r, true)}</body></html>`;
    const url = URL.createObjectURL(new Blob([html], { type: 'text/html;charset=utf-8' })),
      a = document.createElement('a');
    a.href = url;
    a.download = `${staff() ? r.patientId : ui.displayName()}-v${r.version}-${t('zh', 'en')}.html`;
    a.click();
    setTimeout(() => URL.revokeObjectURL(url), 1000);
  };
  const savedReportPanel = registerAdminDetail(ui, reportContent, version, (previous, r) =>
    differenceText(previous ? sourceDifference(previous, r) : r.update?.difference),
  );
  register('my-report', () => {
    const c = familyContext();
    const body =
      currentPanel() === 'prepare' ? ui.familyPrepare(c) : ui.familyRelease(c) + reportPanel(c);
    return intro('my-report', 'report') + visits(c) + body;
  });
  register('work-reports', () => {
    const c = staffContext();
    const header = intro('work-reports', 'report');
    const controls = visits(c, true);
    if (currentPanel() === 'ask')
      return (
        header +
        controls +
        (ui.staffAssistant(c, true) ||
          hint(
            t('当前账号或患者暂不可用 AI 问答。', 'AI Q&A is unavailable for this account or patient.'),
          ))
      );
    if (currentPanel() === 'agents') return header + controls + ui.agentWorkspace(c, true);
    const content =
      header +
      controls +
      '<section class="v-stack" id="v-report-result">' +
      reportPanel(c) +
      '</section>';
    if (ui.admin()) return content;
    const latest = new Map();
    for (const r of state.informationReports) latest.set(`${r.patientId}:${r.visitId}`, r);
    const library = `      ${latest.size ? more(t('报告列表', 'Report library'), (demoWorkspace ? [...latest.values()].sort((a, b) => a.patientId.localeCompare(b.patientId)) : Array.from(latest.values()).reverse()).map((r) => `<div class="v-line v-between"><span>${h(staff() ? ui.patientOption(r.patientId) : ui.displayName())} · ${h(r.referenceDate)} · ${version(r)}${overview(r, true)}</span>${btn('file', t('打开', 'Open'), action('report-pick', r.id))}</div>`).join(''), false, 'folder') : ''}`;
    return content + library;
  });
  handlers['report-pick'] = (id) => {
    if (!staff()) return;
    const r = state.informationReports.find((r) => r.id === id);
    if (!r) return;
    openProfessionalWorkspace(r.patientId, r.visitId);
    requestAnimationFrame(() => document.querySelector('#v-report-result')?.scrollIntoView());
  };
  Object.assign(ui, {
    visitQuestions,
    reportPanel,
    version,
    success,
    available,
    assessmentLabel,
    outcomeName,
  });
}
export { registerReports };
