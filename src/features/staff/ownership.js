import { workTime } from './schedule.js';

export const defaultStaffRef = 'team-lin';
export const secondStaffRef = 'team-zhou';

export function taskOwner(assignments, id, members) {
  const saved = assignments[id];
  const member = saved?.staffRef && members.find((m) => m.ref === saved.staffRef);
  return {
    ref: member?.ref || '',
    name: member?.name || saved?.operator || '',
    unresolved: !!(saved?.staffRef || saved?.operator) && !member,
  };
}

export function assignTask(data, task, member, actor, at = workTime(), detail = {}) {
  const previous = data.taskAssignments[task.id];
  const ref = member?.ref || '';
  if (!previous && !ref) return false;
  if (previous?.staffRef === ref && (!previous.operator || ref)) return false;
  const event = {
    at,
    by: actor.name,
    from: previous?.operator || '',
    to: member?.name || '',
    ...detail,
  };
  const history = [...(previous?.history || [])];
  if (previous?.handoff)
    history.push({
      event: 'withdraw',
      at,
      by: actor.name,
      from: previous.operator,
      to: previous.handoff.to,
    });
  history.push(event);
  data.taskAssignments[task.id] = {
    patientId: task.patientId,
    operator: member?.name || '',
    staffRef: ref,
    updatedAt: at,
    history,
    ...(previous?.volunteer ? { volunteer: previous.volunteer } : {}),
    ...(previous?.staffOnly ? { staffOnly: true } : {}),
  };
  return true;
}

export function scopeTasks(rows, scope, current, owners) {
  if (scope === 'mine')
    return rows.filter((task) => current && owners.get(task.id)?.ref === current.ref);
  if (scope === 'unassigned') return rows.filter((task) => !owners.get(task.id)?.ref);
  return rows;
}
