// 顺序同时决定桌面侧栏和窄屏菜单。页面标题与导航共用一组文案。
export const staffSections = [
  ['work-today', '今日待办', 'Today', 'notes', 'butter'],
  ['work-patients', '患者管理', 'Patients', 'folder', 'mint'],
  ['work-calls', '电话随访', 'Follow-up calls', 'call', 'butter'],
  ['work-requests', '家属求助', 'Family requests', 'family', 'peach'],
  ['work-watch', '手表监测', 'Watch monitoring', 'watch', 'aqua'],
  ['work-records', '资料管理', 'Records', 'camera', 'mint'],
  ['work-reports', '综合报告', 'Reports', 'report', 'sky'],
  ['work-history', '已处理记录', 'Work history', 'calendar', 'lilac'],
];

export const patientSections = [
  ['overview', '概况', 'Overview', 'person'],
  ['timeline', '时间轴', 'Timeline', 'time'],
  ['care', '照护', 'Care', 'heart'],
  ['followup', '随访', 'Calls', 'phone'],
  ['data', '资料', 'Records', 'camera'],
  ['report', '报告', 'Reports', 'file'],
  ['watch', '手环', 'Band', 'watch'],
];

export const adminSections = [
  ['manage', '账号管理', 'Account management', 'account', 'lilac'],
  ['team', '团队管理', 'Team', 'team', 'aqua'],
  ['patients', '全部患者', 'All patients', 'folder', 'mint'],
  ['stats', '数据统计', 'Statistics', 'chart', 'aqua'],
  ['research', '多中心研究', 'Research', 'database', 'mint'],
  ['log', '操作记录', 'Activity log', 'notes', 'peach'],
  ['assistants', '智能体', 'Assistants', 'assistant', 'lilac'],
  ['settings', '系统设置', 'System settings', 'settings', 'peach'],
];

export function staffSection(route) {
  const parent = {
    'work-patient': 'work-patients',
    'work-database': 'work-records',
    'work-integrations': 'work-reports',
  };
  return Object.hasOwn(parent, route) ? parent[route] : route;
}

const titles = {
  'care-home': ['照护首页', 'Home'],
  'my-info': ['传资料', 'Add records'],
  'my-report': ['看报告', 'View report'],
  'care-note': ['记一笔', 'Daily note'],
  'care-watch': ['看手表', 'Watch'],
  'care-help': ['联系工作人员', 'Contact staff'],
  'care-assistant': ['问助手', 'Ask assistant'],
  'care-learning': ['照护知识', 'Care topics'],
  ...Object.fromEntries(staffSections.map(([route, cn, en]) => [route, [cn, en]])),
  'work-patient': ['患者档案', 'Patient file'],
  'work-database': ['导入资料', 'Import records'],
  'work-integrations': ['分析工具', 'Analysis tools'],
  'admin-team': ['团队管理', 'Team'],
  'admin-patients': ['全部患者', 'All patients'],
  'admin-stats': ['数据统计', 'Statistics'],
  'admin-research': ['多中心研究', 'Research'],
  'admin-log': ['操作记录', 'Activity log'],
  'admin-assistants': ['智能体', 'Assistants'],
  'admin-settings': ['系统设置', 'System settings'],
  budget: ['经费估算', 'Budget'],
  architecture: ['平台结构', 'Platform design'],
  scope: ['项目说明', 'Project notes'],
};

export { titles };
