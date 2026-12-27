import { currentRoute } from '../../core/navigation.js';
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
  const { handlers, openQueue, show } = ui;
  const today = ui.queueSelection('work-today');
  const calls = ui.queueSelection('work-calls');
  const requests = ui.queueSelection('work-requests');
  const watch = ui.queueSelection('work-watch');
  const selected = state.staffWorkspace;
  const hasPatient = state.patients.some((p) => !p.archivedAt);
  return {
    'work-today': [
      [
        'mine',
        '我的待办',
        'My tasks',
        'person',
        () => openQueue('work-today', 'all', 'mine'),
        today.scope === 'mine',
      ],
      ['team', '团队待办', 'Team tasks', 'team', () => openQueue('work-today'), today.scope === 'team'],
      [
        'unassigned',
        '待分配',
        'Unassigned',
        'time',
        () => openQueue('work-today', 'all', 'unassigned'),
        today.scope === 'unassigned',
      ],
      [
        'transfer',
        '交接任务',
        'Hand over',
        'arrow',
        () => handlers['team-hand'](ui.signedInStaff().ref),
      ],
    ],
    'work-patients': [
      ['new-file', '新建档案', 'New file', 'plus', () => handlers['new-patient']()],
      hasPatient && [
        'timeline',
        '患者时间轴',
        'Patient timeline',
        'history',
        ui.openCurrentTimeline,
        currentRoute() === 'work-patient' && selected.tab === 'timeline',
      ],
    ],
    'work-calls': [
      ['calendar', '随访日历', 'Calendar', 'calendar', section(ui, 'work-calls', '#call-calendar')],
      ['schedule', '安排随访', 'Schedule call', 'plus', () => handlers.schedule()],
      ['upcoming', '后续计划', 'Upcoming calls', 'time', handlers.upcoming, calls.when === 'later'],
      ['reviews', '志愿者审核', 'Volunteer reviews', 'check', ui.openReviews, calls.filter === 'checks'],
    ],
    'work-requests': [
      [
        'pending',
        '待处理',
        'Pending',
        'chat',
        () => openQueue('work-requests', 'pending'),
        requests.filter === 'pending',
      ],
      [
        'progress',
        '跟进中',
        'In progress',
        'time',
        () => openQueue('work-requests', 'progress'),
        requests.filter === 'progress',
      ],
      [
        'late',
        '已逾期',
        'Overdue',
        'alert',
        () => openQueue('work-requests', 'late'),
        requests.filter === 'late',
      ],
    ],
    'work-watch': [
      [
        'alerts',
        '待核实提醒',
        'Open alerts',
        'bell',
        () => openQueue('work-watch'),
        watch.filter === 'all',
      ],
      [
        'devices',
        '全部手表',
        'All watches',
        'watch',
        () => openQueue('work-watch', 'devices'),
        watch.filter === 'devices',
      ],
      hasPatient && [
        'monitor',
        '连续监测',
        'Monitoring',
        'chart',
        section(ui, 'work-watch', '#wearable-panel'),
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
      ['request', '提交求助', 'Ask for help', 'phone', section(ui, 'care-help', '.callback-info')],
    ],
  };
}

function adminLinks(ui) {
  const byRole = ui.activeAccountFilter();
  const filter = ui.activeTeamFilter();
  const account = (action, id) => onPage(ui, 'account-settings', () => ui.handlers[action](id));
  const tasks = (id) => onPage(ui, 'admin-team', () => ui.handlers['team-filter'](id));
  return {
    manage: [
      ['create-account', '新增账号', 'New account', 'plus', account('add-account')],
      byRole && [
        'families',
        '患者与家属',
        'Families',
        'family',
        account('account-filter', 'family'),
        byRole === 'family',
      ],
      byRole && [
        'employees',
        '工作人员',
        'Staff',
        'staff',
        account('account-filter', 'staff'),
        byRole === 'staff',
      ],
      byRole && [
        'volunteers',
        '志愿者',
        'Volunteers',
        'heart',
        account('account-filter', 'volunteer'),
        byRole === 'volunteer',
      ],
    ],
    team: [
      ['members', '成员与分工', 'Team members', 'team', tasks('all'), filter === 'all'],
      ['unowned', '未分配', 'Unassigned', 'person', tasks('none'), filter === 'none'],
      ['handover', '待接手', 'Handovers', 'arrow', tasks('handover'), filter === 'handover'],
      ['reply', '待回复', 'Awaiting reply', 'chat', tasks('reply'), filter === 'reply'],
      ['overdue', '已逾期', 'Overdue', 'alert', tasks('late'), filter === 'late'],
    ],
    stats: [
      ['quality', '工作质量', 'Work quality', 'check', section(ui, 'admin-stats', '#quality-metrics')],
      [
        'workload',
        '团队工作量',
        'Workload',
        'chart',
        section(ui, 'admin-stats', '#work-stats .coord-table'),
      ],
    ],
    settings: [
      ['reminders', '照护提醒', 'Reminders', 'bell', section(ui, 'admin-settings', '#admin-rules')],
      [
        'limits',
        '随访与时限',
        'Follow-up rules',
        'time',
        section(ui, 'admin-settings', '#coord-settings'),
      ],
      ui.hasModelSettings() && [
        'api',
        '模型与 API',
        'Model & API',
        'settings',
        section(ui, 'admin-settings', '#agent-settings'),
      ],
    ],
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
