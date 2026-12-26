import { dialog } from '../../core/dom.js';
import { currentRoute } from '../../core/navigation.js';
import { state } from '../../data/store.js';
import { CareCloud } from '../../services/demo-cloud.js';
import { openStaffPatient } from '../../legacy/staff.js';
import { scheduledTime } from '../staff/schedule.js';
import { assessmentWhen } from '../assessments/visits.js';
import {
  behaviorItems,
  eligibleAssessments,
  observationState,
  processBehavior,
  staffForReview,
} from './review.js';

export function registerGuidedReview(ui) {
  const {
    h,
    t,
    btn,
    tag,
    action,
    field,
    opt,
    modal,
    area,
    forms,
    handlers,
    staffMembers,
    signedInStaff,
    error,
  } = ui;
  const professional = () => ui.role() === 'staff' && ui.staff() && signedInStaff();
  const owner = (item) => staffForReview(state, staffMembers(), item.owner);
  const stateText = (row) => {
    const status = observationState(row);
    if (status === 'reviewed')
      return row.behaviorReview.decision === 'linked'
        ? t('已关联复评记录', 'Reassessment linked')
        : t('已核实反馈', 'Feedback reviewed');
    return status === 'accepted'
      ? t('工作人员已接手', 'Staff reviewing')
      : t('待专业复评', 'Awaiting professional review');
  };

  // Family-facing copy is deliberately limited to the reply and public status.
  ui.observationProgress = (row) => {
    if (!row?.requestReview || !state.dailyCareRecords.includes(row)) return '';
    const patientId = ui.role() === 'family' ? ui.familyId() : ui.admin() ? state.portal.patientId : '';
    if (
      row.patientId !== patientId ||
      state.portal.patientId !== patientId ||
      state.portal.mode !== 'family'
    )
      return '';
    const check = row.behaviorReview;
    return `<div class="guide-box" data-review-progress>${tag(stateText(row))}
      ${check?.status === 'reviewed' && check.reply ? `<p><b>${t('工作人员回复', 'Staff reply')}</b> · ${h(scheduledTime(check.at))}</p><p>${h(check.reply)}</p>` : ''}</div>`;
  };
  const actionFor = (name, item) =>
    action(name, item.key) + ` data-patient="${h(item.patientId)}" data-version="${item.revision}"`;
  const kind = (item) =>
    item.origin === 'family'
      ? t('家属观察', 'Family observation')
      : t('志愿者转交', 'Volunteer referral');
  const info = (
    item,
  ) => `<p>${h(item.detail)}</p><small>${kind(item)} · ${item.observedAt ? h(scheduledTime(item.observedAt)) : t('发生时间待核实', 'Observation time unconfirmed')}
    ${item.origin === 'volunteer' ? t(' · 通话记录单独审核', ' · Call reviewed separately') : ''}</small>`;
  function linked(item) {
    const id = item.row.behaviorReview?.assessmentId;
    return id && eligibleAssessments(state, item).find((r) => r.id === id);
  }
  function card(item, patientPage, actor) {
    const check = item.row.behaviorReview,
      assignee = owner(item),
      complete = item.state === 'reviewed';
    let controls = '';
    if (!complete) {
      if (!assignee)
        controls = btn(
          'notes',
          t('接手复评', 'Accept review'),
          actionFor('behavior-accept', item),
          'soft',
        );
      else if (assignee.ref === actor.ref)
        controls = btn(
          'notes',
          t('处理复评', 'Review observation'),
          actionFor('behavior-process', item),
          'solid',
        );
    }
    const record = linked(item);
    if (record)
      controls += btn(
        'file',
        t('查看复评记录', 'Reassessment') + ' · ' + record.type + ' · ' + assessmentWhen(record),
        actionFor('behavior-detail', item),
        'soft',
      );
    if (!patientPage)
      controls += btn(
        'folder',
        t('查看档案', 'Patient file'),
        action('patient', item.patientId),
        'plain',
      );
    else if (complete)
      controls += btn(
        'calendar',
        t('复核照护计划', 'Review care plan'),
        actionFor('behavior-plan', item),
        'soft',
      );
    return `<article class="v-line guided-item" data-behavior-key="${h(item.key)}">
      <div class="v-between"><b>${h(ui.patientOption(item.patientId))}</b>${tag(stateText(item.row), complete ? '' : 'warm')}</div>
      ${info(item)}
      ${check ? `<small>${h(check.by)} · ${h(scheduledTime(check.at))}</small>` : ''}
      ${complete ? `<p>${h(check.note)}</p>${check.reply ? `<p>${t('家属可见', 'Family reply')} · ${h(check.reply)}</p>` : ''}` : ''}
      <div class="v-row">${controls}</div></article>`;
  }
  ui.behaviorQueue = (patientId = '', scope = 'team') => {
    const actor = professional();
    if (!actor) return '';
    const items = behaviorItems(state, patientId).filter(
      (item) =>
        patientId ||
        (item.state !== 'reviewed' &&
          (scope === 'mine'
            ? owner(item)?.ref === actor.ref
            : scope === 'unassigned'
              ? !owner(item)
              : true)),
    );
    if (!items.length) return '';
    const open = items.filter((i) => i.state !== 'reviewed').length;
    return `<details class="v-more" id="behavior-queue"><summary>${ui.icon('notes')}${t('行为复评', 'Behavior review')} · ${t(`待处理 ${open} 项`, `${open} open`)}</summary>
      <div class="v-stack"><small>${t('原始观察与专业量表分开记录。处理反馈不会修改评分或照护计划。', 'Observations and assessments stay separate. Reviewing feedback does not edit scores or care plans.')}</small>
      ${items.map((i) => card(i, !!patientId, actor)).join('')}</div></details>`;
  };

  // A patient file can only act on records belonging to its current patient.
  function resolve(key, element) {
    if (!professional() || !['work-today', 'work-patient'].includes(currentRoute())) return;
    const { patient, version } = element.dataset;
    if (currentRoute() === 'work-patient' && patient !== state.staffWorkspace.patientId) return;
    const matches = behaviorItems(state, patient).filter(
      (r) => r.key === key && r.revision === Number(version),
    );
    return matches.length === 1 ? matches[0] : null;
  }
  function commit(item, fields) {
    if (
      !item ||
      !CareCloud.callsReady ||
      !processBehavior(state, professional(), staffMembers(), {
        patientId: item.patientId,
        key: item.key,
        revision: item.revision,
        ...fields,
      })
    ) {
      error(
        t(
          '请核对处理权限、同步状态、复评记录和必填项。',
          'Check access, sync status, assessment and required fields.',
        ),
      );
      return;
    }
    ui.commitWork(t('已保存复评进度', 'Review progress saved'));
    const queue = document.getElementById('behavior-queue');
    if (queue) queue.open = true;
  }
  handlers['behavior-accept'] = (key, b) => commit(resolve(key, b), { action: 'accept' });
  handlers['behavior-detail'] = (key, b) => {
    const item = resolve(key, b);
    const record = item && linked(item);
    if (record) handlers['scale-detail'](record.id);
  };
  handlers['behavior-process'] = (key, b) => {
    const item = resolve(key, b);
    if (!item || item.state !== 'accepted' || item.owner !== professional().ref) return;
    const choices = eligibleAssessments(state, item);
    modal(
      t('处理行为复评', 'Review behavior'),
      `<form id="behavior-review" data-ui-form="behaviorReview" class="v-stack"
      data-patient="${h(item.patientId)}" data-key="${h(key)}" data-version="${item.revision}">
      <b>${h(ui.patientOption(item.patientId))}</b>${info(item)}
      ${field(
        t('处理方式', 'Review outcome'),
        `<select name="decision" required>
        ${opt('', t('请选择', 'Choose an outcome'))}${choices.length ? opt('linked', t('关联已核对的复评量表', 'Link a reviewed reassessment')) : ''}
        ${opt('documented', t('已核实情况，未做量表复评', 'Feedback checked without a new assessment'))}</select>`,
      )}
      <div data-behavior-match hidden>${field(
        t('专业复评记录', 'Professional reassessment'),
        `<select disabled name="assessmentId">
        ${opt('', t('选择已核对记录', 'Choose reviewed record'))}${choices.map((r) => opt(r.id, r.type + ' · ' + assessmentWhen(r) + ' · ' + r.id)).join('')}</select>`,
      )}</div>
      <small>${t('只可关联该患者在观察后或同日的已核对量表。时刻不全时，请自行核对先后顺序。', 'Only reviewed assessments for this patient on or after the reported day can be linked. Verify order if times are incomplete.')}</small>
      <div>${btn('plus', t('前往录入或核对量表', 'Enter or review an assessment'), actionFor('behavior-record', item), 'soft')}</div>
      ${field(t('核实依据和处理记录（内部）', 'Basis and outcome (internal)'), area('note', '', '', 'maxlength="500" required'))}
      ${item.origin === 'family' ? field(t('给家属的回复（家属可见）', 'Reply visible to the family'), area('reply', '', '', 'maxlength="500" required')) : ''}
      </form>`,
      'behavior-review',
      t('保存处理结果', 'Save review'),
    );
    const form = dialog.querySelector('#behavior-review');
    form.elements.decision.onchange = () => {
      const show = form.elements.decision.value === 'linked';
      form.querySelector('[data-behavior-match]').hidden = !show;
      form.elements.assessmentId.disabled = !show;
      form.elements.assessmentId.required = show;
    };
  };
  handlers['behavior-record'] = (key, b) => {
    const item = resolve(key, b);
    if (!item || item.state !== 'accepted' || item.owner !== professional().ref) return;
    if (dialog.open) dialog.close();
    openStaffPatient(item.patientId, 'data');
  };
  forms.behaviorReview = (form, val) => {
    if (!dialog.open || form.id !== 'behavior-review') return;
    commit(resolve(form.dataset.key, form), {
      action: 'complete',
      decision: val('decision'),
      assessmentId: val('assessmentId'),
      note: val('note'),
      reply: val('reply'),
    });
  };
  handlers['behavior-plan'] = (key, b) => {
    const item = resolve(key, b);
    if (!item || item.state !== 'reviewed' || currentRoute() !== 'work-patient') return;
    const options = state.personalCarePlans.filter((p) => p.patientId === item.patientId);
    modal(
      t('复核照护计划', 'Review care plan'),
      `<section class="v-stack">
      <p>${h(item.row.behaviorReview.note)}</p>
      ${options
        .map(
          (p) => `<div class="v-between"><span>${h(p.date)} · ${h(p.title)}</span>
        ${btn('edit', t('复核', 'Review'), actionFor('behavior-care', item) + ` data-plan="${h(p.id)}"`, 'soft')}</div>`,
        )
        .join('')}
      ${btn('plus', t('新增照护安排', 'New care task'), actionFor('behavior-care', item), 'soft')}</section>`,
    );
  };
  handlers['behavior-care'] = (key, b) => {
    const item = resolve(key, b);
    if (!item || item.state !== 'reviewed' || currentRoute() !== 'work-patient') return;
    const id = b.dataset.plan;
    if (id && !state.personalCarePlans.some((p) => p.patientId === item.patientId && p.id === id))
      return;
    if (dialog.open) dialog.close();
    if (id) handlers['care-review'](id);
    else handlers.plan();
    const form = dialog.querySelector('#care-plan-review');
    const record = linked(item);
    if (form && record && form.elements.basis.value === 'manual') {
      const basis = 'assessment:' + record.id;
      if (Array.from(form.elements.basis.options).some((o) => o.value === basis)) {
        form.elements.basis.value = basis;
        form.elements.basis.dispatchEvent(new Event('change', { bubbles: true }));
      }
    }
  };
}
