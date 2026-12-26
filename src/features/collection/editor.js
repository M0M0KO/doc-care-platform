import { state } from '../../data/store.js';
import { currentRoute } from '../../core/navigation.js';
import { CareCloud } from '../../services/demo-cloud.js';
import { collectionTaskId, getCollection, saveCollection } from './model.js';
import { collectionName, categories, checks, plans, contextFields, dateGap } from './labels.js';
import { workTime, scheduledTime } from '../staff/schedule.js';
import { onLeave } from '../coordination/admin-ops.js';

const workPage = () => ['work-records', 'work-patient'].includes(currentRoute());
export function registerCollectionEditor(ui, showBoard) {
  const { h, t, input, field, tick, area, opt, handlers, forms, error, modal, tag, more, staffMembers } =
    ui;
  let snapshot;
  const errors = {
    owner: [
      '请由当前负责人办理补采。需要换人时，请先在待办中交接或由管理员改派。',
      'Only the current owner can update this request. Use a handover or admin reassignment to change owners.',
    ],
    visit: ['本次访视已变动，请重新选择。', 'Select this visit again.'],
    field: ['请核对填写的内容与选项。', 'Check the fields and choices.'],
    date: ['请核对采集日期。', 'Check the collection date.'],
    time: [
      '起止时间请按先后填写，开始时间应与采集日期一致。',
      'Check the times and ensure the start matches the collection date.',
    ],
    task: ['请填写补采原因，选择在岗负责人和期限。', 'Choose an available owner, due date and reason.'],
    reason: [
      '请说明不适用、未通过或补采的原因。',
      'Explain why this item is not applicable, failed or needs attention.',
    ],
    qc: ['请先登记资料再核对，或检查质控状态。', 'Register evidence before marking it as checked.'],
    clinical: ['请核对临床信息和发病日期。', 'Check the clinical fields and onset date.'],
  };
  function clinicalFields(c, date) {
    return `<fieldset><legend>${t('临床与照护', 'Clinical and care')}</legend>
    <div class="cc-fields">${contextFields
      .map(([key, cn, en]) =>
        field(
          t(cn, en),
          key === 'onsetDate'
            ? input(key, c[key] || '', 'type="date"')
            : key === 'history'
              ? area(key, c[key] || '', '', 'maxlength="500"')
              : input(key, c[key] || '', 'maxlength="300"'),
        ),
      )
      .join('')}</div>
      <small id="cc-onset" aria-live="polite">${elapsed(date, c.onsetDate)}</small></fieldset>`;
  }
  function elapsed(date, onset) {
    const gap = dateGap(date, onset);
    return gap == null
      ? t('发病时间不详可留空。', 'Leave unknown dates blank.')
      : gap < 0
        ? t('发病日期晚于访视，请核对。', 'Onset is after this visit.')
        : t(`本次访视距发病或受伤 ${gap} 天`, `${gap} days from onset to visit`);
  }
  function sourceList(row) {
    const labels = {
      raw: t('原始数据', 'Raw'),
      report: t('书面报告', 'Report'),
      derived: t('分析结果', 'Results'),
      assessment: t('评估表', 'Assessment'),
      note: t('记录', 'Note'),
      file: t('文件', 'File'),
    };
    return row.sources.length
      ? more(
          t(`查看来源（${row.sources.length}）`, `Sources (${row.sources.length})`),
          row.sources
            .map(
              (s) =>
                `<div class="v-line"><b>${h([s.date, s.time, labels[s.level] || s.kind].filter(Boolean).join(' · '))}</b><p>${h(s.source || s.id)}</p>${s.summary ? `<small>${h(s.summary)}</small>` : ''}</div>`,
            )
            .join(''),
        )
      : '';
  }
  function history(row) {
    const events = {
      opened: t('发起补采', 'Opened'),
      closed: t('结束补采', 'Closed'),
      updated: t('更新补采', 'Updated'),
    };
    return row.history?.length
      ? more(
          t('补采记录', 'Request history'),
          row.history
            .slice()
            .reverse()
            .map(
              (item) =>
                `<div class="v-line"><b>${h(events[item.event] || '')} · ${h(scheduledTime(item.at) || item.at)}</b>
      <p>${h([item.actor?.name || item.actor, staffMembers().find((m) => m.ref === item.owner)?.name, item.due, item.reason, item.note].filter(Boolean).join(' · '))}</p></div>`,
            )
            .join(''),
          false,
          'time',
        )
      : '';
  }
  const choose = (key, options, value) =>
    `<select name="${key}">${options.map(([v, cn, en]) => opt(v, t(cn, en), value)).join('')}</select>`;
  function active() {
    if (!ui.staff() || !workPage()) return;
    const c = ui.ctx();
    if (c.patient.archivedAt && !ui.admin()) return;
    return c;
  }
  handlers['collection-edit'] = (key) => {
    const c = active();
    if (!c) return;
    const model = getCollection(state, c.patient.id, c.visit.id);
    const row = model?.rows.find((r) => r.key === key);
    if (!row) return;
    const locked = row.task && row.owner !== ui.signedInStaff()?.ref;
    const readonly = ui.admin() || locked;
    const sample = row.sample ? tag(t('示例', 'Sample'), 'quiet') : '';
    const owner = staffMembers().find((m) => m.ref === row.owner);
    const assignees = staffMembers().filter(
      (m) => !onLeave(state, m.ref, workTime()) || m.ref === owner?.ref,
    );
    const clinical = key === 'clinical';
    const scale = ['CRS-R', 'SECONDs'].includes(key);
    const files = `<div class="v-row">${categories.map(([k, cn, en]) => tick(k, t(cn, en), (row[k] ? 'checked ' : '') + (row.locked?.[k] ? 'disabled' : ''))).join('')}</div>`;
    const body = `<form class="v-stack" id="collection-editor" data-ui-form="collectionEdit" data-patient="${h(c.patient.id)}" data-visit="${h(c.visit.id)}" data-key="${h(key)}">
      <div class="v-row"><b>${h(ui.patientOption(c.patient.id))}</b>${h(c.visit.date)} ${sample}</div>
      ${sourceList(row)}
      ${clinical ? clinicalFields(model.clinical, c.visit.date) : ''}
      <fieldset><legend>${t('采集安排 · 北京时间', 'Collection · UTC+8')}</legend>
      <div class="cc-fields">
        ${field(t('本次计划', 'Plan'), choose('plan', plans, row.plan))}
        ${field(t('计划时间', 'Planned time'), input('plannedAt', row.plannedAt, 'type="datetime-local"'))}
        ${field(t('实际采集日期', 'Collection date'), input('date', row.date, 'type="date"'))}
        ${field(t('质控状态', 'Quality check'), choose('qc', checks, row.qc))}
        ${field(t('实际开始时间', 'Actual start'), input('start', row.start, 'type="datetime-local"'))}
        ${field(t('实际结束时间', 'Actual end'), input('end', row.end, 'type="datetime-local"'))}
      </div><small>${t('只知道日期时，起止时间留空。', 'If you only know the date, leave both times blank.')}</small></fieldset>
      ${
        scale
          ? `<small>${t('评分和专业核对请在原评估表中完成。', 'Use the assessment form to record or review scores.')}</small>`
          : `<fieldset><legend>${t('已收资料', 'Received materials')}</legend>
      ${files}<small>${t('仅登记收到的资料类别。已有来源自动勾选，原文件仍由原机构保管。', 'Records categories only. Existing sources are included automatically. Originals stay with their provider.')}</small></fieldset>`
      }
      ${field(t('缺失、质控未通过或不适用的原因', 'Reason for missing data, failed QC or exclusion'), area('reason', row.reason || '', '', 'maxlength="300"'))}
      ${field(t('备注与处理结果', 'Notes and resolution'), area('note', row.note || '', '', 'maxlength="500"'))}
      <fieldset><legend>${t('补采任务', 'Collection request')}</legend>
        ${tick('task', row.task ? t('继续跟进，取消勾选可结束补采', 'Continue follow-up. Uncheck to close.') : t('安排补采', 'Request collection'), row.task ? 'checked' : '')}
        <div class="cc-fields" data-cc-owner ${row.task ? '' : 'hidden'}>
        ${field(t('负责人', 'Owner'), `<select name="owner">${opt('', t('选择工作人员', 'Select staff'))}${assignees.map((m) => opt(m.ref, m.name, owner?.ref || (!row.task && ui.signedInStaff()?.ref))).join('')}</select>`)}
        ${field(t('完成期限', 'Due date'), input('due', row.due, 'type="date"'))}</div></fieldset>
      ${row.task && !ui.admin() ? `<small>${t(...errors.owner)}</small>` : ''}
      ${history(row)}
      </form>`;
    modal(collectionName(key, t), body, readonly ? '' : 'collection-editor', t('保存', 'Save'));
    const form = document.getElementById('collection-editor');
    snapshot = readonly
      ? null
      : { form, taskId: row.task ? collectionTaskId(c.visit.id, row) : '', owner: row.owner };
    const fields = form.elements;
    fields.owner.disabled = row.task;
    function taskFields() {
      const show = fields.task.checked;
      form.querySelector('[data-cc-owner]').hidden = !show;
      fields.owner.required = fields.due.required = show;
      fields.reason.required = show || fields.plan.value === 'skip' || fields.qc.value === 'fail';
    }
    taskFields();
    form.addEventListener('change', (e) => {
      if (e.target.name === 'start' && e.target.value) fields.date.value = e.target.value.slice(0, 10);
      if (e.target.name === 'onsetDate')
        form.querySelector('#cc-onset').textContent = elapsed(c.visit.date, e.target.value);
      taskFields();
    });
    if (readonly) form.querySelectorAll('input,textarea,select').forEach((el) => (el.disabled = true));
  };
  forms.collectionEdit = (form, value, d) => {
    const actor = ui.signedInStaff(),
      c = active();
    const { patient, visit, key } = form.dataset;
    if (!actor || c?.patient.id !== patient || c.visit.id !== visit) return error(t(...errors.visit));
    if (!CareCloud.callsReady) return error(t('请先核对同步状态。', 'Check sync status first.'));
    const row = getCollection(state, patient, visit)?.rows.find((item) => item.key === key);
    if (
      !row ||
      snapshot?.form !== form ||
      (row.task
        ? row.owner !== actor.ref ||
          snapshot.owner !== row.owner ||
          snapshot.taskId !== collectionTaskId(visit, row)
        : snapshot.taskId)
    )
      return error(t(...errors.owner));
    const patch = Object.fromEntries(
      ['date', 'plan', 'plannedAt', 'start', 'end', 'qc', 'reason', 'note'].map((k) => [k, value(k)]),
    );
    patch.task = d.has('task');
    if (patch.task) {
      patch.owner = row.task ? row.owner : value('owner');
      patch.due = value('due');
      if (
        !staffMembers().some((m) => m.ref === patch.owner) ||
        (patch.owner !== row.owner && onLeave(state, patch.owner))
      )
        return error(t(...errors.task));
    }
    if (key === 'clinical')
      patch.clinical = Object.fromEntries(contextFields.map(([k]) => [k, value(k)]));
    if (!['CRS-R', 'SECONDs'].includes(key))
      for (const [k] of categories) if (!row.locked?.[k]) patch[k] = d.has(k);
    const result = saveCollection(state, patient, visit, key, patch, actor);
    if (!result.ok) return error(t(...(errors[result.error] || errors.field)));
    snapshot = null;
    showBoard();
    ui.commitWork(t('已保存采集记录', 'Collection saved'));
  };
}
