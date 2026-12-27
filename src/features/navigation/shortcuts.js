import { currentRoute, currentPanel, panelPath } from '../../core/navigation.js';
import { state } from '../../data/store.js';

// Keep the rendered page (including drafts) intact for same-page destinations.
function onPage(ui, route, run) {
  return () => {
    if (currentRoute() === route) return run();
    window.addEventListener(
      'hashchange',
      () => {
        if (currentRoute() === route) run();
      },
      { once: true },
    );
    ui.show(route);
  };
}

function section(ui, route, selector) {
  return onPage(ui, route, () => {
    const target = document.querySelector('#main ' + selector);
    if (!target) return;
    const details = target.closest('details');
    if (details) details.open = true;
    if (target.tabIndex < 0) target.tabIndex = -1;
    target.focus({ preventScroll: true });
    target.scrollIntoView({ block: 'start' });
  });
}

function staffLinks(ui) {
  const { handlers, show } = ui;
  const route = currentRoute();
  const selected = state.staffWorkspace;
  const hasPatient = state.patients.some((p) => !p.archivedAt);
  return {
    'work-today': [
      [
        'transfer',
        '交接任务',
        'Hand over',
        'arrow',
        () => handlers['team-hand'](ui.signedInStaff().ref),
      ],
    ],
    'work-patients': [
      route !== 'work-patients' && [
        'new-file',
        '新建档案',
        'New file',
        'plus',
        () => handlers['new-patient'](),
      ],
      // A list search is not a patient selection. Only link to an explicitly visible file.
      hasPatient &&
        ['work-records', 'work-database', 'work-integrations', 'work-reports'].includes(
          currentRoute(),
        ) && [
          'timeline',
          '时间轴 · ' + selected.patientId,
          'Timeline · ' + selected.patientId,
          'history',
          () => handlers['timeline-open'](selected.patientId),
        ],
    ],
    'work-calls': [
      ['calendar', '随访日历', 'Calendar', 'calendar', section(ui, 'work-calls', '#call-calendar')],
      route !== 'work-calls' && [
        'schedule',
        '安排随访',
        'Schedule call',
        'plus',
        () => handlers.schedule(),
      ],
      route !== 'work-calls' && [
        'reviews',
        '志愿者审核',
        'Volunteer reviews',
        'check',
        () => ui.openQueue('work-calls', 'checks'),
      ],
    ],
    'work-watch': [
      hasPatient &&
        route !== 'work-watch' && [
          'monitor',
          '连续监测',
          'Monitoring',
          'chart',
          () => ui.openQueue('work-watch', 'monitor'),
        ],
    ],
    'work-records': hasPatient
      ? [
          [
            'collection',
            '多模态采集',
            'Collection',
            'folder',
            section(ui, 'work-records', '#collection-board'),
          ],
          [
            'import',
            '导入资料',
            'Import records',
            'database',
            () => show('work-database'),
            currentRoute() === 'work-database',
          ],
        ]
      : [],
    'work-reports': hasPatient
      ? [
          ui.canAskAboutPatient(selected.patientId) && [
            'ask',
            '患者问答',
            'Patient Q&A',
            'chat',
            section(ui, 'work-reports', '#staff-assistant'),
          ],
          [
            'agents',
            '智能体工作台',
            'Agent workspace',
            'bot',
            section(ui, 'work-reports', '#agent-workspace'),
          ],
          [
            'analysis',
            '分析工具',
            'Analysis tools',
            'chart',
            () => show('work-integrations'),
            currentRoute() === 'work-integrations',
          ],
        ]
      : [],
    'work-history': [
      [
        'stats',
        '工作统计',
        'Work statistics',
        'chart',
        section(ui, 'work-history', 'details.work-stats'),
      ],
    ],
  };
}

function familyLinks(ui) {
  return {
    'care-home': [
      ['checklist', '今日清单', 'Daily checklist', 'check', section(ui, 'care-home', '#care-checklist')],
      ['journey', '照护历程', 'Care history', 'history', section(ui, 'care-home', '#family-history')],
    ],
    'care-note': [
      [
        'temp',
        '记录体温',
        'Temperature',
        'edit',
        section(ui, 'care-note', '#v-daily [name=temperature]'),
      ],
      ['notes', '历史记录', 'Past notes', 'history', ui.handlers['note-history']],
    ],
    'my-report': [['prepare', '复诊准备', 'Prepare for visit', 'notes', ui.handlers['family-prepare']]],
    'care-watch': [
      ['monitor', '连续监测', 'Monitoring', 'chart', section(ui, 'care-watch', '#wearable-panel')],
    ],
    'care-assistant': [
      [
        'learning',
        '照护知识',
        'Care topics',
        'book',
        () => ui.show('care-learning'),
        currentRoute() === 'care-learning',
      ],
    ],
    'care-help': [
      ['inbox', '消息与回复', 'Inbox', 'chat', section(ui, 'care-help', '#family-inbox details')],
      ['request', '提交求助', 'Ask for help', 'phone', section(ui, 'care-help', '#v-help')],
    ],
  };
}

function adminLinks(ui) {
  const here = currentPanel();
  const links = (group, items) =>
    items
      .filter(Boolean)
      .map(([id, zh, en, symbol]) => [
        id,
        zh,
        en,
        symbol,
        () => ui.show(panelPath('admin-' + group, id)),
        here === id,
      ]);
  return {
    team: links('team', [
      ['members', '成员与分工', 'Team members', 'team'],
      ['assign', '任务分配', 'Task assignment', 'notes'],
    ]),
    stats: links('stats', [
      ['quality', '期间质量', 'Period quality', 'chart'],
      ['current', '当前质量', 'Current quality', 'check'],
      ['workload', '团队工作量', 'Team workload', 'team'],
    ]),
    settings: links('settings', [
      ['reminders', '照护提醒', 'Care reminders', 'bell'],
      ['limits', '随访与时限', 'Follow-up rules', 'time'],
      ui.hasModelSettings() && ['api', '模型与 API', 'Model & API', 'settings'],
      ui.hasSyncSettings() && ['sync', '模拟库同步', 'Demo sync', 'database'],
    ]),
  };
}

export function installAdminPanels(ui) {
  ui.openAdminPanel = (group, id) => {
    if (!ui.adminActor()) return;
    const entries = adminLinks(ui)[group];
    entries?.find((entry) => entry[0] === id)?.[4]();
  };
  ui.adminTabs = (group) => {
    const { t, action, btn } = ui;
    const tabs = adminLinks(ui)[group].map(([id, zh, en, symbol, , selected]) =>
      btn(
        symbol,
        t(zh, en),
        action('admin-view', group + ':' + id) + ' aria-pressed="' + selected + '"',
        selected ? 'solid' : 'soft',
      ),
    );
    return '<div class="v-row admin-tabs admin-tabs-' + group + '">' + tabs.join('') + '</div>';
  };
}

// The action registry is rebuilt for the signed-in role. Read-only family previews
// retain their main routes but never receive the family's form shortcuts.
export function shortcuts(ui, role) {
  if (role !== ui.role()) return {};
  if (role === 'staff' && ui.signedInStaff()) return staffLinks(ui);
  if (role === 'family') return familyLinks(ui);
  if (role === 'admin') return adminLinks(ui);
  return {};
}
