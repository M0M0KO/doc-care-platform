import { currentRoute } from '../../core/navigation.js';
import { state } from '../../data/store.js';
import { workTime } from '../staff/schedule.js';
import { recoverySummary } from './model.js';
import { recentStart, trajectory } from './trajectory.js';

export function registerTrajectory(ui) {
  const { t, h, date, field, action, btn, more } = ui;
  const sections = [
    ['scales', '行为评估', 'Scales'],
    ['scans', '临床与检查', 'Tests & records'],
    ['care', '照护与观察', 'Care & observations'],
    ['band', '手环心率', 'Band · HR'],
    ['follow', '联系与结局', 'Calls & outcomes'],
  ];
  const item = ({ title, detail }) =>
    detail
      ? `<details><summary>${h(title)}</summary><p>${h(detail)}</p></details>`
      : `<span>${h(title)}</span>`;
  const link = (key, title, extra = '') =>
    btn('', title, action('trajectory-view', key) + ' ' + extra, 'soft');
  function band(row) {
    const ratio = (n) => n + '/' + row.planned;
    return `<div class="track-band">${item({ title: row.coverage + '%', detail: t('心率、PPG、活动、贴肤温度的有效分钟数 / 应监测分钟数', 'Usable / expected minutes for HR, PPG, activity and skin temperature') + ' · ' + [row.heart, row.ppg, row.activity, row.skin].map(ratio).join(' · ') })}
   <meter aria-label="${t('心率有效覆盖率', 'Valid HR coverage')}" min="0" max="100" value="${row.coverage}"></meter><small>${ratio(row.heart)} ${t('分钟', 'min')}</small></div>`;
  }
  function matrix(report) {
    const none = `<span class="track-empty" aria-label="${t('无当日记录', 'No record for this day')}">—</span>`;
    return `<div class="track-table">
   <div class="track-row track-head"><b>${t('日期', 'Date')}</b>${sections.map(([, zh, en]) => `<b>${t(zh, en)}</b>`).join('')}</div>
   ${report.rows
     .map(
       (row) => `<article class="track-row" data-track-date="${row.date}">
    <time datetime="${row.date}">${row.date}</time>
    ${sections
      .map(
        ([key, zh, en]) => `<div class="track-cell" data-track="${key}">
      <b>${t(zh, en)}</b><div>${key === 'band' ? (row.band ? band(row.band) : t('无覆盖记录', 'No coverage data')) : row[key].length ? row[key].map(item).join('') : none}</div>
    </div>`,
      )
      .join('')}
   </article>`,
     )
     .join('')}
   </div>`;
  }
  function output(p, family, from = '', through = '', page = 0, at = workTime()) {
    const report = trajectory(state, p.id, { family, t, from, through, page, at });
    if (!report) return '';
    const scales = recoverySummary(state, p.id, family).scales.filter(
      (a) => a.date >= from && a.date <= (through || at.slice(0, 10)),
    );
    const tracks = ['CRS-R', 'SECONDs']
      .map((type) => {
        const items = scales.filter((a) => a.type === type);
        if (!items.length) return '';
        return more(
          type + ' · ' + t(`${items.length} 次已核对评估`, `${items.length} checked assessments`),
          type === 'CRS-R' ? ui.crsTrend(items) : ui.secondsTrend(items),
          false,
          'chart',
        );
      })
      .join('');
    return `<div class="v-stack" data-track-from="${from}" data-track-through="${through}" data-page="${report.page}">
     <small role="status">${report.continuous ? t('逐日对照', 'Every day') : t('有记录的日期', 'Record dates')} · ${report.count} ${t('天', 'days')} · ${t('选择不超过 31 天的区间可逐日查看。展开各项查看来源。', 'Select up to 31 days for daily coverage. Expand entries for sources.')}</small>
     ${tracks}
     ${report.count ? matrix(report) : `<p>${t('所选日期暂无记录。', 'No records for these dates.')}</p>`}
     ${report.pages > 1 ? `<div class="v-between">${link('prev', t('上一页', 'Previous'), report.page === 0 ? 'disabled' : '')}<span>${report.page + 1} / ${report.pages}</span>${link('next', t('下一页', 'Next'), report.page + 1 === report.pages ? 'disabled' : '')}</div>` : ''}
     ${report.undated.length ? more(t('日期不详，未纳入对照', 'Undated records outside comparison') + ' · ' + report.undated.length, report.undated.map(item).join(''), false, 'time') : ''}
    </div>`;
  }
  ui.longitudinal = (patient, family) => {
    if (ui.role() === 'volunteer') return '';
    const at = workTime();
    const rangeInput = (key, label) =>
      field(label, date(key, '', `id="trajectory-${key}" max="${at.slice(0, 10)}"`));
    return `<section id="trajectory" data-patient="${h(patient.id)}" class="v-stack">
     <h3>${t('按日期对照恢复记录', 'Compare recovery by date')}</h3>
     <p>${t('按北京时间归日。同日记录未必同时发生，不能据此判断因果。缺项用横线表示。', 'Dates use Beijing time. Same-day events may occur at different times and do not imply causation. A dash means no entry.')}</p>
     <div class="v-row track-actions">${link('all', t('全部日期', 'All dates'))}${link('7', t('近 7 天', 'Last 7 days'))}${link('30', t('近 30 天', 'Last 30 days'))}</div>
     <div class="track-range">${rangeInput('start', t('开始日期', 'From'))}${rangeInput('end', t('结束日期', 'Through'))}${link('apply', t('查看区间', 'Apply'))}</div>
     <span class="track-error" role="alert"></span>
     <div class="track-results">${output(patient, family, '', '', 0, at)}</div>
    </section>`;
  };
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
    let from = start.value,
      through = end.value,
      page = 0;
    if (key === 'all') from = through = '';
    if (key === '7' || key === '30') {
      through = today;
      from = recentStart(today, Number(key));
    }
    if (key === 'prev' || key === 'next') {
      from = previous.trackFrom;
      through = previous.trackThrough;
      page = Number(previous.page) + (key === 'next' ? 1 : -1);
    }
    const content = output(p, family, from, through, page, at);
    if (!content || (key === 'apply' && (!start.validity.valid || !end.validity.valid))) {
      error.textContent = t(
        '请核对起止日期，结束日期不能晚于今天。',
        'Check the date range and select dates through today.',
      );
      return;
    }
    error.textContent = '';
    start.value = from;
    end.value = through;
    results.innerHTML = content;
    if (key === 'prev' || key === 'next') results.scrollIntoView({ block: 'start' });
  };
}
