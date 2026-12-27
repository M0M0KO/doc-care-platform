import { currentRoute } from '../../core/navigation.js';
import { state, demoWorkspace } from '../../data/store.js';
import { staffTasks } from '../../legacy/staff.js';
import { scheduledTime, workTime } from '../staff/schedule.js';
import { collectionName } from '../collection/labels.js';
import { phaseTitle } from '../recovery/model.js';
import { adminQuality } from './quality67.js';

const fraction = (n, d) => (d ? n + ' / ' + d : '—');
const percent = (n, d) => (d ? Math.round((1000 * n) / d) / 10 + '%' : '—');
const join = (...v) => v.filter(Boolean).join(' · ');

export function qualityDashboard(ui) {
  if (currentRoute() !== 'admin-stats' || !ui.admin() || !ui.adminActor()) return '';
  const { t, h, tag, reviewButton, patientOption } = ui;
  const demo =
    demoWorkspace &&
    sessionStorage.getItem('care.access.v2') === 'demo-admin' &&
    ui.adminActor().ref === 'admin';
  const x = adminQuality(state, staffTasks(), workTime(), demo);
  const { care: c, collection: m, wearable: w, study: s } = x;
  const day = x.now.slice(0, 10);
  const users = new Map(ui.staffMembers().map((v) => [v.ref, v.name]));
  const owner = (r) => r.owner && users.get(r.owner);
  const due = (r) => r.due && t('截止 ', 'Due ') + r.due;
  const month = (r) => t(r.months + ' 个月', r.months + (r.months === 1 ? ' month' : ' months'));
  const dates = (r) => [scheduledTime(r.date), scheduledTime(r.end)].filter(Boolean).join(' – ');
  const timed = (r) => join(dates(r), owner(r));
  function exceptions(rows, info, study = false) {
    if (!rows.length) return '';
    return `<ul class="q67-list">${rows
      .map(
        (r) => `<li>
      <div><b>${h(study ? r.patientId : patientOption(r.patientId))}</b><small>${h(info(r))}</small></div>
      ${study ? '' : reviewButton('file', r.patientId, '查看档案', 'View file', 'folder')}</li>`,
      )
      .join('')}</ul>`;
  }
  function disclosure(key, label, value, rows, info, study = false) {
    const attr = `class="q67-metric" data-quality-metric="${key}"`;
    const summary = `<span>${label}</span><span class="q67-value">${value}</span>`;
    return rows.length
      ? `<details ${attr}><summary>${summary}</summary>${exceptions(rows, info, study)}</details>`
      : `<div ${attr}>${summary}</div>`;
  }
  function metric(key, title, base, r, detail, info = timed) {
    const value = r.total
      ? `<strong>${percent(r.count, r.total)}</strong><small>${fraction(r.count, r.total)}</small>${r.gaps.length ? tag(detail + ' ' + r.gaps.length, 'warm') : ''}`
      : tag(t('暂无记录', 'No records'), 'quiet');
    return disclosure(key, `<b>${title}</b><small>${base}</small>`, value, r.gaps, info);
  }
  function panel(name, title, caption, content) {
    return `<section class="v-box" data-quality-panel="${name}"><h3>${title}</h3><p class="v-muted">${caption}</p>${content}</section>`;
  }
  function studyTable() {
    if (!s) return '';
    const stageDetail = (r) =>
      join(
        month(r),
        r.start + ' – ' + r.end,
        r.confirmed
          ? t('窗外确认', 'Confirmed outside window') + ' ' + r.date
          : r.overdue
            ? t('逾期未确认', 'Overdue, unconfirmed')
            : t('待确认', 'Unconfirmed'),
        r.reached ? t('有关联通话', 'Linked call') : t('无关联通话', 'No linked call'),
      );
    const value = (r) => `<span class="q67-stages">
      <span>${t('有效通话', 'Valid call')} <b>${fraction(r.reached, r.total)}</b></span>
      <span>${t('阶段确认', 'Confirmed')} <b>${fraction(r.confirmed, r.total)}</b></span>
      <span>${t('窗内完成', 'In window')} <b>${fraction(r.inWindow, r.total)}</b></span>
      <span>${t('逾期待确认', 'Overdue')} <b>${r.overdue}</b></span></span>`;
    return panel(
      'study',
      t('科研随访质量', 'Research follow-up quality'),
      t(
        `内置模拟队列中在管 ${s.people} 人，已设计划 ${s.planned} 人。尚未进入窗口的 ${s.upcoming} 个阶段暂不计入。`,
        `${s.planned} of ${s.people} active patients in the built-in demo cohort have plans. ${s.upcoming} future windows are excluded.`,
      ),
      `<div class="q67-study">
       <div class="q67-metric"><b>${t('全部阶段', 'All stages')} · ${s.total}</b><span class="q67-value">${value(s)}</span></div>
       ${s.total ? s.stages.map((r) => disclosure(r.phase, `<b>${phaseTitle(r.phase, t)}</b>`, value(r), r.gaps, stageDetail, true)).join('') : ''}</div>
       <p class="v-muted">${s.total ? t('每个已开启的随访窗口计一次。志愿者通话须审核通过，阶段需单独确认。窗内完成按实际随访日期判断。', 'Each started window counts once. Volunteer calls require approval. Stages need separate confirmation. The actual follow-up date determines timeliness.') : t('还没有进入随访窗口的计划。工作人员可在患者档案中设定阶段随访。', 'No follow-up windows have started. Staff can schedule stages in the patient file.')}</p>`,
    );
  }
  const item = (r) =>
    join(
      r.date,
      collectionName(r.key, t),
      r.ready
        ? t('已通过，待结单', 'Passed, task open')
        : r.failed
          ? t('质控未通过', 'Failed QC')
          : r.available
            ? t('待核对', 'Pending checks')
            : t('缺资料', 'Missing data'),
      due(r),
      owner(r),
    );
  const band = (r) => fraction(r.count, r.total) + t(' 分钟', ' min');
  const overdueCollections = m.supplement.filter((r) => r.due && r.due < day).length;
  const gap = t('有缺口', 'With gaps');
  const shortcuts = [
    ['feedback', t('照护待回复', 'Unanswered feedback'), c.feedback.gaps],
    ['followUp', t('随访待确认', 'Unconfirmed visits'), x.followUp.gaps],
    ['supplement', t('资料待补采', 'Repeat collections'), m.supplement],
    ['bandChecks', t('缺测待核实', 'Gap checks'), w.checks.gaps],
  ]
    .map(([key, title, rows]) => {
      const value = `<span>${title}</span><strong>${rows.length}</strong>`;
      return rows.length
        ? `<button type="button" class="metric" ${ui.action('stats-gap', key)}>${value}${ui.icon('arrow', 18)}</button>`
        : `<div class="metric">${value}</div>`;
    })
    .join('');
  const noCareRecords = ![c.plans, c.feedback, c.reviews, c.observations, c.handovers, x.followUp].some(
    (r) => r.total,
  );
  return `<div class="v-stack" id="quality67">
    <div class="v-between"><h2>${t('待跟进清单', 'Follow-up list')}</h2>
    <div class="v-row"><small class="v-muted">${t('截至 ', 'As of ')}${scheduledTime(x.now)} UTC+8</small>${tag(t('在管 ', 'Active ') + x.people)}</div></div>
    <div class="coord-metrics stats-open">${shortcuts}</div>
    ${panel(
      'care',
      t('日常照护与交接', 'Daily care and handovers'),
      noCareRecords
        ? t(
            '暂无到期照护、反馈、复核、交接或阶段随访记录。',
            'No care tasks, feedback, reviews, handovers or follow-up stages due.',
          )
        : t(
            '按当前在管患者统计，展开查看需要处理的记录。',
            'Expand a row to see outstanding work for active patients.',
          ),
      noCareRecords
        ? ''
        : metric(
            'plans',
            t('照护安排完成率', 'Care task completion'),
            t('已到时间的专业照护事项', 'Scheduled care tasks due so far'),
            c.plans,
            t('未完成', 'Open'),
          ) +
            metric(
              'feedback',
              t('照护反馈回复率', 'Feedback answered'),
              t('家属针对照护安排提交的反馈', 'Family comments on care tasks'),
              c.feedback,
              t('待回复', 'Unanswered'),
            ) +
            metric(
              'reviews',
              t('照护决定复核率', 'Care decisions reviewed'),
              t('复核日期在今天或之前的决定', 'Decisions due for review by today'),
              c.reviews,
              t('待复核', 'Pending'),
            ) +
            metric(
              'observations',
              t('行为复评处理率', 'Observation reviews'),
              t('家属和志愿者申请的复评', 'Requested by families and volunteers'),
              c.observations,
              t('待复评', 'Pending'),
              (r) =>
                join(r.origin === 'family' ? t('家属', 'Family') : t('志愿者', 'Volunteer'), timed(r)),
            ) +
            metric(
              'handovers',
              t('仍在接手时限内的交接', 'Handovers within time limit'),
              t(
                `有时间记录的待接手任务，时限 ${c.handoverHours} 小时`,
                `Timestamped pending transfers, ${c.handoverHours} h limit`,
              ),
              c.handovers,
              t('超时', 'Late'),
            ) +
            metric(
              'followUp',
              t('阶段随访确认率', 'Follow-ups confirmed'),
              t('所有在管患者已进入的阶段窗口', 'Started windows for all active patients'),
              x.followUp,
              t('待确认', 'Pending'),
              (r) =>
                join(
                  month(r),
                  timed(r),
                  r.overdue ? t('逾期', 'Overdue') : '',
                  r.reached ? t('有有效通话', 'Valid call') : t('待联系', 'Call needed'),
                ),
            ),
    )}
    ${panel(
      'collection',
      t('多模态采集与质控', 'Multimodal collection and quality control'),
      t(
        `在管患者共 ${m.visits} 次访视，每次访视的每种资料计一项。文件登记不能代替资料核对。`,
        `${m.visits} visits. Each modality counts once per visit. File registration alone does not pass review.`,
      ),
      metric(
        'required',
        t('到期必采项通过率', 'Required items verified'),
        t('已到计划时间的必采项，未定时按访视日', 'Required items due by planned time or visit date'),
        m.required,
        t('未通过', 'Outstanding'),
        item,
      ) +
        metric(
          'checks',
          t('资料质控通过率', 'QC passed'),
          t(
            `已有资料、文件或质控失败的项目，失败 ${m.failed} 项`,
            `Items with data, a file or failed QC. ${m.failed} failed`,
          ),
          m.checks,
          t('待处理', 'Unresolved'),
          item,
        ) +
        disclosure(
          'supplement',
          `<b>${t('待补采', 'Open collection tasks')}</b><small>${t('已布置且未办结', 'Assigned and not closed')}</small>`,
          `<strong>${m.supplement.length}</strong>${overdueCollections ? tag(t('逾期 ', 'Overdue ') + overdueCollections, 'warm') : ''}`,
          m.supplement,
          item,
        ),
    )}
    ${panel(
      'wearable',
      t('手环有效覆盖', 'Wristband coverage'),
      t(
        `${w.start} 至 ${day}，${w.people} 人有佩戴计划。统计已过去的绑定分钟，含缺测时段。`,
        `${w.start} – ${day} · ${w.people} patients with wear plans. Elapsed assigned minutes include missing readings.`,
      ),
      metric(
        'worn',
        t('佩戴率', 'Wear time'),
        t('佩戴分钟 / 已绑定分钟', 'Worn / assigned minutes'),
        w.worn,
        gap,
        band,
      ) +
        metric(
          'heart',
          t('有效心率覆盖率', 'Heart rate coverage'),
          t('有心率读数的分钟 / 已绑定分钟', 'Minutes with HR / assigned minutes'),
          w.heart,
          gap,
          band,
        ) +
        metric(
          'bandChecks',
          t('缺测核实办结率', 'Gap checks closed'),
          t('全部已发起的核实任务，含之前日期', 'All requested checks, including older ones'),
          w.checks,
          t('待核实', 'Open'),
          (r) => join(timed(r), due(r), r.received ? t('已补传', 'Backfilled') : ''),
        ),
    )}
    ${studyTable()}
  </div>`;
}
