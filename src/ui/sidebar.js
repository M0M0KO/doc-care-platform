import { adminPreview } from '../config/routes.js';
import { state } from '../data/store.js';
import { sidebarActivity } from '../features/navigation/activity.js';
import { workTime } from '../features/staff/schedule.js';
import { icon, pic } from './illustrations.js';

const styles = [
  ['quick', '快捷', 'Quick'],
  ['overview', '概览', 'Overview'],
  ['grouped', '分组', 'Groups'],
];
const menus = {
  staff: {
    title: ['工作导航', 'Staff navigation'],
    className: 'staff-nav',
    groups: {
      'work-calls': ['随访与照护', 'Follow-up & care'],
      'work-records': ['资料与记录', 'Records & history'],
    },
  },
  admin: {
    title: ['管理功能', 'Administration'],
    className: 'management-nav',
    groups: { patients: ['患者与数据', 'Patients & data'], log: ['系统管理', 'System'] },
  },
  family: {
    title: ['主要功能', 'Main menu'],
    className: '',
    groups: { 'care-note': ['日常照护', 'Daily care'], 'care-assistant': ['咨询与帮助', 'Support'] },
  },
};
const symbols = {
  account: 'staff',
  staff: 'desktop',
  assistant: 'bot',
  report: 'file',
  camera: 'archive',
  call: 'phone',
  calendar: 'history',
  family: 'chat',
  note: 'edit',
};

function read(key, fallback) {
  try {
    return JSON.parse(localStorage.getItem(key)) ?? fallback;
  } catch {
    return fallback;
  }
}
function save(key, value) {
  try {
    localStorage.setItem(key, JSON.stringify(value));
  } catch {
    // The current tab can still change layouts when storage is unavailable.
  }
}

function activity(role, ui) {
  const { t } = ui;
  const today = workTime().slice(0, 10);
  // An administrator previewing the family view may have selected another demo record.
  const patientId = ui.role() === 'family' ? ui.familyId() : state.portal.patientId;
  const { values, label } = sidebarActivity(state, role, patientId, today);
  const dates = values.map((_, i) =>
    new Date(Date.parse(today) - (6 - i) * 86400000).toISOString().slice(5, 10),
  );
  const total = values.reduce((a, b) => a + b, 0);
  const peak = Math.max(...values, 1);
  const bars = values
    .map(
      (n, i) =>
        `<span title="${dates[i]} · ${n}" style="--fill:${Math.round((100 * n) / peak)}%"></span>`,
    )
    .join('');
  return `<section class="rail-activity">
    <div>${t(...label)}<small>${t('近 7 天', '7 days')}</small></div>
    <b>${total}</b>
    <div class="rail-bars" role="img" aria-label="${dates.map((date, i) => date + ' · ' + values[i]).join(', ')}">${bars}</div>
    <div><small>${dates[0]}</small><small>${t('今天', 'Today')}</small></div>
  </section>`;
}

