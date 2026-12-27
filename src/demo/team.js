import { defaultStaffRef, secondStaffRef } from '../features/staff/ownership.js';
import { eligible } from '../features/staff/schedule.js';
import { onePatient } from '../features/wearable/devices.js';

export const lin = { ref: defaultStaffRef, name: '林晓' };
export const zhou = { ref: secondStaffRef, name: '周岚' };
export const members = [lin, zhou];

// Only an original, uniquely identified demo file can receive sample history.
export function originalPatient(data, id, by) {
  const p = onePatient(data, id);
  const enrolled = '2026-11-' + String(7 + Number(id.slice(-2))).padStart(2, '0');
  if (
    eligible(p) &&
    p.enrolled === enrolled &&
    enrolled <= by &&
    p.records?.[0]?.date === enrolled &&
    p.records[0].text === '完成演示档案登记与资料授权记录'
  )
    return p;
}
