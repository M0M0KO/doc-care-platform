import { currentPanel, currentRoute } from '../core/navigation.js';
import { shortcuts } from '../features/navigation/shortcuts.js';
import { icon, pic } from './illustrations.js';

const menus = {
  staff: ['工作导航', 'Staff navigation', 'staff-nav'],
  admin: ['管理功能', 'Administration', 'management-nav'],
  family: ['主要功能', 'Main menu', ''],
};

// Only scroll the menu. Opening a branch must not move the form beside it.
function revealBranch(branch) {
  if (!branch) return;
  const body = branch.closest('.rail-body');
  const bottom = branch.offsetTop + branch.offsetHeight;
  if (bottom > body.scrollTop + body.clientHeight) body.scrollTop = bottom - body.clientHeight;
  if (branch.offsetTop < body.scrollTop) body.scrollTop = branch.offsetTop;
}

export function createSidebar(ui) {
  const { t, h, go, action, handlers } = ui;
  let current;
  function railFrame(role, links, active) {
    current = { role, links, active };
    const home = active === 'care-home' && currentPanel() === 'today';
    return `<button type="button" class="rail-toggle" ${action('rail-toggle')} aria-controls="family-menu">${icon('panel', 18)}<span></span></button>
      <aside id="family-menu" class="family-rail${home ? ' on-home' : ''}" data-role="${role}">
        <div class="rail-body"></div><div class="rail-tools"></div>
      </aside>`;
  }

  function toggleLabel(label, expanded) {
    return (expanded ? t('收起', 'Collapse ') : t('展开', 'Expand ')) + label;
  }
  ui.markFileSection = (key) => {
    document.querySelectorAll('.file-tabs [data-ui=case-tab]').forEach((button) => {
      const active = button.dataset.val === key;
      button.setAttribute('aria-pressed', String(active));
      button.classList.toggle('solid', active);
      button.classList.toggle('plain', !active);
      if (active && button.classList.contains('rail-child'))
        button.setAttribute('aria-current', 'location');
      else button.removeAttribute('aria-current');
    });
  };
  ui.updatePatientCounts = (tabs) => {
    if (!tabs || !['admin', 'staff'].includes(current.role)) return;
    const staff =
      current.role === 'staff' ||
      currentRoute() === 'work-patients' ||
      (currentRoute() === 'work-patient' && !ui.browsingFiles());
    const counts = staff ? ui.staffPatientCounts() : ui.patientCounts();
    for (const button of tabs.querySelectorAll('button[data-val]')) {
      const count = counts[button.dataset.val];
      button.dataset.count = count;
      button.setAttribute(
        'aria-description',
        t(`${count} 位患者`, `${count} patient${count === 1 ? '' : 's'}`),
      );
    }
  };
  handlers['rail-expand'] = (_, button) => {
    const rail = button.closest('.family-rail');
    const opening = button.getAttribute('aria-expanded') !== 'true';
    if (opening && ['patients', 'work-patients'].includes(button.dataset.val))
      ui.updatePatientCounts(rail.querySelector('#branch-' + button.dataset.val));
    for (const arrow of rail.querySelectorAll('.rail-expand')) {
      const open = opening && arrow === button;
      arrow.setAttribute('aria-expanded', String(open));
      arrow.setAttribute('aria-label', toggleLabel(arrow.dataset.label, open));
      arrow.closest('.rail-branch').querySelector('.rail-children').hidden = !open;
    }
    revealBranch(button.closest('.rail-branch'));
  };

  handlers['rail-child'] = (id, button) => {
    const parent = button.closest('.rail-branch').querySelector('.rail-main').dataset.val;
    const entries = shortcuts(ui, current.role)[parent];
    const item = entries?.find((entry) => entry && entry[0] === id);
    if (item) item[4]();
  };

  function prepareRail(rail, wide) {
    const { role, links, active } = current;
    if (role === 'volunteer') return;
    const body = rail.querySelector('.rail-body');
    if (!wide && rail.classList.contains('on-home')) {
      body.replaceChildren();
      return;
    }
    const [cnTitle, enTitle, menuClass] = menus[role];
    const groups = wide ? shortcuts(ui, role) : {};
    const badge = wide && role === 'staff' ? ui.todayBadge() : null;
    // Move the live controls at the breakpoint so there is only one set of patient sections.
    const fileTabs =
      ['work-patient', 'work-patients', 'admin-patients'].includes(currentRoute()) &&
      document.querySelector('.file-tabs');

    function menuCount(key, n) {
      if (n === undefined) return '';
      const label =
        key === 'assistants'
          ? t(`${n} 个智能体`, `${n} agent${n === 1 ? '' : 's'}`)
          : t(`${n} 个账号`, `${n} account${n === 1 ? '' : 's'}`);
      return `data-count="${n}" aria-description="${label}"`;
    }

    function entry([key, cn, en, art, tone]) {
      const compact = role === 'admin' && wide && { manage: 'Accounts' }[key];
      const label = h(t(cn, compact || en));
      const destination = role === 'admin' ? action('admin-view', key) : go(key);
      const glyph = pic(art);
      const count =
        key === 'work-today' && badge
          ? `data-count="${badge.count}" title="${h(badge.label)} · ${badge.count}" aria-description="${h(badge.label)} · ${badge.count}"`
          : key === 'manage' && wide
            ? menuCount(key, ui.accountTotal())
            : '';
      const selected = active === key;
      const color = tone ? ' bg-' + tone : '';
      const main = `<button type="button" class="rail-main${wide ? '' : color}" ${destination} ${selected ? 'aria-current="page"' : ''} ${count}>${glyph}<span>${label}</span></button>`;
      if (!wide) {
        const mobile =
          key === 'care-home'
            ? `<button type="button" class="family-menu-toggle" ${action('family-menu')} aria-expanded="false">${icon('menu')}<span>${t('菜单', 'Menu')}</span>${icon('down', 18)}</button>`
            : '';
        // The compact Today button already returns to the overview on home subpages.
        return key === 'care-home' && active === key ? mobile : main + mobile;
      }
      const children = groups[key]?.filter(Boolean) || [];
      const arrow =
        children.length || (selected && fileTabs)
          ? `<button type="button" class="rail-expand" ${action('rail-expand', key)} data-label="${label}" aria-label="${toggleLabel(label, selected)}" aria-expanded="${selected}" aria-controls="branch-${key}">${icon('down', 16)}</button>`
          : '';
      const group = children.length
        ? `<div class="rail-children" role="group" id="branch-${key}" aria-label="${label}" ${selected ? '' : 'hidden'}>
        ${children.map(([id, zh, name, symbol, , here, count]) => `<button type="button" class="rail-child" ${action('rail-child', id)} ${selected && here ? 'aria-current="location"' : ''} ${menuCount(key, count)}>${icon(symbol, 16)}<span>${h(t(zh, name))}</span></button>`).join('')}
      </div>`
        : '';
      return `<div class="rail-branch"><div class="rail-row">${main}${arrow}</div>${group}</div>`;
    }

    body.innerHTML = `<nav class="v-width v-navigation family-nav ${menuClass}" aria-label="${t(cnTitle, enTitle)}">${links.map(entry).join('')}</nav>`;
    const branch = body.querySelector('.rail-branch:has([aria-current="page"])');
    if (fileTabs) {
      ui.updatePatientCounts(fileTabs);
      fileTabs.classList.toggle('rail-children', wide);
      fileTabs.classList.toggle('v-tabs', !wide);
      fileTabs.hidden = false;
      for (const button of fileTabs.querySelectorAll('button')) {
        button.classList.toggle('rail-child', wide);
        if (wide && button.getAttribute('aria-pressed') === 'true')
          button.setAttribute('aria-current', 'location');
        else button.removeAttribute('aria-current');
      }
      if (wide) {
        fileTabs.id = 'branch-' + active;
        branch.append(fileTabs);
      } else {
        fileTabs.removeAttribute('id');
        document
          .querySelector('#main :is(.v-work-patient,.v-work-patients,.v-admin-patients) > .v-intro')
          .after(fileTabs);
      }
    }
    if (wide) revealBranch(branch);
  }

  return { railFrame, prepareRail };
}
