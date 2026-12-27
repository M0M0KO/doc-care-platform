// The first entry is the landing page. A fifth value keeps existing standalone URLs working.
export const staffPanels = {
  'work-calls': [
    ['calls', '随访列表', 'Call list', 'phone'],
    ['calendar', '随访日历', 'Calendar', 'calendar'],
    ['reviews', '志愿者审核', 'Volunteer reviews', 'check'],
  ],
  'work-watch': [
    ['watch', '待核实提醒', 'Open alerts', 'bell'],
    ['devices', '全部手表', 'All watches', 'watch'],
    ['monitor', '连续监测', 'Monitoring', 'chart'],
  ],
  'work-records': [
    ['records', '患者资料', 'Patient records', 'file'],
    ['collection', '多模态采集', 'Collection', 'folder'],
    ['import', '导入资料', 'Import records', 'database', 'work-database'],
  ],
  'work-reports': [
    ['reports', '报告概览', 'Report overview', 'file'],
    ['ask', '患者问答', 'Patient Q&A', 'chat'],
    ['agents', '智能体工作台', 'Agent workspace', 'bot'],
    ['analysis', '分析工具', 'Analysis tools', 'chart', 'work-integrations'],
  ],
  'work-history': [
    ['history', '处理记录', 'Completed work', 'history'],
    ['stats', '工作统计', 'Work statistics', 'chart'],
  ],
};

export const familyPanels = {
  'care-home': [
    ['today', '今日概览', 'Today', 'home'],
    ['checklist', '今日清单', 'Daily checklist', 'check'],
    ['journey', '照护历程', 'Care history', 'history'],
  ],
  'care-note': [
    ['record', '日常记录', 'New note', 'edit'],
    ['notes', '历史记录', 'Past notes', 'history'],
  ],
  'my-report': [
    ['report', '评估与报告', 'Reports', 'file'],
    ['prepare', '复诊准备', 'Prepare for visit', 'notes'],
  ],
  'care-watch': [
    ['watch', '手表概况', 'Watch overview', 'watch'],
    ['monitor', '连续监测', 'Monitoring', 'chart'],
  ],
  'care-assistant': [
    ['chat', '照护问答', 'Ask a question', 'chat'],
    ['learning', '照护知识', 'Care topics', 'book', 'care-learning'],
  ],
  'care-help': [
    ['inbox', '消息与回复', 'Messages', 'chat'],
    ['request', '提交求助', 'Ask for help', 'phone'],
  ],
};

export const workspacePanelIds = Object.fromEntries(
  Object.entries({ ...staffPanels, ...familyPanels }).map(([route, items]) => [
    route,
    items.filter((item) => !item[4]).map((item) => item[0]),
  ]),
);
