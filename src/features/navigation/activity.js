import { timelineStamp } from '../staff/schedule.js';

export function sidebarActivity(state, role, patientId, today) {
  const values = Array(7).fill(0);
  let label = ['活动记录', 'Activity'];
  // Normalize to Beijing calendar dates before comparing whole days.
  const end = today?.length === 10 && timelineStamp(today) === today ? Date.parse(today) : NaN;
  function count(at) {
    const day = timelineStamp(at).slice(0, 10);
    const age = (end - Date.parse(day)) / 86400000;
    if (age >= 0 && age < 7) values[6 - age]++;
  }

  if (role === 'family') {
    label = ['新增照护记录', 'New care notes'];
    if (patientId) {
      for (const note of state.dailyCareRecords || []) {
        if (note.patientId === patientId) count(note.createdAt || note.date);
      }
    }
  } else if (role === 'staff') {
    label = ['随访动态', 'Follow-up activity'];
    for (const patient of state.patients || []) {
      for (const row of patient.records || []) {
        if (row.result || row.volunteerId || row.type === 'appointment') count(row.date);
      }
    }
  } else if (role === 'admin') {
    label = ['新增求助', 'New requests'];
    for (const request of state.serviceRequests || []) count(request.createdAt || request.date);
  }
  return { values, label };
}
