export function eventName(event, t) {
  const names = {
    delegate: ['志愿者派单', 'Volunteer assignment'],
    volunteerClaim: ['志愿者认领', 'Call claimed by volunteer'],
    volunteerReturn: ['志愿者退回', 'Call returned to staff'],
    offer: ['发起交接', 'Handover offered'],
    accept: ['确认接手', 'Handover accepted'],
    withdraw: ['撤回交接', 'Handover withdrawn'],
    decline: ['退回交接', 'Handover declined'],
    reassign: ['管理改派', 'Reassignment'],
    disable: ['负责人停用', 'Owner disabled'],
    coverStart: ['替班接手', 'Cover started'],
    coverEnd: ['替班交回', 'Cover returned'],
    leaveWithdraw: ['替班撤回交接', 'Handover withdrawn for leave'],
    leave: ['登记请假替班', 'Cover scheduled'],
    stopLeave: ['取消或提前结束替班', 'Cover cancelled or ended early'],
    archive: ['归档患者', 'Patient archived'],
    restore: ['恢复患者档案', 'Patient restored'],
    coordinator: ['档案负责人', 'Care coordinator'],
    group: ['调整患者分组', 'Group change'],
    grant: ['新增随访权限', 'Call access granted'],
    revoke: ['移除随访权限', 'Call access removed'],
    add: ['新增资料', 'Record added'],
    update: ['修改资料', 'Record changed'],
    remove: ['移除资料', 'Record removed'],
    approved: ['审核通过', 'Call approved'],
    returned: ['退回补充', 'Clarification requested'],
    resubmit: ['补充重交', 'Call resubmitted'],
    create: ['创建账号', 'Account created'],
    enable: ['恢复账号', 'Account enabled'],
    assign: ['调整分配', 'Patient assignment'],
    duties: ['更新成员分工', 'Duties updated'],
    accountOff: ['停用账号', 'Account disabled'],
    claim: ['接手求助', 'Request accepted'],
    assignStaff: ['任务分配', 'Task assigned'],
  };
  return t(...(Object.hasOwn(names, event) ? names[event] : names.assignStaff));
}
export function describeChange(row, t) {
  if (row.event === 'volunteerReturn') return row.reason;
  if (row.event === 'volunteerClaim') return t('认领本轮随访', 'Claimed this round');
  if (row.event === 'delegate' && !row.to) return t('由工作人员随访', 'Staff call');
  const fallback = row.event === 'group' ? t('未分组', 'Ungrouped') : t('待分配', 'Unassigned');
  const hideBlank = ['grant', 'revoke'].includes(row.event);
  return [
    hideBlank ? row.to : row.from || row.to ? (row.from || fallback) + ' → ' + (row.to || fallback) : '',
    row.reason,
  ]
    .filter(Boolean)
    .join(' · ');
}
