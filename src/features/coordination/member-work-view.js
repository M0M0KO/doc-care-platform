import { scheduledTime } from '../staff/schedule.js';
import { handledTitle } from './additional.js';
import { taskName } from './dispatch.js';
import { callOutcomes } from './stats-activity.js';

export function showMemberWork(ui, member, work, dates) {
  const { t, h, tag, icon } = ui;
  const { volunteer, patients, open, incoming, done, calls } = work;
  const role = volunteer ? t('志愿者', 'Volunteer') : t('工作人员', 'Staff');
  const statuses = {
    coordinator: t('档案负责人', 'File owner'),
    following: t('任务跟进', 'Task owner'),
    delegated: t('已受派', 'Assigned'),
    authorised: t('已授权', 'Authorised'),
    available: t('可认领', 'Available to claim'),
    pending: t('待审核', 'Awaiting review'),
    returned: t('待补充', 'Edits needed'),
  };
  const outcomes = callOutcomes(t);
  const reviews = {
    approved: t('审核通过', 'Approved'),
    pending: statuses.pending,
    returned: t('退回补充', 'Returned for edits'),
  };
  const row = (id, title, detail = '', badge = '') => {
    const name = ui.patientOption(id);
    return `<li data-patient-id="${h(id)}">${ui.reviewButton('file', id, name, name, '')}
      <span>${h(title)}${detail ? `<small>${h(detail)}</small>` : ''}</span>${badge}</li>`;
  };
  const group = (key, symbol, title, items, empty, extra = '') =>
    `<details class="v-more" data-member-group="${key}" open>
      <summary>${icon(symbol, 18)}<span>${title}</span>${tag(items.length)}${extra}</summary>
      ${items.length ? `<ul>${items.join('')}</ul>` : `<p class="v-muted">${empty}</p>`}
    </details>`;

  const assigned = group(
    'patients',
    'folder',
    volunteer ? t('授权患者', 'Authorised patients') : t('负责患者', 'Patients in care'),
    patients.map((p) => row(p.patientId, statuses[p.status])),
    t('暂无患者', 'No current patients'),
  );
  const pending = group(
    'open',
    'notes',
    t('当前待办', 'Open now'),
    open.map((r) => {
      if (r.correction)
        return row(
          r.patientId,
          t('补充随访记录', 'Revise call record'),
          scheduledTime(r.since),
          tag(statuses.returned, 'warm'),
        );
      const handoff = r.assignment?.handoff;
      const details = [
        r.due
          ? scheduledTime(r.due)
          : r.since
            ? t('提交于 ', 'Submitted ') + scheduledTime(r.since)
            : '',
        handoff && t(`待${handoff.to}接手`, `Awaiting ${handoff.to}`),
        !volunteer &&
          r.task.category === 'contact' &&
          r.assignment?.volunteer &&
          t('受派志愿者 · ', 'Volunteer · ') + r.assignment.volunteer.name,
      ];
      return row(
        r.patientId,
        taskName(r.task, ui),
        details.filter(Boolean).join(' · '),
        r.overdue ? tag(t('已逾期', 'Overdue'), 'warm') : '',
      );
    }),
    t('暂无待办', 'No open tasks'),
  );

  const handovers = incoming.length
    ? group(
        'incoming',
        'arrow',
        t('待接手', 'Incoming handovers'),
        incoming.map(({ task, from, at, late }) =>
          row(
            task.patientId,
            taskName(task, ui),
            [from && t('来自 ', 'From ') + from, scheduledTime(at)].filter(Boolean).join(' · '),
            late ? tag(t('接手超时', 'Overdue'), 'warm') : '',
          ),
        ),
      )
    : '';
  const closed = volunteer
    ? ''
    : group(
        'done',
        'check',
        t('已办结任务', 'Closed tasks'),
        done.map((r) => row(r.patientId, handledTitle(r, ui), scheduledTime(r.at))),
        t('期间暂无办结任务', 'No tasks closed in this period'),
      );
  const completed = calls.filter((c) => c.result === 'contacted' && c.review === 'approved').length;
  const phone = group(
    'calls',
    'phone',
    t('通话记录', 'Calls'),
    calls.map((c) =>
      row(
        c.patientId,
        outcomes[c.result] || t('电话随访', 'Follow-up'),
        scheduledTime(c.at),
        reviews[c.review] ? tag(reviews[c.review], c.review === 'approved' ? '' : 'warm') : '',
      ),
    ),
    t('期间暂无通话', 'No calls in this period'),
    volunteer && calls.length
      ? tag(t(`完成随访 ${completed} 次`, `${completed} completed follow-ups`), 'quiet')
      : '',
  );
  ui.modal(
    `${member.name} · ${role}`,
    `<div class="member-work">${assigned}${pending}${handovers}
    <div class="v-between member-period"><strong>${t('所选日期内', 'Selected period')}</strong><small>${dates}</small></div>
    ${closed}${phone}</div>`,
  );
}
