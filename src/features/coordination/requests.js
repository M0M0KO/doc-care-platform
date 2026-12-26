import { newCareId } from '../../core/records.js';
import { workTime, timelineStamp } from '../staff/schedule.js';
import { assignTask } from '../staff/ownership.js';

export function openQuestion(data, patientId, topic, body, fields = {}, person = null) {
  const id = newCareId('SRV', data.serviceRequests);
  const request = {
    id,
    patientId,
    type: topic,
    notes: body,
    createdAt: workTime(),
    status: '待工作人员处理',
    ...fields,
  };
  data.serviceRequests.push(request);
  if (person) assignTask(data, request, person, person, request.createdAt);
  return request;
}
export const isClosed = (r) => r.status === '已完成';
export const awaitingReply = (r) => r.status !== '已完成' && (!r.history?.length || !!r.needsReply);
export function requestDate(r) {
  return [r.createdAt || r.date, r.history?.at(-1)?.date, r.questions?.at(-1)?.date]
    .map(timelineStamp)
    .sort()
    .at(-1);
}
export function requestTitle(r, ui) {
  const { t, label } = ui;
  if (r.origin === 'volunteer') return t('随访转交的问题', 'Question from a call');
  if (r.change) return t('申请调整回拨时间', 'Callback change request');
  if (r.parentId) return t('继续追问', 'Follow-up question');
  return label(r.quickTopic || r.type);
}
