// 条目依次为图片序号、底色、中英文名称、中英文问题。
const rows = {
  note: [
    0,
    '#fff1cf',
    '记一笔',
    'Daily note',
    '刚才患者睁开了眼睛。你想把这件事记下来。',
    'The patient opened their eyes. You want to write it down.',
  ],
  camera: [
    1,
    '#e2f5e9',
    '传资料',
    'Add records',
    '你想把检查单的照片交给照护团队。',
    'You have a photo of a test result to share with the care team.',
  ],
  report: [
    4,
    '#e6f1ff',
    '看报告',
    'View report',
    '家属和医生都补了资料，你想看看汇总结果。',
    'You want to see a summary of all the recent records.',
  ],
  watch: [
    3,
    '#dff4f2',
    '看手表',
    'Watch',
    '想知道今天戴了多久，还有多少电。',
    'How long was the watch worn? How much battery is left?',
  ],
  ask: [
    2,
    '#f0eafa',
    '问助手',
    'Ask assistant',
    '想问智能助手，今天有哪些照护安排。',
    'You want to ask the digital assistant about today’s care plan.',
  ],
  help: [
    6,
    '#ffeadd',
    '找人帮忙',
    'Get help',
    '你想请工作人员给你回个电话。',
    'You want a staff member to call you back.',
  ],
  call: [
    6,
    '#fff1cf',
    '打电话',
    'Calls',
    '上次没人接，你要找到今天该回拨的任务。',
    'There was no answer last time. Find the calls you need to make again today.',
  ],
  check: [
    7,
    '#e2f5e9',
    '核对资料',
    'Review',
    '家属填了一份评估表，等你对照原报告检查。',
    'A family copied assessment scores. You need to check them against the original.',
  ],
  request: [
    5,
    '#ffeadd',
    '家属求助',
    'Requests',
    '有位家属发来求助，你要找到这条消息并回复。',
    'A family asked for help. Find the message to reply.',
  ],
};
const grid = {
  family: ['note', 'camera', 'report', 'watch', 'ask', 'help'],
  staff: ['call', 'check', 'request'],
};
const order = {
  family: ['camera', 'help', 'note', 'watch', 'report', 'ask'],
  staff: ['check', 'request', 'call'],
};

export { rows, grid, order };
