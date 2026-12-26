import { currentRoute } from '../../core/navigation.js';
import { state } from '../../data/store.js';
import { listTools } from './lists.js';
import { patientEvents, matchingEvents } from './events.js';

const kinds = {
  all: ['全部', 'All', 'menu'],
  calls: ['随访', 'Calls', 'phone'],
  records: ['资料报告', 'Records', 'folder'],
  scales: ['量表评估', 'Scales', 'notes'],
  requests: ['家属求助', 'Requests', 'chat'],
  watch: ['手表', 'Watch', 'watch'],
  care: ['照护', 'Care', 'heart'],
  team: ['分工', 'Team', 'person'],
};
const batch = 12;
const initial = () => ({ group: 'all', query: '', start: '', end: '', limit: batch });
export function createTimeline(ui) {
  const { t, h, btn, icon, field, input, action, empty, handlers, staff } = ui;
  const { search } = listTools(ui);
  let filter = initial();
  let patientId = '';
  let events = [];
  function resetTimeline() {
    filter = initial();
    patientId = '';
    events = [];
  }
  const title = (key) => t(...kinds[key]);
  function card(row) {
    const { group, stamp, meta, body, link } = row;
    const cta =
      link?.action === 'timeline-source'
        ? t('查看采集项', 'View collection')
        : link?.action === 'scale-detail'
          ? t('查看评估', 'Assessment')
          : link?.action === 'service'
            ? t('查看求助', 'Request')
            : t('查看报告', 'View report');
    return `<article class="event-row event-${group}" data-event="${group}">
      <div class="event-icon">${icon(kinds[group][2], 19)}</div>
      <div class="event-copy">
        <div class="event-title">${stamp.length > 10 ? `<time datetime="${h(stamp)}+08:00">${h(stamp.slice(11))}</time>` : ''}
          <h3>${h(row.title)}</h3></div>
        ${meta ? `<p class="event-meta">${h(meta)}</p>` : ''}
        ${body ? `<p class="event-body">${h(body)}</p>` : ''}
      </div>
      ${link ? btn('', cta, action(link.action, link.id), 'soft') : ''}
    </article>`;
  }

  function list(rows) {
    if (filter.start && filter.end && filter.start > filter.end)
      return `<p class="v-error" role="alert">${t('开始日期不能晚于结束日期。', 'The start date must come before or on the end date.')}</p>`;
    if (!rows.length)
      return empty(
        'calendar',
        t('没有匹配的记录', 'No matching events'),
        '',
        btn('menu', t('重置筛选', 'Reset filters'), action('timeline-reset'), 'soft'),
      );
    const groups = new Map();
    for (const row of rows.slice(0, filter.limit)) {
      const date = row.stamp.slice(0, 10);
      if (!groups.has(date)) groups.set(date, []);
      groups.get(date).push(row);
    }
    return (
      [...groups]
        .map(
          ([
            day,
            items,
          ]) => `<section class="event-day" data-day="${h(day)}"><h2>${day ? h(day) : t('日期未记录', 'Date not recorded')}</h2>
       <div class="event-path">${items.map(card).join('')}</div></section>`,
        )
        .join('') +
      (filter.limit < rows.length
        ? `<div class="event-next">${btn('down', t('显示更早的记录', 'Show earlier events') + ' (' + (rows.length - filter.limit) + ')', action('timeline-more'), 'soft')}</div>`
        : '')
    );
  }
  const total = (rows) => t(`共 ${rows.length} 条`, `${rows.length} events`);
  function timeline(p) {
    if (patientId !== p.id) resetTimeline();
    patientId = p.id;
    events = patientEvents(state, patientId, ui);
    const rows = matchingEvents(events, filter);
    return `${ui.scheduleSummary(p)}
    <section class="v-box v-stack case-timeline">
      <div class="v-between"><h2>${t('患者时间轴', 'Patient timeline')}</h2><span class="v-muted" role="status" id="event-total">${total(rows)}</span></div>
      <div class="event-kinds" role="group" aria-label="${t('按记录类型筛选', 'Event type')}">
        ${Object.keys(kinds)
          .map((key) =>
            btn(
              '',
              title(key),
              action('timeline-filter', key) + ` aria-pressed="${key === filter.group}"`,
              key === filter.group ? 'solid' : 'plain',
            ),
          )
          .join('')}
      </div>
      <div class="event-search">
        ${search('timeline-search', filter.query, t('搜记录、检查或负责人', 'Search events or names'))}
        ${field(t('开始日期', 'From'), input('start', filter.start, 'type="date" id="timeline-start"'))}
        ${field(t('结束日期', 'To'), input('end', filter.end, 'type="date" id="timeline-end"'))}
        ${btn('', t('重置', 'Reset'), action('timeline-reset'), 'soft')}
      </div>
      <div id="timeline-events">${list(rows)}</div>
    </section>`;
  }
  function active() {
    return (
      staff() &&
      currentRoute() === 'work-patient' &&
      patientId === state.staffWorkspace.patientId &&
      state.staffWorkspace.tab === 'timeline' &&
      document.getElementById('timeline-events')
    );
  }
  function refresh() {
    const target = active();
    if (!target) return;
    const rows = matchingEvents(events, filter);
    document.getElementById('event-total').textContent = total(rows);
    target.innerHTML = list(rows);
    for (const button of document.querySelectorAll('[data-ui="timeline-filter"]')) {
      const selected = button.dataset.val === filter.group;
      button.classList.toggle('solid', selected);
      button.classList.toggle('plain', !selected);
      button.setAttribute('aria-pressed', String(selected));
    }
  }
  handlers['timeline-filter'] = (key) => {
    if (!Object.hasOwn(kinds, key)) return;
    filter.group = key;
    filter.limit = batch;
    refresh();
  };
  handlers['timeline-more'] = () => {
    filter.limit += batch;
    refresh();
  };
  handlers['timeline-reset'] = () => {
    if (!active()) return;
    filter = initial();
    for (const field of document.querySelectorAll('.event-search input')) field.value = '';
    refresh();
  };
  document.addEventListener('input', (e) => {
    const el = e.target;
    if (!el.matches('#timeline-search,#timeline-start,#timeline-end') || !active()) return;
    filter[el.id === 'timeline-search' ? 'query' : el.name] = el.value;
    filter.limit = batch;
    refresh();
  });
  return { timeline, resetTimeline };
}
