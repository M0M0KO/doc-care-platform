import { currentRoute } from '../../core/navigation.js';
import { state } from '../../data/store.js';
import { assessmentTotal } from '../assessments/scoring.js';
import { workTime } from '../staff/schedule.js';
import { recoverySummary } from './model.js';
import { recentStart, trajectory } from './trajectory.js';

export function registerTrajectory(ui, recoveryEntries) {
  const { t, h, icon, date, field, action, btn, more, tag } = ui;
  const sections = [
    ['scales', 'notes', '行为评估', 'Scales'],
    ['scans', 'camera', '临床与检查', 'Tests & records'],
    ['care', 'heart', '照护与观察', 'Care & observations'],
    ['follow', 'phone', '联系与结局', 'Calls & outcomes'],
  ];
  const item = ({ title, detail }) =>
    `<div class="track-entry"><strong>${h(title)}</strong>${detail ? `<p>${h(detail)}</p>` : ''}</div>`;
  const link = (key, title, extra = '') =>
    btn('', title, action('trajectory-view', key) + ' ' + extra, 'soft');
  function band({ heart, ppg, activity, skin, planned }) {
    const signals = [
      [t('心率', 'Heart rate'), heart],
      ['PPG', ppg],
      [t('活动', 'Activity'), activity],
      [t('贴肤温度', 'Skin temperature'), skin],
    ];
    return `<section class="track-group" data-track="band">
      <b>${icon('watch', 19)}${t('手环监测', 'Wristband')}</b>
      <div><small>${t('有效分钟 / 应监测分钟', 'Valid / expected minutes')}</small>
        <div class="track-signals">${signals
          .map(
            ([label, minutes]) =>
              `<div><div class="v-between"><span>${label}</span><strong>${minutes} / ${planned}</strong></div>
           <meter aria-label="${label}" min="0" max="${planned}" value="${minutes}"></meter></div>`,
          )
          .join('')}</div>
      </div>
    </section>`;
  }
  function day(row) {
    const time = `<time datetime="${row.date}">${row.date}</time>`;
    const groups = sections.filter(([key]) => row[key].length);
    if (!groups.length && !row.band) {
      return `<div class="track-empty" data-track-date="${row.date}">${time}<span>${t('暂无记录', 'No records')}</span></div>`;
    }
    const summary = groups.map(([key, symbol, cn, en]) => {
      const rows = row[key];
      const text = rows.length === 1 ? rows[0].title : t(cn, en) + ' × ' + rows.length;
      return `<span>${icon(symbol, 18)}${h(text)}</span>`;
    });
    if (row.band) {
      summary.push(
        `<span class="track-coverage">${icon('watch', 18)}${t('心率覆盖率', 'HR coverage')} ${row.band.coverage}%</span>`,
      );
    }
    const details = groups.map(
      ([key, symbol, cn, en]) =>
        `<section class="track-group" data-track="${key}"><b>${icon(symbol, 19)}${t(cn, en)}</b>
        <div>${row[key].map(item).join('')}</div></section>`,
    );
    return `<details class="v-more track-day" data-track-date="${row.date}">
      <summary>${time}<span class="track-highlights">${summary.join('')}</span></summary>
      <div class="track-body">${details.join('')}${row.band ? band(row.band) : ''}</div>
    </details>`;
  }
  function scalePanel(scales, type) {
    const items = scales.filter((a) => a.type === type);
    if (!items.length) return '';
    const crs = type === 'CRS-R';
    const dates = [...new Set([items[0].date, items.at(-1).date])].join(' – ');
    const label =
      type +
      ' · ' +
      t(
        `${items.length} 次已核对评估`,
        `${items.length} checked assessment${items.length === 1 ? '' : 's'}`,
      );
    // A compact axis only needs times when two observations share a date.
    // Expanded plots retain every time from the original assessments.
    const repeated = items.some((a, i) => i && items[i - 1].date === a.date);
    const points = repeated ? items : items.map(({ date, reviewed }) => ({ date, reviewed }));
    const axis = ui.assessmentAxis(points);
    const chart = ui.scorePlot(
      points,
      items.map(assessmentTotal),
      crs ? 'total' : 'seconds',
      h(dates),
      crs ? 23 : 8,
    );
    return `<section class="track-scale">
      ${more(label, crs ? ui.crsTrend(items) : ui.secondsTrend(items), false, 'chart')}
      <div class="track-preview"><div ${axis.attributes}><div class="crs-graphs">${chart}</div></div></div>
    </section>`;
  }
  function comparison(report) {
    if (!report.count) return '';
    return `<div class="v-between"><h3>${t('每日记录对照', 'Daily comparison')}</h3>
       <small role="status">${report.continuous ? t('逐日对照', 'Every day') : t('有记录的日期', 'Record dates')} · ${report.count} ${t('天', 'days')} · ${t('北京时间', 'UTC+8')}</small></div>
     <div class="track-table">${report.rows.map(day).join('')}</div>
     ${report.pages > 1 ? `<div class="v-between">${link('prev', t('上一页', 'Previous'), report.page === 0 ? 'disabled' : '')}<span>${report.page + 1} / ${report.pages}</span>${link('next', t('下一页', 'Next'), report.page + 1 === report.pages ? 'disabled' : '')}</div>` : ''}
     `;
  }
  function output(report, snapshot, family, from, through, at) {
    if (!report || !snapshot) return null;
    const inRange = ({ date }) => date >= from && date <= (through || at.slice(0, 10));
    const scales = snapshot.scales.filter(inRange);
    const visits = snapshot.summaries.filter(inRange).length;
    const milestones = snapshot.milestones.filter(inRange);
    const entries = recoveryEntries({ milestones, outcomes: snapshot.outcomes }, family, inRange);
    const counts = [
      visits && t(`${visits} 次访视`, `${visits} visit${visits === 1 ? '' : 's'}`),
      scales.length &&
        t(`${scales.length} 次评估`, `${scales.length} assessment${scales.length === 1 ? '' : 's'}`),
      milestones.length &&
        t(
          `${milestones.length} 条阶段记录`,
          `${milestones.length} milestone${milestones.length === 1 ? '' : 's'}`,
        ),
    ].filter(Boolean);
    const charts = scalePanel(scales, 'CRS-R') + scalePanel(scales, 'SECONDs');
    const content = `<div class="v-stack" data-track-from="${from}" data-track-through="${through}" data-page="${report.page}">
      ${charts ? `<div class="track-scales">${charts}</div>` : ''}
      ${entries}
      ${!charts && !entries && !report.count ? `<p role="status">${t('所选日期暂无记录。', 'No records for these dates.')}</p>` : ''}
      ${report.count ? `<div class="track-comparison v-stack">${comparison(report)}</div>` : ''}
      ${report.undated.length ? more(t('日期不详，未纳入对照', 'Undated records outside comparison') + ' · ' + report.undated.length, report.undated.map(item).join(''), false, 'time') : ''}
    </div>`;
    return { caption: counts.length ? tag(counts.join(' · ')) : '', content };
  }
  function renderTrajectory(patient, family, snapshot) {
    if (ui.role() === 'volunteer') return null;
    const at = workTime();
    const view = output(trajectory(state, patient.id, { family, t, at }), snapshot, family, '', '', at);
    if (!view) return null;
    const rangeInput = (key, label) =>
      field(label, date(key, '', `id="trajectory-${key}" max="${at.slice(0, 10)}"`));
    const body = `<section id="trajectory" data-patient="${h(patient.id)}" class="v-stack">
     <div class="v-between"><h3>${t('按日期对照恢复记录', 'Compare recovery by date')}</h3>
     <div class="v-row track-actions">
       ${link('all', t('全部日期', 'All dates'), 'aria-pressed="true"')}
       ${link('7', t('近 7 天', 'Last 7 days'), 'aria-pressed="false"')}
       ${link('30', t('近 30 天', 'Last 30 days'), 'aria-pressed="false"')}
       ${link('custom', t('自选日期', 'Custom dates'), 'aria-controls="trajectory-range" aria-expanded="false"')}
     </div></div>
     <div id="trajectory-range" class="track-range" hidden>${rangeInput('start', t('开始日期', 'From'))}${rangeInput('end', t('结束日期', 'Through'))}${link('apply', t('查看区间', 'Apply'))}</div>
     <span class="track-error" role="alert"></span>
     <div class="track-results">${view.content}</div>
    </section>`;
    return { caption: view.caption, body };
  }
  ui.handlers['trajectory-view'] = (key) => {
    const root = document.getElementById('trajectory');
    const family = !ui.staff();
    if (!root || currentRoute() !== (family ? 'care-home' : 'work-patient')) return;
    if (
      !ui.admin() &&
      (family ? ui.role() !== 'family' || ui.familyId() !== root.dataset.patient : ui.role() !== 'staff')
    )
      return;
    const p = ui.ctx().patient;
    if (p?.id !== root.dataset.patient) return;
    const at = workTime(),
      today = at.slice(0, 10);
    const start = root.querySelector('#trajectory-start'),
      end = root.querySelector('#trajectory-end'),
      results = root.querySelector('.track-results');
    const previous = results.firstElementChild?.dataset;
    const error = root.querySelector('.track-error');
    const range = root.querySelector('.track-range');
    const custom = root.querySelector('[data-val=custom]');
    const setRangeOpen = (open) => {
      range.hidden = !open;
      custom.setAttribute('aria-expanded', String(open));
      error.textContent = '';
    };
    if (key === 'custom') {
      setRangeOpen(range.hidden);
      start.value = previous.trackFrom;
      end.value = previous.trackThrough;
      return;
    }
    let from = start.value,
      through = end.value,
      page = 0;
    if (key === 'all') from = through = '';
    if (key === '7' || key === '30') {
      through = today;
      from = recentStart(today, Number(key));
    }
    const paging = key === 'prev' || key === 'next';
    if (paging) {
      from = previous.trackFrom;
      through = previous.trackThrough;
      page = Number(previous.page) + (key === 'next' ? 1 : -1);
    }
    const report = trajectory(state, p.id, { family, t, from, through, page, at });
    if (!report || (key === 'apply' && (!start.validity.valid || !end.validity.valid))) {
      error.textContent = t(
        '请核对起止日期，结束日期不能晚于今天。',
        'Check the date range and select dates through today.',
      );
      return;
    }
    error.textContent = '';
    start.value = from;
    end.value = through;
    const table = results.querySelector('.track-comparison');
    if (paging && table) {
      previous.page = report.page;
      table.innerHTML = comparison(report);
      table.scrollIntoView({ block: 'start' });
      return;
    }
    const preset =
      !from && !through
        ? 'all'
        : ['7', '30'].find((days) => through === today && from === recentStart(today, Number(days)));
    for (const el of root.querySelectorAll('.track-actions [aria-pressed]')) {
      el.setAttribute('aria-pressed', String(el.dataset.val === preset));
    }
    setRangeOpen(false);
    custom.classList.toggle('selected-range', !preset);
    custom.querySelector('span').textContent = preset
      ? t('自选日期', 'Custom dates')
      : [from || '…', through || '…'].join(' – ');
    const view = output(report, recoverySummary(state, p.id, family), family, from, through, at);
    if (!view) return;
    root.closest('.milestones').querySelector('.recovery-mark').innerHTML = view.caption;
    results.innerHTML = view.content;
  };
  return renderTrajectory;
}
