import { getCollection } from '../collection/model.js';
import { familyUpdates } from './updates.js';
import { state } from '../../data/store.js';
import { familyContext } from '../../legacy/portal.js';
import { legacyHooks } from '../../core/hooks.js';
import { scheduledTime, timelineStamp } from '../staff/schedule.js';
import { assessmentTotal } from '../assessments/scoring.js';

// Only family-facing fields enter this view. Staff assignment and call notes stay in their own timeline.
export function familyEvents(data, id, ui) {
  const { t } = ui,
    items = [];
  function add(category, date, title, text = '', key = '') {
    const at = timelineStamp(date);
    if (at) items.push({ category, at, title, text, ...(key && { key }) });
  }
  const mine = (rows) => rows.filter((r) => r.patientId === id);
  for (const row of mine(data.dailyCareRecords))
    add('care', row.date, t('日常观察', 'Daily observation'), row.observation);
  for (const p of mine(data.personalCarePlans))
    add(
      'care',
      p.date,
      (p.completed ? t('已完成', 'Done') : t('照护计划', 'Care plan')) + ' · ' + p.title,
      p.time,
    );
  for (const a of mine(data.assessments))
    if (a.reviewed) add('results', a.date, a.type, ui.assessmentLabel(a));
  for (const r of mine(data.informationReports))
    add(
      'results',
      r.generatedAt || r.generatedDate || r.referenceDate,
      t('综合报告已更新', 'Report updated'),
      r.referenceDate ? t('资料日期', 'Record date') + ' · ' + r.referenceDate : '',
    );
  for (const r of mine(data.serviceRequests)) {
    add(
      'messages',
      r.createdAt || r.date,
      ui.requestTitle(r),
      r.quickTopic ? ui.requestDetails(r) : r.notes,
    );
    for (const x of r.questions || [])
      add('messages', x.date, t('继续追问', 'Follow-up question'), x.notes);
    for (const x of r.history || []) add('messages', x.date, t('工作人员回复', 'Staff reply'), x.notes);
  }
  for (const update of familyUpdates(data, id, t))
    add(update.type, update.at, update.title, update.body, update.key);
  return items.reverse().sort((a, b) => b.at.localeCompare(a.at));
}

