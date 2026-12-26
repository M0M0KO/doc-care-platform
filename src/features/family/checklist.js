import { recordRef } from '../../core/records.js';
import { timelineStamp, workTime } from '../staff/schedule.js';

const familySource = '家属记录完成';

// Plans and observations already feed the patient timeline. Keep those as the source of truth.
export function checklistDays(data, patient, today = workTime().slice(0, 10)) {
  const days = new Map();
  function day(date) {
    if (!days.has(date)) days.set(date, { date, plans: [], notes: 0, items: [] });
    return days.get(date);
  }
  const valid = (date) => date && date.length === 10 && date <= today && timelineStamp(date) === date;
  day(today);
  for (const plan of data.personalCarePlans) {
    if (plan.patientId === patient.id && valid(plan.date)) day(plan.date).plans.push(plan);
  }
  for (const note of data.dailyCareRecords) {
    if (note.patientId === patient.id && valid(note.date)) day(note.date).notes++;
  }
  for (const entry of patient.dailyCare || []) {
    if (!valid(entry.date) || (!entry.items?.length && !entry.observationAt)) continue;
    const group = day(entry.date);
    group.items = entry.items || [];
    group.observationAt = entry.observationAt;
  }
  return [...days.values()]
    .sort((a, b) => b.date.localeCompare(a.date))
    .map((group) => {
      const { date, plans, notes, items, observationAt } = group;
      const rows = [
        ...plans
          .sort((a, b) => String(a.time).localeCompare(String(b.time)))
          .map((plan) => ({
            key: 'plan-' + plan.id,
            title: [plan.time, plan.title].filter(Boolean).join(' · '),
            detail: [plan.source, plan.operator].filter(Boolean).join(' · '),
            done: !!plan.completed,
            locked: plan.completed && plan.completionSource !== familySource,
          })),
        { key: 'observe', done: !!(notes || observationAt), notes, locked: notes > 0 },
        ...items.map((item) => ({ key: 'item-' + item.id, title: item.title, done: !!item.doneAt })),
      ];
      return { date, rows, done: rows.filter((row) => row.done).length };
    });
}

function personalDay(patient, date) {
  patient.dailyCare ||= [];
  const saved = patient.dailyCare.find((entry) => entry.date === date);
  if (saved) return saved;
  const entry = { date, items: [], observationAt: '' };
  patient.dailyCare.push(entry);
  return entry;
}

export function addCareItem(patient, date, value, now = workTime()) {
  const title = value.trim();
  if (!title || title.length > 80 || patient.archivedAt || date !== now.slice(0, 10)) return false;
  const { items } = personalDay(patient, date);
  if (items.some((item) => item.title === title)) return false;
  items.push({ id: recordRef(), title, doneAt: '' });
  return true;
}

export function removeCareItem(patient, date, key, now = workTime()) {
  if (patient.archivedAt || date !== now.slice(0, 10)) return false;
  const items = patient.dailyCare?.find((entry) => entry.date === date)?.items;
  const index = items?.findIndex((item) => 'item-' + item.id === key && !item.doneAt) ?? -1;
  if (index < 0) return false;
  items.splice(index, 1);
  return true;
}

export function setCareItem(data, patient, date, key, done, now = workTime()) {
  if (patient.archivedAt || date !== now.slice(0, 10)) return false;
  if (key === 'observe') {
    if (data.dailyCareRecords.some((x) => x.patientId === patient.id && x.date === date)) return false;
    const entry = personalDay(patient, date);
    entry.observationAt = done ? now : '';
  } else if (key.startsWith('plan-')) {
    const plan = data.personalCarePlans.find(
      (x) => x.patientId === patient.id && x.date === date && 'plan-' + x.id === key,
    );
    if (!plan || !!plan.completed === done || (plan.completed && plan.completionSource !== familySource))
      return false;
    plan.completed = done;
    if (done) {
      plan.completedAt = now;
      plan.completionSource = familySource;
    } else {
      delete plan.completedAt;
      delete plan.completionSource;
    }
  } else {
    const item = patient.dailyCare
      ?.find((x) => x.date === date)
      ?.items.find((x) => 'item-' + x.id === key);
    if (!item) return false;
    item.doneAt = done ? now : '';
  }
  return true;
}
