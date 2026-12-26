import { eligible } from '../staff/schedule.js';
import { releaseKey } from '../staff/care-review-sources.js';
import { openCareDecisions, sourceKey } from '../staff/care-review.js';
import { state } from '../../data/store.js';
import { dialog } from '../../core/dom.js';
import { renderMarkdown } from '../../ui/markdown.js';
import { compose, contrast, signReport, signedReports, synthesis } from './releases.js';
import { installStaffAssistant } from './staff-assist.js';

export function registerAgents(ui) {
  const { h, t, btn, action, field, area, input, tick, tag, icon, modal, error, handlers, forms } = ui;
  const lang = () => t('zh', 'en');
  const warning = (rows = []) =>
    rows.some((row) => row.mode === 'computed')
      ? t(
          '本机计算项目已单独标明。其余项目按资料或预置样例汇总。仅供演示，不能替代医生诊断。',
          'Local computations are labeled separately from records and presets. Demo only, not a diagnosis.',
        )
      : t(
          '仅演示预置样例和已核对资料的整理，未运行原始数据分析。不能替代医生诊断。',
          'Demo of preset examples and checked records. No raw analysis or clinical diagnosis.',
        );
  const mode = (x) =>
    x.mode === 'computed'
      ? t('已核对计算结果', 'Reviewed calculation')
      : x.mode === 'sample'
        ? t('预置模拟', 'Preset example')
        : t('资料整理', 'Record summary');
  const status = (x) =>
    ({
      missing: t('无资料', 'Unavailable'),
      pending: t('待核对', 'Pending'),
      failed: t('质控未通过', 'Failed QC'),
      ready: mode(x),
    })[x.status];
  const line = (list, cls = '') => list.map((x) => `<p class="${cls}">${h(x)}</p>`).join('');
  const overview = (rows) =>
    `<div class="agent-overview"><b>${t('多模态综合摘要', 'Multimodal summary')}</b>${line(synthesis(rows, lang()))}</div>`;
  function section(x) {
    return `<section class="agent-section"><h3>${h(x.title)} · ${status(x)}</h3><p>${h(x.summary)}</p>${line(x.findings)}${line(x.limits, 'v-muted')}${x.sources.length ? `<p class="v-muted">${t('来源', 'Sources')} · ${h(x.sources.join(' / '))}</p>` : ''}</section>`;
  }
  function changes(delta) {
    if (!delta.length) return '';
    const diff = delta
      .map(({ before, after }) => {
        const beforeText = before ? [before.summary, ...before.findings, ...before.limits] : [],
          afterText = [after.summary, ...after.findings, ...after.limits];
        const detail = (a, b) => a.filter((x) => !b.includes(x)).join(' · ');
        return `<div class="agent-delta"><b>${h(after.title)}</b>
    <p>${t('上版', 'Previous')} · ${h(before ? status(before) : '—')} · ${h(detail(beforeText, afterText) || before?.summary || '—')}</p>
    <p>${t('本版', 'Current')} · ${status(after)} · ${h(detail(afterText, beforeText) || after.summary)}</p></div>`;
      })
      .join('');
    return `<details class="agent-changes"><summary>${t('对比上次签发', 'Compare with previous release')} · ${h(delta.map((x) => x.after.title).join(' / '))}</summary>${diff}</details>`;
  }
  function stamp(entry) {
    return `<p>${t('模拟医生审核', 'Simulated clinician review')} · ${h(entry.physician)} · ${h(entry.at.replace('T', ' '))} UTC+8</p>
      ${entry.professional ? `<section class="agent-section"><h3>${t('专业版 · 仅供团队查阅', 'Professional note · Team only')}</h3><div class="assistant-md">${renderMarkdown(entry.professional)}</div></section>` : ''}
      <div class="agent-brief"><b>${t('家属简报', 'Family brief')}</b><p>${h(entry.brief)}</p></div>`;
  }
  const title = (v) => t(`第 ${v} 版`, `Version ${v}`);
  const synthesisName = () => t('智能体综合报告', 'Combined agent report');
  const familyNote = () =>
    t(
      '以下资料汇总会随记录更新，请以医生确认的简报为准。',
      'The record summary below updates separately from the reviewed brief.',
    );
  ui.familyRelease = ({ patient, visit }) => {
    if (ui.staff() || (!ui.admin() && (ui.role() !== 'family' || ui.familyId() !== patient.id)))
      return '';
    const versions = signedReports(patient, visit.id);
    const last = versions.at(-1);
    if (!last) return '';
    return `<section id="agent-family" class="agent-brief" data-brief-ref="${h(last.visitId + '#' + last.version)}"><div class="v-between"><h2>${t('医生给家属的简报', 'Reviewed family brief')}</h2>${tag(title(last.version))}</div>
    <p>${h(last.brief)}</p><span class="v-muted">${t('模拟审核', 'Demo review')} · ${h(last.physician)} · ${h(last.at.replace('T', ' '))} UTC+8</span>
    ${
      versions.length > 1
        ? ui.more(
            t('以往简报', 'Earlier briefs'),
            versions
              .slice(0, -1)
              .reverse()
              .map(
                (r) =>
                  `<article class="v-line" data-brief-ref="${h(r.visitId + '#' + r.version)}"><b>${title(r.version)} · ${h(r.at.replace('T', ' '))}</b><p>${h(r.brief)}</p></article>`,
              )
              .join(''),
            false,
            'time',
          )
        : ''
    }
    <span class="v-muted">${familyNote()}</span></section>`;
  };
  function staffContext() {
    if (!ui.staff() || !(ui.admin() || ui.signedInStaff())) return null;
    const { patient, visit } = ui.ctx();
    const d = compose(state, patient.id, visit.id, lang());
    return d ? { ...d, patient, visit } : null;
  }
  const canSign = (d) => !d.current && d.ready.length > 0 && ui.signedInStaff() && !d.patient.archivedAt;
  installStaffAssistant(ui, { staffContext, canSign, review });
  const reviewBtn = () =>
    btn('check', t('医生审核', 'Clinician review'), action('agent-review'), 'solid');

  function careButton(d, release) {
    if (!release || !ui.signedInStaff() || !eligible(d.patient)) return '';
    const pending = openCareDecisions(d.patient).find(
      (row) => sourceKey(row.basis) === releaseKey(release),
    );
    return btn(
      'calendar',
      pending
        ? t('继续照护复核', 'Continue care review')
        : t('依据此版复核照护', 'Review care from this edition'),
      action('agent-care', release.version) +
        ` data-patient="${h(d.patient.id)}" data-visit="${h(d.visit.id)}"`,
      'soft',
    );
  }
  handlers['agent-care'] = (version, button) => {
    const d = staffContext();
    if (
      !d ||
      !ui.signedInStaff() ||
      d.patient.id !== button.dataset.patient ||
      d.visit.id !== button.dataset.visit
    )
      return;
    const release = d.history.find((x) => String(x.version) === version);
    if (!release) return;
    if (dialog.open) dialog.close();
    ui.openCareDecision(d.patient.id, releaseKey(release));
  };
  ui.agentWorkspace = ({ patient, visit }, expanded = false) => {
    const d = staffContext();
    if (!d || d.visit.id !== visit.id || d.patient.id !== patient.id) return '';
    const { rows, ready, current, version, history } = d;
    const other = rows.filter((x) => x.status !== 'ready');
    const card = (x) =>
      `<div class="agent-card" data-agent="${h(x.key)}"><div class="v-between"><b>${h(x.title)}</b>${tag(status(x), 'quiet')}</div><p class="v-muted">${h(x.summary)}</p>${btn('file', t('单项报告', 'Individual report'), action('agent-open', x.key) + ' aria-label="' + h(x.title + ' · ' + t('单项报告', 'Individual report')) + '"', 'soft')}</div>`;
    return `${ui.staffAssistant(d)}<details id="agent-workspace" class="v-box agency" ${expanded ? 'open' : ''}><summary class="v-between"><strong>${icon('chart')}${t('多模态智能体', 'Multimodal agents')} · ${ready.length} ${t('项可用', 'available')}</strong><span>${tag(current ? t('已签发', 'Released') : history.length ? t('有更新，待审核', 'Changes to review') : t('模拟草稿', 'Demo draft'), current ? '' : 'warm')}<span class="agent-arrow" aria-hidden="true"></span></span></summary>
    <div class="v-stack"><span class="v-muted">${warning(rows)}</span>${overview(rows)}${changes(d.changes)}
    <div class="v-row">${ready.length ? btn('file', synthesisName() + ' · ' + title(version), action('agent-open', 'all'), 'soft') : ''}${canSign(d) ? reviewBtn() : ''}${current ? careButton(d, d.latest) : ''}</div>
    <div class="agent-grid">${ready.map(card).join('')}</div>
    ${other.length ? ui.more(t('本次未纳入', 'Not included') + ' (' + other.length + ')', other.map((x) => `<div class="v-line"><b>${h(x.title)} · ${status(x)}</b><p>${h(x.summary)}</p></div>`).join(''), false, 'folder') : ''}
    ${
      history.length
        ? ui.more(
            t('签发记录与版本对比', 'Releases and comparisons'),
            history
              .slice()
              .reverse()
              .map(
                (r) =>
                  `<div class="v-line v-between"><span>${title(r.version)} · ${h(r.at.replace('T', ' '))} · ${h(r.physician)}</span>${btn('file', t('查看签发版', 'Released report'), action('agent-edition', r.version))}</div>`,
              )
              .join(''),
            false,
            'time',
          )
        : ''
    }
    </div></details>`;
  };
  function report(key, v) {
    const d = staffContext();
    if (!d) return;
    const release = v ? d.history.find((x) => String(x.version) === v) : d.current ? d.latest : null;
    if (v && !release) return;
    const rows = release?.reports[lang()] || d.rows;
    const single = rows.find((x) => x.key === key && x.status === 'ready');
    if (!single && key !== 'all') return;
    const version = release?.version || d.version;
    const heard = release ? t('已签发', 'Released') : t('草稿', 'Draft');
    const name = (single?.title || synthesisName()) + ' · ' + title(version) + ' · ' + heard;
    const body = `<p>${h(d.patient.id)} · ${h(release?.date || d.date)}</p><p class="v-muted">${warning(single ? [single] : rows)}</p>
   ${
     single
       ? section(single)
       : overview(rows) +
         changes(contrast(rows, d.history[version - 2]?.reports[lang()])) +
         rows
           .filter((x) => x.status !== 'missing')
           .map(section)
           .join('')
   }
   ${release ? (single ? `<p>${t('随综合报告签发', 'Released with combined report')} · ${h(release.physician)} · ${h(release.at.replace('T', ' '))}</p>` : stamp(release)) : ''}`;
    return { body, name, d, version, release };
  }
  let preview = null,
    approval = null;
  dialog.addEventListener('close', () => {
    if (dialog.open) return;
    approval = null;
    preview = null;
    dialog.querySelector('#agent-sign, #agent-document')?.remove();
  });
  function open(key, v = '') {
    const r = report(key, v);
    if (!r) return;
    preview = { key, v, token: r.d.token };
    modal(
      r.name,
      `<div id="agent-document">${r.body}</div>`,
      '',
      '',
      ui.signedInStaff()
        ? btn('save', t('下载此报告', 'Download report'), action('agent-download'), 'soft') +
            (key === 'all' && r.release ? careButton(r.d, r.release) : '') +
            (!v && key === 'all' && canSign(r.d) ? reviewBtn() : '')
        : '',
    );
  }
  handlers['agent-open'] = (key) => open(key);
  handlers['agent-edition'] = (v) => open('all', v);
  handlers['agent-download'] = () => {
    if (!ui.signedInStaff() || !dialog.open || !preview) return;
    const r = report(preview.key, preview.v);
    if (!r || r.d.token !== preview.token)
      return error(t('资料已变，请重新查看。', 'Records changed. Reopen this report.'));
    const html = `<!doctype html><html lang="${lang()}"><meta charset="utf-8"><meta name="viewport" content="width=device-width,initial-scale=1"><title>${h(r.name)}</title><style>body{font:17px/1.65 system-ui,sans-serif;color:#153e37;max-width:780px;padding:2rem 1rem;margin:auto;overflow-wrap:anywhere}h1{font-size:1.5rem}section{border-top:1px solid #c5dcd4}p{white-space:pre-line}div{padding:1rem;background:#edf7f3}</style><h1>${h(r.name)}</h1>${r.body.replace('<details ', '<details open ')}</html>`;
    const link = document.createElement('a');
    link.href = URL.createObjectURL(new Blob([html], { type: 'text/html;charset=utf-8' }));
    link.download = `${r.d.patient.id}-${r.d.date}-${preview.key}-v${r.version}-${lang()}.html`;
    link.click();
    setTimeout(() => URL.revokeObjectURL(link.href), 1500);
  };
  handlers['agent-review'] = () => review();
  function review(drafts) {
    const d = staffContext();
    if (!d || !canSign(d)) return;
    approval = { token: d.token, valid: drafts?.valid };
    modal(
      t('医生审核与签发', 'Clinician review and release'),
      `<form class="v-stack" id="agent-sign" data-ui-form="agentSign"><b>${h(ui.patientOption(d.patient.id))} · ${h(d.date)} · ${title(d.version)}</b>
    ${overview(d.rows)}${changes(d.changes)}
    ${ui.more(t('核对各项依据', 'Review source details'), d.ready.map(section).join(''), false, 'folder')}
    ${drafts ? ui.hint(t('已带入 AI 草稿。请对照原始资料修改，仅家属简报会分享给家属。', 'AI drafts included. Verify and edit before release. Only the family brief will be shared.'), true) : ''}
    ${field(t('审核医生（模拟）', 'Reviewing clinician (demo)'), input('physician', '', 'required maxlength="60"'))}
    ${drafts?.professional ? field(t('专业版 · 仅供团队查阅（可删去）', 'Professional note · Team only (optional)'), area('professional', drafts.professional, '', 'maxlength="12000"')) : ''}
    ${field(t('给家属的简报（限 600 字）', 'Message for the family (up to 600 characters)'), area('brief', drafts?.brief || '', t('用日常语言说明观察到的变化、局限和照护安排。', 'Describe observations, limitations and next care steps in plain language.'), 'required maxlength="600"'))}
    ${tick('confirm', t('我已核对资料和本次签发内容，确认模拟签发。', 'I checked the sources and all text for this simulated release.'))}
    <span class="v-muted">${drafts ? t('模型仅使用已选文字摘要，未接收原始文件。', 'Only selected summaries were sent to the model. No raw files were sent.') : warning(d.rows)}</span></form>`,
      'agent-sign',
      t('签发家属简报', 'Release family brief'),
    );
  }
  forms.agentSign = (form, val) => {
    const d = staffContext();
    if (!dialog.open || form.id !== 'agent-sign' || !d || !canSign(d) || !approval) return;
    if (approval.valid && !approval.valid())
      return error(t('资料或权限已变，请重新核对。', 'Records or access changed. Check again.'));
    const result = signReport(state, d.patient.id, d.visit.id, ui.signedInStaff(), {
      token: approval.token,
      professional: val('professional'),
      physician: val('physician'),
      brief: val('brief'),
      confirmed: val('confirm') === 'on',
    });
    if (result)
      return error(
        result === 'review'
          ? t('请填写审核信息并确认。', 'Complete and confirm the review.')
          : t('资料或权限已变，请重新核对。', 'Records or access changed. Check again.'),
      );
    approval = null;
    ui.commitWork(t('简报已签发，家属可查看', 'Brief released to family'));
    const box = document.getElementById('agent-workspace');
    if (box) box.open = true;
  };
}