export function registerJourney(ui) {
  const { t, h, btn, go, action, handlers, icon, tag } = ui;
  const filters = [
    ['all', '全部', 'All'],
    ['care', '日常照护', 'Care'],
    ['results', '评估与报告', 'Results'],
    ['messages', '求助与回复', 'Messages'],
  ];
  let filter = 'all',
    limit = 5,
    owner = '';
  const checked = (c) =>
    c.assessments
      .filter((a) => a.reviewed && assessmentTotal(a) !== null)
      .sort((a, b) => a.date.localeCompare(b.date));
  const missing = (c) => {
    const board = getCollection(state, c.patient.id, c.visit.id);
    return ['clinical', 'eeg', 'mri', 'pet']
      .filter(
        (k) => !board?.rows.some((r) => r.key === k && (r.status === 'skipped' || r.status === 'ready')),
      )
      .filter((x) => !c.sources.some((s) => s.group === x))
      .map(ui.nameOf);
  };
  ui.familyRecent = (c) => {
    const scores = checked(c),
      gaps = missing(c);
    const trends = ['CRS-R', 'SECONDs']
      .map((key) => {
        const rows = scores.filter((r) => r.type === key),
          a = rows.at(-1),
          b = rows.at(-2);
        if (!a) return '';
        return `<div class="coord-trend"><b>${key}</b><span>${b ? `${h(b.date)} · ${h(ui.assessmentLabel(b))} → ` : ''}<strong>${h(a.date)} · ${h(ui.assessmentLabel(a))}</strong></span></div>`;
      })
      .join('');
    const missingRecords = gaps.length
      ? `<div class="v-between"><p>${h(c.visit.date || '')} ${t('暂未收录', 'Not on file')} · ${h(gaps.join(t('、', ', ')))}</p>
         ${btn('plus', t('补资料', 'Add records'), go('my-info'), 'soft')}</div>`
      : '';
    const stale = c.report && !c.matchingReport;
    const report = stale
      ? btn('file', t('查看并更新报告', 'Review and update'), go('my-report'), 'soft')
      : '';
    return `<section class="v-box v-stack family-recent"><div class="v-between"><h2>${icon('file')}${t('近期变化', 'Recent changes')}</h2>${report}</div>
      ${missingRecords}
      ${trends || `<p class="v-muted">${t('还没有可比较的已核对评分。', 'No reviewed scores to compare yet.')}</p>`}
    </section>`;
  };
  const context = () =>
    state.portal.mode === 'family' &&
    (ui.admin() || (ui.role() === 'family' && ui.familyId() === state.portal.patientId))
      ? familyContext()
      : null;
  ui.familyPrepare = (c) => {
    const gaps = missing(c);
    return `<section class="v-box v-stack" id="family-prepare"><h2>${icon('calendar')}${t('复诊准备', 'Prepare for a visit')}</h2>
    <h3>${t('可以带上哪些资料？', 'What can I bring?')}</h3>
   <p>${t('带上近期照护记录、已有的检查和评估报告，记下想问的问题。', 'Bring recent care notes, test and assessment reports, and a list of questions.')}</p>
   ${gaps.length ? `<p>${t('如有以下资料，可在「传资料」中补充', 'If available, you can upload')} · ${h(gaps.join(t('、', ', ')))}</p>` : ''}
   ${gaps.length ? btn('plus', t('补资料', 'Add records'), go('my-info'), 'soft') : ''}
   ${ui.visitQuestions({ sources: c.sources, assessmentSnapshot: checked(c) })}</section>`;
  };
  ui.familyJourney = (c) => {
    if (owner !== c.patient.id) {
      owner = c.patient.id;
      filter = 'all';
      limit = 5;
    }
    const items = familyEvents(state, owner, ui).filter(
      (x) => filter === 'all' || x.category === filter,
    );
    return `<section class="v-box v-stack" id="family-history" tabindex="-1"><div class="v-between"><h2>${icon('time')}${t('照护记录', 'Care entries')}</h2>${tag(t('共 ' + items.length + ' 条', items.length + ' entries'))}</div>
    <div class="v-row">${filters.map(([key, cn, en]) => btn('', t(cn, en), action('journey-group', key) + ` aria-pressed="${key === filter}"`, key === filter ? 'solid' : 'soft')).join('')}</div>
    <ol class="family-events">${items
      .slice(0, limit)
      .map(
        (x) =>
          `<li${x.key ? ` data-history-key="${h(x.key)}"` : ''}><time>${h(scheduledTime(x.at))}</time><div><strong>${h(x.title)}</strong>${x.text ? `<p>${h(x.text)}</p>` : ''}</div></li>`,
      )
      .join('')}</ol>
    ${!items.length ? `<p>${t('还没有这类记录。', 'No entries here yet.')}</p>` : items.length > limit ? btn('', t('查看更多', 'Show more'), action('journey-group', 'more'), 'soft') : ''}
   </section>`;
  };
  // A shared update can predate the five visible rows or the selected filter.
  ui.historyEntry = (key) => {
    const c = context();
    if (!c || ui.role() !== 'family') return;
    const rows = familyEvents(state, c.patient.id, ui);
    const index = rows.findIndex((x) => x.key === key);
    if (index < 0) return;
    if (filter !== 'all' || index >= limit) {
      filter = 'all';
      limit = Math.max(limit, index + 1);
      legacyHooks.render();
    }
    return [...document.querySelectorAll('#family-history [data-history-key]')].find(
      (el) => el.dataset.historyKey === key,
    );
  };
  handlers['journey-group'] = (key) => {
    if (!context()) return;
    if (key === 'more') limit += 10;
    else if (filters.some((x) => x[0] === key)) {
      filter = key;
      limit = 5;
    } else return;
    legacyHooks.render();
    document.getElementById('family-history')?.focus();
  };
}
