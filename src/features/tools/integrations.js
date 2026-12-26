import { imagingKinds, imagingAgents } from '../../config/imaging.js';
import { legacyHooks } from '../../core/hooks.js';
import { state, selection } from '../../data/store.js';
import { taskLabel } from '../../legacy/imaging.js';
import {
  databaseStatusLabels,
  prepareDatabaseBatch,
  databaseExamplePayload,
  applyDatabaseBatch,
} from '../../legacy/professional.js';
import { staffContext } from '../../legacy/staff.js';

function registerTools(ui) {
  const {
    h,
    t,
    staff,
    ctx,
    tile,
    action,
    go,
    btn,
    tag,
    opt,
    field,
    input,
    area,
    date,
    tick,
    submit,
    modal,
    error,
    choice,
    intro,
    more,
    hint,
    register,
    label,
    options,
    visits,
    handlers,
    forms,
    nameOf,
  } = ui;
  register(
    'work-settings',
    () => `${intro('work-settings', 'menu')}
    <div class="v-tiles">
      ${tile('watch', '佩戴提醒', 'Reminders', action('rules'), 'aqua')}
      ${tile('calendar', '佩戴记录', 'Wear log', action('simulate'), 'butter')}
      ${tile('database', '导入资料', 'Import records', go('work-database'), 'sky')}
      ${tile('assistant', '智能体', 'Assistants', go('work-agent-structure'), 'lilac')}
      ${tile('folder', '分析工具', 'Analysis tools', go('work-integrations'), 'mint')}

    </div>
    `,
  );
  handlers.rules = () => {
    if (!staff()) return;
    const fields = [
      ['missingMinutes', '皮温缺测', 'No skin reading'],
      ['removedMinutes', '手表摘下', 'Watch removed'],
      ['callMinutes', '未回复，转电话随访', 'Call if no reply'],
      ['careIntervalMinutes', '照护提示间隔', 'Care reminder'],
    ];
    modal(
      t('提醒时间（分钟）', 'Delays in minutes'),
      `<form class="v-stack" id="care-rules-form">
      ${hint(t('连续佩戴不代表有人全天值守。', 'Continuous wear does not mean 24-hour staffing.'))}
      <div class="v-two">${fields.map(([key, cn, en]) => field(t(cn, en), input(key, state.careRules[key], 'type="number" min="1" max="10080" step="1" required'))).join('')}</div></form>`,
      'care-rules-form',
      t('保存规则', 'Save rules'),
    );
  };
  handlers.simulate = (id) => {
    if (!staff()) return;
    const current = id || state.devices.find((d) => d.patientId === state.portal.patientId)?.id;
    modal(
      t('记录手表读数', 'Record watch readings'),
      `<form id="simulate-wear-form" class="v-stack">
      ${field(t('手表和患者', 'Watch and patient'), `<select name="device" required>${state.devices.map((d) => opt(d.id, `${d.id} · ${d.patientId}`, current)).join('')}</select>`)}
      <div class="v-choices">${[
        ['missing', 'thermo', '缺读数', 'Missing data'],
        ['removed', 'watch', '手表摘下', 'Taken off'],
        ['recovered', 'ok', '恢复读数', 'Data back'],
      ]
        .map(([val, art, cn, en]) => choice('scenario', val, art, t(cn, en), 'required'))
        .join('')}</div>
      ${field(t('持续分钟数', 'Minutes'), input('minutes', 65, 'required type="number" min="1" max="10080"'))}
      <input type="hidden" name="source" value="手动记录">${hint(t('请核对手表读数，保存后将更新提醒和待办。', 'Check the readings before updating alerts and tasks.'))}</form>`,
      'simulate-wear-form',
      t('保存记录', 'Save'),
    );
  };
  const metadataLabels = {
    etiology: 'Cause',
    onsetDate: 'Onset date',
    medication: 'Medication',
    report: 'Clinical summary',
    tracer: 'Tracer',
    uptake: 'Uptake time (min)',
    units: 'Units',
    reconstruction: 'Reconstruction',
    sampling: 'Sampling rate (Hz)',
    channels: 'Channels',
    reference: 'Reference',
    duration: 'Duration (s)',
    state: 'State or medication',
    events: 'Events',
    sequence: 'Sequence',
    resolution: 'Voxel size',
    orientation: 'Orientation and coverage',
    tr: 'TR (s)',
    volumes: 'Time points',
    condition: 'Condition',
    phase: 'Phase encoding',
    task: 'Task',
    bval: 'b-values',
    bvec: 'Gradient table',
    directions: 'Directions',
    labeling: 'Labelling',
    pld: 'PLD (ms)',
    m0: 'M0 calibration',
    protocol: 'Protocol',
  };
  function meta(kind, values = {}) {
    return imagingKinds[kind].fields
      .map(([k, cn]) =>
        field(t(cn, metadataLabels[k] || k), input(`meta_${k}`, values[k], 'maxlength="500"')),
      )
      .join('');
  }
  handlers['advanced-asset'] = (id) => {
    if (!staff()) return;
    const c = ctx(),
      a = c.assets.find((x) => x.id === id) || {},
      kind = a.kind || 'clinical';
    if (id && !a.id) return;
    modal(
      t('检查登记', 'Test details'),
      `<form id="imaging-asset-form" data-id="${h(id)}" class="v-stack">
      ${ui.contextLine(c)}
      <div class="v-two">${field(
        t('检查', 'Test'),
        `<select id="v-kind" name="kind">${Object.keys(imagingKinds)
          .map((k) => opt(k, nameOf(k), kind))
          .join('')}</select>`,
      )}
      ${field(t('检查日期', 'Test date'), date('date', a.date || c.visit.date))}
      ${field(t('资料类别', 'Record type'), `<select name="level">${options(['已有专业报告', '原始采集', '派生结果'], a.level)}</select>`)}
      ${field(t('来源', 'Source'), input('source', a.source))}</div>
      ${field(t('资料编号', 'Reference'), input('reference', a.reference))}
      ${field(t('结果摘要', 'Findings'), area('summary', a.summary, '', 'maxlength="5000"'))}
      ${field(t('资料授权', 'Permission'), `<select name="permission">${opt('pending', t('待核对', 'Pending'), a.permission)}${opt('approved', t('已确认', 'Confirmed'), a.permission)}</select>`)}
      ${tick('identity', t('已核对患者和时间点', 'Patient and visit verified'), a.identityChecked ? 'checked' : '')}
      ${more(
        t('采集和处理信息', 'Collection details'),
        `<div class="v-two">${field(t('格式', 'Format'), input('format', a.format, 'maxlength="100"'))}${field(t('处理版本', 'Processing version'), input('processingVersion', a.processingVersion, 'maxlength="150"'))}</div>
        <div id="v-metadata" class="v-two">${meta(kind, a.metadata)}</div>${field(t('备注', 'Notes'), area('notes', a.notes))}`,
        false,
        'notes',
      )}
      </form>`,
      'imaging-asset-form',
      t('保存', 'Save'),
    );
  };
  document.addEventListener('change', (e) => {
    if (e.target.id === 'v-kind') document.getElementById('v-metadata').innerHTML = meta(e.target.value);
  });
  const previewTexts = new Map(),
    previewKey = (c) => `${c.patient.id}|${c.visit.id}`;
  function dbError(e) {
    const msg =
      e instanceof SyntaxError
        ? t('无法读取 JSON，请检查格式。', 'Check the JSON format.')
        : t(
            e.message,
            'Check the patient, visit, source IDs, versions and record format. Nothing was imported.',
          );
    error(msg);
  }
  register('work-database', () => {
    const c = staffContext(),
      key = previewKey(c),
      b =
        selection.databasePreview?.patientId === c.patient.id &&
        selection.databasePreview?.visitId === c.visit.id
          ? selection.databasePreview
          : null;
    const en = {
      new: 'New',
      update: 'Update',
      duplicate: 'Duplicate · Skip',
      'mapping-conflict': 'Patient or visit conflict',
      stale: 'Older version',
      'version-conflict': 'Version conflict',
    };
    const conflict = b?.records.some((r) =>
      ['mapping-conflict', 'stale', 'version-conflict'].includes(r.status),
    );
    return `${intro('work-database', 'database', btn('file', t('回报告', 'Reports'), go('work-reports')))}${visits(c, true)}
      ${hint(t('请先去除个人身份信息。不要填写账号密码。', 'Remove personal identifiers and passwords before importing.'))}
      <div class="v-box v-stack"><div class="v-between"><h2>${t('先预览，再核对', 'Preview and check')}</h2>${btn('folder', t('载入模板', 'Load template'), action('db-example'), 'soft')}</div>
        ${more(
          t('粘贴 JSON', 'Paste JSON'),
          `<form id="v-json" class="v-stack" data-ui-form="db-preview">
        ${field('JSON', area('payload', previewTexts.get(key), '', 'maxlength="250000" required'))}${submit('v-json', t('预览', 'Preview'), 'search')}</form>`,
          !!previewTexts.get(key) && !b,
          'edit',
        )}
        <p class="v-error" role="alert" data-error></p>
        ${
          b
            ? `<div class="v-row">${tag(b.source === '演示临床数据库' ? t('临床数据库', 'Clinical database') : b.source)}${h(b.externalPatientId)} · ${h(b.externalVisitId)}</div>
          ${b.records.map((r) => `<article class="v-line"><div class="v-between"><b>${h(r.sourceRecordId)} · ${h(nameOf(r.content.kind))}</b>${tag(t(databaseStatusLabels[r.status], en[r.status]), r.status.includes('conflict') || r.status === 'stale' ? 'warm' : '')}</div><p>${h(r.content.date)} · ${h(label(r.content.level))} · v${h(r.version)}</p></article>`).join('')}
          ${b.records.some((r) => r.content.date !== c.visit.date) ? hint(t('有检查日期和档案日期不同，请先核对。', 'Some test dates differ from the visit date. Check them before importing.'), true) : ''}
          ${
            conflict
              ? hint(t('存在冲突，整批未导入。', 'Conflict found. No records were imported.'), true)
              : `<form id="v-import" data-ui-form="db-apply" class="v-stack">
            ${tick('confirm', t(`我已核对 ${h(c.patient.id)} 和 ${h(c.visit.date)} 的对应关系。`, `I checked the mapping to ${h(c.patient.id)} and ${h(c.visit.date)}.`))}
            ${submit('v-import', t('导入档案', 'Import records'), 'database')}</form>`
          }`
            : ''
        }
      </div>`;
  });
  function preview(data) {
    if (!staff()) return;
    const c = ctx();
    selection.databasePreview = null;
    try {
      selection.databasePreview = prepareDatabaseBatch(JSON.parse(data), c.patient.id, c.visit.id);
      legacyHooks.render();
    } catch (e) {
      legacyHooks.render();
      dbError(e);
    }
  }
  document.addEventListener('input', (e) => {
    if (e.target.closest('#v-json')) {
      previewTexts.set(previewKey(ctx()), e.target.value);
      if (selection.databasePreview) {
        selection.databasePreview = null;
        const f = document.getElementById('v-import');
        if (f) f.hidden = true;
        error(t('内容已变，请重新预览。', 'Text changed. Preview again.'));
      }
    }
  });
  handlers['db-example'] = () => {
    const data = JSON.stringify(databaseExamplePayload(), null, 2);
    previewTexts.set(previewKey(ctx()), data);
    preview(data);
  };
  forms['db-preview'] = (f, v) => preview(v('payload'));
  forms['db-apply'] = (f, v, d) => {
    if (!staff() || !d.has('confirm') || !selection.databasePreview) return;
    const c = ctx(),
      b = selection.databasePreview;
    if (previewKey(c) !== `${b.patientId}|${b.visitId}`) return;
    try {
      const result = applyDatabaseBatch(b, true);
      if (!result) return;
      selection.databasePreview = null;
      const { added, updated, skipped } = result;
      legacyHooks.render();
      ui.success(
        t('导入完成', 'Import complete'),
        t(
          `新建 ${added}，更新 ${updated}，跳过 ${skipped}`,
          `${added} added · ${updated} updated · ${skipped} skipped`,
        ),
        result.result?.report,
      );
    } catch (e) {
      dbError(e);
    }
  };
  const agentNames = {
    clinical: 'Clinical',
    pet: 'PET',
    eeg: 'EEG',
    'mri-anat': 'Structural MRI',
    'mri-func': 'Functional MRI',
    'mri-dwi': 'Diffusion MRI',
    'mri-perf': 'Perfusion MRI',
    'mri-other': 'Other MRI',
    fusion: 'Summary',
  };
  function agentName(a) {
    return t(a.name, agentNames[a.id] || a.id);
  }
  register('work-integrations', () => {
    const c = staffContext();
    const job = state.imaging.jobs.findLast(
      (j) => j.patientId === c.patient.id && j.visitId === c.visit.id,
    );
    const statuses = {
      missing: 'No matching data',
      'metadata-blocked': 'Check details and permission',
      'runtime-pending': 'Waiting for analysis service',
    };
    return `${intro('work-integrations', 'menu', btn('notes', t('检查准备情况', 'Check inputs'), action('plan-inputs'), 'solid'))}${visits(c, true)}
      ${hint(t('只核对登记项，不运行脑电或影像分析。', 'Checks recorded inputs only. No EEG or imaging analysis runs.'))}
      ${job ? more(t(`上次核对 · ${job.id}`, `Last check · ${job.id}`), job.tasks.map((task) => `<div class="v-between v-line"><b>${h(t(task.name, agentNames[task.agentId]))}</b>${tag(t(taskLabel(task.status), statuses[task.status]))}</div>`).join(''), true, 'notes') : ''}
      `;
  });
  handlers['plan-inputs'] = () => {
    if (!staff()) return;
    const c = ctx(),
      job = legacyHooks.planImagingJob(c.patient.id, c.visit.id);
    if (!job) return;
    if (!job.reused) state.imaging.jobs.push(job);
    legacyHooks.save();
    legacyHooks.render();
    legacyHooks.toast(
      job.reused ? t('已复用上次核对', 'Reused previous check') : t('已核对输入', 'Inputs checked'),
    );
  };
  handlers.agent = (id) => {
    const a = imagingAgents.find((a) => a.id === id),
      c = state.imaging.connectors.find((v) => v.agentId === id);
    if (!staff() || !a || !c) return;
    modal(
      agentName(a),
      `<form class="v-stack" id="agent-connector-form" data-agent="${h(id)}">${hint(t('请填写服务地址，不要输入密码或密钥。', 'Enter the service address. Never enter passwords or keys.'))}
      ${field(t('地址', 'Endpoint'), input('endpoint', c.endpoint, 'maxlength="180" type="url"'))}
      ${field(t('模型或流程', 'Model or process'), input('model', c.model, 'maxlength="150"'))}
      ${field(t('版本', 'Version'), input('version', c.version, 'maxlength="120"'))}</form>`,
      'agent-connector-form',
      t('保存草稿', 'Save draft'),
    );
  };
}
export { registerTools };