export function createSidebar(ui) {
  const { t, h, go, action } = ui;
  const styleKey = 'doc-care-sidebar-style';
  let style = read(styleKey, 'quick');
  if (!styles.some(([key]) => style === key)) style = 'quick';
  const pins = new Map();
  let current;

  function railFrame(role, links, active) {
    current = { role, links, active };
    const choices = styles
      .map(
        ([id, cn, en]) => `<label class="skin-${id}">
      <input type="radio" name="rail-style" value="${id}" aria-label="${t(cn, en)}" ${id === style ? 'checked' : ''}>
      <span aria-hidden="true"></span>
    </label>`,
      )
      .join('');
    return `<button type="button" class="rail-toggle" ${action('rail-toggle')} aria-controls="family-menu">${icon('panel', 18)}<span></span></button>
      <aside id="family-menu" class="family-rail" data-role="${role}">
        <div class="rail-body"></div>
        <div class="rail-tools"><div class="rail-styles" role="radiogroup" aria-label="${t('侧栏样式', 'Sidebar style')}"
          data-quick="${t('快捷 · 搜索与固定', 'Quick · Search and pin')}"
          data-overview="${t('概览 · 近 7 天动态', 'Overview · Last 7 days')}"
          data-grouped="${t('分组 · 按功能浏览', 'Groups · By topic')}">${choices}</div></div>
      </aside>`;
  }

  // Rebuild only the navigation. Switching layouts must keep forms and scroll position in the page.
  function prepareRail(rail, wide) {
    const { role, links, active } = current;
    const menu = menus[role];
    const body = rail.querySelector('.rail-body');
    const pinKey = 'doc-care-sidebar-pins-' + role;
    if (!pins.has(role)) {
      const saved = read(pinKey, []);
      pins.set(role, new Set(Array.isArray(saved) ? saved : []));
    }
    const pinned = pins.get(role);
    const badge = wide && role === 'staff' ? ui.todayBadge() : null;
    const searchLabel = t('搜索功能', 'Find a page');
    const heading = (label) => `<div class="rail-heading">${h(label)}</div>`;
    function entry([key, cn, en, art, tone]) {
      const compact = role === 'admin' && wide && { manage: 'Accounts', staff: 'Workspace' }[key];
      const label = t(cn, compact || en);
      const destination = role === 'admin' ? action('admin-view', key) : go(key);
      const readonly =
        role === 'admin' && adminPreview(key)
          ? `<small class="nav-readonly">${t('只读', 'Read only')}</small>`
          : '';
      const illustrated = !wide || (role === 'family' && style !== 'overview');
      const symbol = key === 'work-today' ? 'tasks' : symbols[art] || art;
      const glyph = illustrated && art !== 'home' ? pic(art) : icon(symbol, wide ? 19 : 22);
      const count =
        key === 'work-today' && badge?.count
          ? `data-count="${badge.count}" title="${h(badge.label)} · ${badge.count}" aria-description="${h(badge.label)} · ${badge.count}"`
          : '';
      const button = `<button type="button" ${!wide && tone ? 'class="bg-' + tone + '"' : ''} ${destination} ${active === key ? 'aria-current="page"' : ''} ${count}>${glyph}<span>${h(label)}${readonly}</span></button>`;
      if (!wide)
        return (
          button +
          (key === 'care-home'
            ? `<button type="button" class="family-menu-toggle" ${action('family-menu')} aria-expanded="false">${icon('menu')}<span>${t('菜单', 'Menu')}</span>${icon('down', 18)}</button>`
            : '')
        );
      if (style !== 'quick') return button;
      const pinLabel = h(t('固定', 'Pin ') + label);
      const pinTip = pinned.has(key) ? h(t('取消固定', 'Unpin ') + label) : pinLabel;
      return `<div class="rail-item" data-search="${h(cn + ' ' + en + ' ' + label)}">${button}
        <label class="rail-pin" title="${pinTip}"><input type="checkbox" aria-label="${pinLabel}" value="${key}" ${pinned.has(key) ? 'checked' : ''}>${icon('pin', 15)}</label></div>`;
    }

    function render(query = '') {
      let prefix = '',
        items = '';
      rail.dataset.skin = wide ? style : 'mobile';
      if (!wide) items = links.map(entry).join('');
      else if (style === 'quick') {
        prefix = `<label class="rail-search">${icon('search', 16)}<input type="search" placeholder="${searchLabel}" aria-label="${searchLabel}" autocomplete="off" maxlength="48" value="${h(query)}"><kbd>/</kbd></label>`;
        const top = links.filter(([key]) => pinned.has(key));
        const rest = links.filter(([key]) => !pinned.has(key));
        if (top.length) items = heading(t('已固定', 'Pinned')) + top.map(entry).join('');
        if (rest.length)
          items +=
            heading(top.length ? t('其他功能', 'Other pages') : t('全部功能', 'All pages')) +
            rest.map(entry).join('');
        items += `<span class="rail-empty" role="status" hidden>${t('没有匹配的功能', 'No matching pages')}</span>`;
      } else {
        if (style === 'overview') prefix = activity(role, ui);
        for (const link of links) {
          const group = menu.groups[link[0]];
          if (group) items += heading(t(...group));
          items += entry(link);
        }
      }
      body.innerHTML =
        prefix +
        `<nav class="v-width v-navigation family-nav ${menu.className}" aria-label="${t(...menu.title)}">${items}</nav>`;
      if (query) filter(query);
      body.scrollTop = 0;
      const selected = body.querySelector('[aria-current]')?.closest('.rail-item, nav > button');
      if (wide && selected && selected.offsetTop + selected.offsetHeight > body.clientHeight)
        body.scrollTop = selected.offsetTop + selected.offsetHeight - body.clientHeight + 4;
    }
    function filter(query) {
      const q = query.trim().toLowerCase();
      let matches = 0;
      for (const row of body.querySelectorAll('.rail-item')) {
        row.hidden = !row.dataset.search.toLowerCase().includes(q);
        if (!row.hidden) matches++;
      }
      for (const title of body.querySelectorAll('.rail-heading')) title.hidden = !!q;
      body.querySelector('.rail-empty').hidden = matches > 0;
    }
    rail.oninput = ({ target }) => {
      if (target.type === 'search') filter(target.value);
    };
    rail.onchange = ({ target }) => {
      if (target.name === 'rail-style') {
        style = target.value;
        save(styleKey, style);
        render();
      } else if (target.closest('.rail-pin')) {
        const key = target.value;
        if (target.checked) pinned.add(key);
        else pinned.delete(key);
        save(pinKey, [...pinned]);
        render(body.querySelector('input[type=search]').value);
        body.querySelector(`.rail-pin input[value="${key}"]`).focus();
      }
    };
    rail.onkeydown = (event) => {
      if (event.target.type !== 'search' || event.isComposing) return;
      if (event.key === 'Enter') body.querySelector('.rail-item:not([hidden]) button')?.click();
      if (event.key === 'Escape') {
        event.preventDefault();
        event.target.value = '';
        filter('');
        body.querySelector('[aria-current]')?.focus();
      }
    };
    render();
  }
  document.addEventListener('keydown', (event) => {
    if (
      event.key !== '/' ||
      event.defaultPrevented ||
      event.ctrlKey ||
      event.metaKey ||
      event.altKey ||
      event.isComposing ||
      event.target.closest('input,textarea,select,[contenteditable]') ||
      document.querySelector('dialog[open]')
    )
      return;
    const input = document.querySelector('.family-rail:not(.is-closed) .rail-search input');
    if (input) {
      event.preventDefault();
      input.focus();
      input.select();
    }
  });
  return { railFrame, prepareRail };
}
