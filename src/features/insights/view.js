import { state } from '../../data/store.js';
import { dialog } from '../../core/dom.js';
import { currentRoute } from '../../core/navigation.js';
import { CareCloud } from '../../services/demo-cloud.js';
import { onLeave } from '../coordination/admin-ops.js';
import { scheduledTime, eligible } from '../staff/schedule.js';
import { careSummary } from './summary.js';
import { topics, topicList, reviewState, saveInsight, reviewsOf } from './review.js';

export function registerInsights(ui) {
  const { h, t, btn, action, icon, tag, field, area, tick, modal, forms, handlers, error } = ui;
  const current = () =>
    currentRoute() === 'work-patient' &&
    ui.signedInStaff() &&
    state.patients.find((p) => p.id === state.staffWorkspace.patientId);
  const active = (actor) => actor && !onLeave(state, actor.ref);
  const reviewer = (owner) => owner && ui.staffMembers().find((m) => m.ref === owner);
  const title = () => t('照护智能体 · 变化摘要', 'Care assistant · Changes');
  const updated = (review) =>
    review.changed.length ? topicList(review.changed, t) : t('首次汇总', 'Initial summary');
  const status = (review) =>
    review.changed.length
      ? t('有变化，待复核', 'Changes to review')
      : review.last
        ? t('已复核', 'Reviewed')
        : t('待首次复核', 'First review');
  const flags = (rows) =>
    rows.length ? `<ul class="change-flags">${rows.map((s) => `<li>${h(s)}</li>`).join('')}</ul>` : '';
  const box = () => document.getElementById('care-insights');
  ui.revealInsights = () => {
    const el = box();
    if (!current() || !el) return;
    el.open = true;
    el.scrollIntoView({ block: 'start' });
    el.querySelector('summary').focus({ preventScroll: true });
  };
  const tab = (key, cn, en, symbol) => btn(symbol, t(cn, en), action('insight-source', key), 'soft');
  ui.insights = (c) => {
    const p = current(),
      actor = ui.signedInStaff();
    if (!p || p !== c.patient) return '';
    const review = reviewState(state, p);
    const { cards, prompts, stamp } = careSummary(state, p, c.visit.id, t);
    const owner = reviewer(review.owner);
    const writable = eligible(p) && active(actor);
    const allowed = writable && (!owner || owner.ref === actor.ref) && (!review.last || review.taskId);
    const history = reviewsOf(p).reverse();
    return `<details class="v-box insight-panel" id="care-insights" ${review.taskId ? 'open' : ''}><summary><strong>${icon('chart')}${title()}</strong>${tag(status(review), review.taskId ? 'warm' : 'quiet')}</summary>
   <div class="v-stack">
    ${review.last ? `<p>${t('上次复核 ', 'Last review ')}${h(scheduledTime(review.last.at) + ' · ' + review.last.by)}${review.taskId ? `<br><strong>${t('有更新 ', 'Changed ')}${updated(review)}</strong>` : ''}</p>` : ''}
    <p class="v-muted">${t('采集与手环覆盖对应所选访视', 'Records and wear coverage use the selected visit')}${stamp ? ' ' + h(stamp) : ''}${t('。其他项目按患者历次记录汇总。各项时间可能不同，不能据此推断因果。', ' while the other sections follow the patient over time. Dates may differ and do not indicate causality.')}</p>
    ${review.changedVisits.length ? `<p class="change-flags">${t('资料有更新的访视', 'Visits with updated records')} · ${h(review.changedVisits.map((v) => v.date).join(' / '))}${review.changedVisits.some((v) => v.id !== c.visit.id) ? t('。请切换上方资料日期逐次查看。', ' · Switch the date above to check each visit.') : ''}</p>` : ''}
    <div class="insight-cards">${cards.map((r) => `<section data-insight="${r.key}"><div class="v-between"><h3>${t(...topics[r.key])}</h3>${review.changed.includes(r.key) ? tag(t('有更新', 'Updated'), 'warm') : ''}</div>${r.lines.map((s) => `<p>${h(s)}</p>`).join('')}${flags(r.flags)}</section>`).join('')}</div>
    ${prompts.length ? `<section><h3>${t('建议核对', 'Review prompts')}</h3>${flags(prompts)}</section>` : ''}
    <p class="v-muted">${t('按演示规则汇总。复核仅记录意见，签发报告、调整照护和确认阶段结局需单独办理。', 'Rule-based demo. Review saves a note only. Report sign-off, care changes and outcome confirmation are separate actions.')}</p>
    ${owner && review.taskId ? `<p>${t('复核负责人 ', 'Assigned reviewer ')}${h(owner.name)}</p>` : ''}
    <div class="v-row">${allowed ? btn('check', t('复核变化', 'Review changes'), action('insight-review', p.id), 'solid') : ''}${tab('timeline', '核对时间轴', 'Check timeline', 'time')}${tab('data', '查看采集资料', 'Source records', 'folder')}${tab('report', '查看综合报告', 'Visit report', 'file')}${writable ? btn('edit', t('复核照护计划', 'Review care plan'), action('insight-care', p.id), 'soft') : ''}</div>
    ${history.length ? `<details><summary>${t('复核记录', 'Review history')} (${history.length})</summary>${history.map((r) => `<article class="v-line v-stack"><strong>${h(scheduledTime(r.at))} · ${h(r.by)}</strong><small>${updated(r)}</small><p>${h(r.note)}</p>${r.brief ? `<p>${t('已分享给家属 ', 'Shared with family ')}${h(r.brief)}</p>` : ''}</article>`).join('')}</details>` : ''}
   </div></details>`;
  };
  let snapshot;
  const valid = (id, b) =>
    eligible(current()) &&
    id === current().id &&
    active(ui.signedInStaff()) &&
    b?.closest('#care-insights') === box() &&
    box()?.open;
  handlers['insight-source'] = (key, b) => {
    if (
      current() &&
      box()?.open &&
      b.closest('#care-insights') === box() &&
      ['timeline', 'data', 'report'].includes(key)
    )
      handlers['case-tab'](key);
  };
  handlers['insight-care'] = (id, b) => {
    if (valid(id, b)) ui.openCareDecision(id);
  };
  handlers['insight-review'] = (id, b) => {
    if (!valid(id, b)) return;
    const actor = ui.signedInStaff(),
      review = reviewState(state, current());
    if ((review.last && !review.taskId) || (reviewer(review.owner) && review.owner !== actor.ref))
      return;
    modal(
      t('复核变化', 'Review changes'),
      `<form id="insight-review" data-ui-form="insightReview" class="v-stack">
   <strong>${h(ui.patientOption(id))} · ${h(actor.name)}</strong><p>${updated(review)}</p>
   ${field(t('团队复核意见', 'Internal review'), area('note', '', t('记录核对结果和下一步安排', 'Record your review and next steps'), 'required maxlength="500"'))}
   ${field(t('家属可见说明（选填）', 'Family message (optional)'), area('brief', '', t('仅将这里填写的内容发到家属消息中心', 'Only this text will appear in the family inbox'), 'maxlength="400"'))}
   ${tick('share', t('将以上家属说明分享给家属', 'Share the family message'), '')}
   ${tick('confirmed', t('我已核对相关来源和时间。', 'I checked the sources and dates.'))}
   </form>`,
      'insight-review',
      t('确认复核', 'Confirm review'),
    );
    snapshot = {
      id,
      actor: actor.ref,
      form: dialog.querySelector('#insight-review'),
      revision: review.revision,
      visit: state.staffWorkspace.visitId,
    };
  };
  forms.insightReview = (form, v) => {
    const s = snapshot,
      actor = ui.signedInStaff();
    if (
      !s ||
      form !== s.form ||
      !dialog.open ||
      !s.id ||
      current()?.id !== s.id ||
      actor?.ref !== s.actor ||
      !CareCloud.callsReady ||
      s.visit !== state.staffWorkspace.visitId
    )
      return error(t('请检查账号、档案与同步状态。', 'Check the account, patient and sync status.'));
    const issue = saveInsight(state, s.id, actor, ui.staffMembers(), {
      revision: s.revision,
      note: v('note'),
      brief: v('brief'),
      share: v('share') === 'on',
      confirmed: v('confirmed') === 'on',
    });
    if (issue)
      return error(
        issue === 'review'
          ? t(
              '请填写意见并确认来源。仅在填写家属说明时勾选分享。',
              'Confirm the sources and enter your review. Select sharing only with a family message.',
            )
          : t('记录或权限已变更，请重新打开摘要。', 'Records or access changed. Reopen the summary.'),
      );
    snapshot = null;
    ui.commitWork(t('复核已记录', 'Review recorded'));
    ui.revealInsights();
  };
}
