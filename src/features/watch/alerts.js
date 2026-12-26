import { BASE_DATE } from '../../core/constants.js';

export function activeDevices(data) {
  const archived = new Set(data.patients.filter((p) => p.archivedAt).map((p) => p.id));
  return data.devices.filter((d) => !archived.has(d.patientId));
}

function careFlags(device, rules) {
  const flags = [];
  if (device.wear.missingMinutes >= rules.missingMinutes) flags.push('温度数据持续缺测');
  if (device.wear.contact === 'removed' && device.wear.removedMinutes >= rules.removedMinutes)
    flags.push('持续停戴');
  return flags;
}

function evaluateCareAlerts(state) {
  for (const device of state.devices) {
    const flags = careFlags(device, state.careRules);
    if (!flags.length) continue;
    const patient = state.patients.find((item) => item.id === device.patientId);
    if (!patient || patient.archivedAt || patient.vitalStatus === 'deceased-verified') continue;
    const id = `WEAR-${device.id}-${device.wear.episode}`;
    const elapsed = Math.max(device.wear.missingMinutes, device.wear.removedMinutes);
    const existing = state.careAlerts.find((alert) => alert.id === id);
    if (existing) {
      existing.flags = flags;
      existing.elapsed = elapsed;
      if (
        existing.status === 'family' &&
        !device.wear.responded &&
        elapsed >= state.careRules.callMinutes
      )
        existing.status = 'call';
      continue;
    }
    state.careAlerts.push({
      id,
      patientId: device.patientId,
      deviceId: device.id,
      flags,
      elapsed,
      status: elapsed >= state.careRules.callMinutes ? 'call' : 'family',
      created: `${BASE_DATE} 09:42`,
      contactRecords: [],
      reminder: '家属端提醒已模拟生成',
      outcome: '',
      nextContact: '',
    });
  }
}

export { evaluateCareAlerts };
