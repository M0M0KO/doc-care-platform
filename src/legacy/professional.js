import { imagingKinds } from '../config/imaging.js';
import { BASE_DATE } from '../core/constants.js';
import { escapeHtml } from '../core/dom.js';
import { legacyHooks } from '../core/hooks.js';
import { routeNames, navigate } from '../core/navigation.js';
import { companionNow, newCareId } from '../core/records.js';
import { selection, state } from '../data/store.js';
import { scopeRequirements } from './care.js';
import { patientOptions, heading, pages } from './dashboard.js';
import { familyContext } from './portal.js';
import { canonicalReportInput } from '../features/reports/inputs.js';
import { currentInformationDraft, reportDocumentHtml } from './reports.js';
import { staffContext } from './staff.js';

Object.assign(routeNames, { 'work-reports': '报告与总智能体', 'work-database': '数据库资料接入' });
const staffNavBeforeProfessional = legacyHooks.staffNavHtml;
legacyHooks.staffNavHtml = function () {
  return staffNavBeforeProfessional().replace('>报告</a>', '>报告与智能体</a>');
};
let professionalInputKind = 'clinical';
selection.databasePreview = null;
let professionalUpdateReason = '';

function sourceDifference(before, after) {
  // Stable identity is independent of the number assigned in the displayed list.
  const key = (s) =>
    s.assetId ? `asset:${s.assetId}` : s.type === '本次输入' ? `note:${s.group}` : `record:${s.source}`;
  const describe = (s) => [
    s.title,
    s.group,
    s.date,
    s.source,
    s.text,
    s.type,
    s.revision || 1,
    s.metadataGaps || [],
  ];
  const added = [],
    changed = [],
    removed = [],
    reviewed = [];
  function compare(oldRows, newRows, identity, content, label, isScale = false) {
    const old = new Map((oldRows || []).map((r) => [identity(r), r]));
    for (const row of newRows || []) {
      const k = identity(row),
        prev = old.get(k);
      if (!prev) added.push(label(row));
      else {
        if (
          JSON.stringify(canonicalReportInput(content(prev))) !==
          JSON.stringify(canonicalReportInput(content(row)))
        )
          changed.push(label(row));
        if (isScale && row.reviewed && !prev.reviewed) reviewed.push(label(row));
      }
      old.delete(k);
    }
    for (const row of old.values()) removed.push(label(row));
  }
  compare(before?.sources, after.sources, key, describe, (s) => s.title);
  compare(
    before?.assessmentSnapshot,
    after.assessmentSnapshot,
    (a) => a.id,
    ({ reviewed, reviewer, reviewDate, ...record }) => record,
    (a) => a.type,
    true,
  );
  compare(
    before?.outcomeSnapshot,
    after.outcomeSnapshot,
    (a) => a.id,
    (r) => r,
    () => '随访',
  );
  return { added, changed, removed, reviewed };
}
const getInformationBeforeProfessional = legacyHooks.getInformationReport;
legacyHooks.getInformationReport = function (patientId, visitId, draft) {
  const previous = state.informationReports
    .filter((report) => report.patientId === patientId && report.visitId === visitId)
    .at(-1);
  const result = getInformationBeforeProfessional(patientId, visitId, draft);
  if (result && !result.reused) {
    result.report.update = {
      reason:
        professionalUpdateReason ||
        (state.portal.mode === 'staff' ? '工作人员整理现有资料' : '家属补充或查看资料'),
      actor: state.portal.mode === 'staff' ? '工作人员' : '家属端',
      previousReportId: previous?.id || '',
      difference: sourceDifference(previous, result.report),
    };
    state.reportUpdates.push({
      reportId: result.report.id,
      patientId,
      visitId,
      date: companionNow(),
      ...result.report.update,
    });
  }
  return result;
};
function updatePatientInformationReport(patientId, visitId, reason) {
  const previousPatient = selection.imagingPatientId,
    previousVisit = selection.imagingVisitId;
  selection.imagingPatientId = patientId;
  selection.imagingVisitId = visitId;
  professionalUpdateReason = reason;
  try {
    return legacyHooks.getInformationReport(patientId, visitId, currentInformationDraft());
  } finally {
    professionalUpdateReason = '';
    selection.imagingPatientId = previousPatient;
    selection.imagingVisitId = previousVisit;
  }
}
function openProfessionalWorkspace(patientId = state.staffWorkspace.patientId, visitId = '') {
  const latest = state.informationReports.filter((report) => report.patientId === patientId).at(-1);
  state.staffWorkspace.patientId = patientId;
  state.staffWorkspace.visitId = visitId || latest?.visitId || '';
  state.staffWorkspace.tab = 'report';
  staffContext();
  legacyHooks.save();
  navigate('work-reports');
  window.scrollTo(0, 0);
}
function professionalContextSelector(context) {
  return `<div class="professional-context"><label>患者<select id="professional-patient">${patientOptions(context.patient.id)}</select></label><label>资料时间点<select id="professional-visit">${context.visits.map((visit) => `<option value="${visit.id}" ${visit.id === context.visit.id ? 'selected' : ''}>${visit.date} · ${escapeHtml(visit.label)}</option>`).join('')}</select></label><button class="text-button" data-work-action="add-visit">新增时间点</button><span class="professional-shared-note">家属与工作人员资料共同汇总</span></div>`;
}
function professionalModalityStrip(context) {
  const sources = legacyHooks.informationSources(
    context.patient.id,
    context.visit.id,
    context.draft,
  ).sources;
  return `<div class="professional-modality-strip">${[
    ['clinical', '临床'],
    ['pet', 'PET'],
    ['eeg', 'EEG'],
    ['mri', 'MRI'],
  ]
    .map(([kind, title]) => {
      const count = sources.filter((source) => source.group === kind).length;
      return `<article class="professional-modality-card ${count ? 'has-data' : ''}"><button class="professional-modality-select" data-professional-action="input-kind" data-kind="${kind === 'mri' ? 't1' : kind}"><strong>${title}</strong><span>${count ? `${count}条已纳入信息` : '可继续补充'}</span></button><button class="text-button modality-upload" data-upload-action="open" data-kind="${kind}" aria-label="上传${title}资料">上传资料</button></article>`;
    })
    .join('')}</div>`;
}
function professionalInputPanel(context) {
  const draft = state.professionalDrafts.find(
    (item) => item.patientId === context.patient.id && item.visitId === context.visit.id,
  );
  const kind = draft?.kind || professionalInputKind;
  return `<section class="card professional-input"><div class="family-panel-heading"><h2>补充已有信息</h2><span class="count-label">草稿自动保存</span></div><form id="professional-input-form"><div class="form-grid"><label class="form-field">资料类型<select name="kind" id="professional-input-kind">${Object.entries(
    imagingKinds,
  )
    .map(([id, type]) => `<option value="${id}" ${kind === id ? 'selected' : ''}>${type.title}</option>`)
    .join(
      '',
    )}</select></label><label class="form-field">记录 / 检查日期<input class="field" name="date" type="date" required value="${escapeHtml(draft?.date || context.visit.date)}"></label></div><label class="form-field section-space">临床信息或已有结果<textarea name="summary" required maxlength="5000" placeholder="填写已知病程、已有检查报告或专科Agent结果。其他模态可稍后补充。">${escapeHtml(draft?.summary || '')}</textarea></label><label class="form-field section-space">信息来源<input class="field" name="source" required maxlength="150" value="${escapeHtml(draft?.source || '工作人员记录（演示）')}" placeholder="机构、原报告或记录人员"></label><label class="check-line"><input name="confirmed" type="checkbox" ${draft?.confirmed ? 'checked' : ''} required>已核对患者、时间点与本资料的使用授权（演示）</label><button class="button primary professional-generate" type="submit">保存并更新初步报告</button></form><p class="professional-input-note">本页整理已有信息。原始影像与信号可从数据库登记，专科分析结果就绪后继续补入。</p></section>`;
}
function professionalSourceList(context) {
  const sources = legacyHooks.informationSources(
    context.patient.id,
    context.visit.id,
    context.draft,
  ).sources;
  return `<details class="card professional-sources"><summary>本时间点资料与来源（${sources.length}条已纳入 / ${context.assets.length}份登记）</summary><div>${sources.map((source) => `<article><strong>${escapeHtml(source.title)}</strong><p>${escapeHtml(source.date)} · ${escapeHtml(source.source)}</p><small>${escapeHtml(source.type)}</small></article>`).join('')}${context.assets.length ? `<div class="professional-asset-links">${context.assets.map((asset) => `<button class="text-button" data-work-action="edit-asset" data-id="${asset.id}">${imagingKinds[asset.kind].title} · ${escapeHtml(asset.reference)} · 查看登记</button>`).join('')}</div>` : ''}</div></details>`;
}
function professionalChangeLabel(report) {
  const change = report.update?.difference;
  if (!change) return '保留原始资料与来源快照';
  const parts = [
    change.added.length ? `新增${change.added.length}条来源` : '',
    change.changed.length ? `更新${change.changed.length}条来源` : '',
    change.removed.length ? `${change.removed.length}条不再纳入` : '',
  ].filter(Boolean);
  return parts.join(' · ') || '输入或核对记录发生更新';
}
function professionalReportPreview(context) {
  const report = context.report;
  return `<section class="card professional-report"><div class="professional-report-toolbar"><div><span class="eyebrow">总智能体 · 初步信息综合报告</span><h2>${report ? `第${report.version}版报告` : '先用已有资料形成初稿'}</h2><p>${report ? `${context.matching ? '当前资料已有对应结果' : '资料有变化，可更新'} · ${professionalChangeLabel(report)}` : '临床、检查、量表与随访逐步汇总。'}</p></div><div class="filter-group">${report ? `<button class="button compact" data-report-action="export" data-id="${report.id}">导出</button>` : ''}<button class="button primary compact" data-professional-action="generate">${context.matching ? '读取已有报告' : report ? '更新报告' : '生成初步报告'}</button></div></div>${report ? `<div class="professional-report-scroll">${reportDocumentHtml(report)}</div>` : '<div class="professional-report-empty"><span>✧</span><h3>知道多少，先填多少</h3><p>在左侧补充一段临床信息，或从数据库导入已有资料，即可形成第一版报告。之后每次有新资料，保留旧版并更新。</p></div>'}${
    context.reports.length > 1
      ? `<details class="professional-versions"><summary>历史版本与更新记录（${context.reports.length}版）</summary>${context.reports
          .slice()
          .reverse()
          .map(
            (item) =>
              `<div><span>第${item.version}版 · ${escapeHtml(item.generatedAt || item.generatedDate)}<small>${escapeHtml(item.update?.reason || '已有报告')} · ${professionalChangeLabel(item)}</small></span><button class="text-button" data-report-action="view" data-id="${item.id}">查看</button></div>`,
          )
          .join('')}</details>`
      : ''
  }</section>`;
}
function professionalReportLibrary() {
  const latest = new Map();
  for (const report of state.informationReports)
    latest.set(`${report.patientId}|${report.visitId}`, report);
  return `<details class="card professional-library"><summary>全部患者报告（${latest.size}个患者时间点）</summary><div class="table-wrap"><table class="data-table"><thead><tr><th>患者</th><th>资料时间点</th><th>最新版本</th><th>操作</th></tr></thead><tbody>${[
    ...latest.values(),
  ]
    .reverse()
    .map(
      (report) =>
        `<tr><td>${report.patientId}</td><td>${report.referenceDate} · ${escapeHtml(report.visitLabel)}</td><td>第${report.version}版</td><td><button class="text-button" data-professional-action="open" data-patient="${report.patientId}" data-visit="${report.visitId}">进入报告工作台</button></td></tr>`,
    )
    .join('')}</tbody></table></div></details>`;
}
legacyHooks.professionalReportWorkspace = function () {
  const context = staffContext();
  return `${heading('报告与总智能体', '填写临床信息，加入各模态资料，持续更新同一患者的初步综合报告。', '<button class="button" data-route="work-database">从数据库添加资料</button>')}${professionalContextSelector(context)}<div class="professional-workflow"><span>填写已有信息</span><i>·</i><span>总智能体综合</span><i>·</i><span>查看初步报告</span><i>·</i><span>新增资料后更新版本</span></div>${professionalModalityStrip(context)}<div class="professional-report-layout"><div>${professionalInputPanel(context)}${professionalSourceList(context)}</div>${professionalReportPreview(context)}</div>${professionalReportLibrary()}<p class="subtle-note">当前为合成资料与模板报告演示。实际专科计算、正式模型与数据库服务端连接待接入。</p>`;
};

function saveProfessionalInformation(values) {
  const context = staffContext();
  if (
    !imagingKinds[values.kind] ||
    !values.summary?.trim() ||
    !values.source?.trim() ||
    !values.confirmed ||
    !/^\d{4}-\d{2}-\d{2}$/.test(values.date)
  )
    return null;
  const comparable = {
    patientId: context.patient.id,
    visitId: context.visit.id,
    kind: values.kind,
    date: values.date,
    summary: values.summary.trim(),
    source: values.source.trim(),
  };
  const existing = context.assets.find(
    (asset) =>
      asset.entryChannel === 'professional' &&
      Object.entries(comparable).every(([key, value]) => asset[key] === value),
  );
  if (!existing)
    state.imaging.assets.push({
      id: newCareId('ASSET', state.imaging.assets),
      ...comparable,
      level: '已有专业报告',
      reference: `DEMO-ENTRY-${state.imaging.assets.length + 1}`,
      format: '文字摘要',
      permission: 'approved',
      identityChecked: true,
      metadata: {},
      notes: '工作人员录入的已有信息，保留原来源。',
      processingVersion: '',
      revision: 1,
      previousRevisions: [],
      entryChannel: 'professional',
    });
  const result = updatePatientInformationReport(
    context.patient.id,
    context.visit.id,
    existing ? '读取已有资料对应报告' : `工作人员补充${imagingKinds[values.kind].title}`,
  );
  state.professionalDrafts = state.professionalDrafts.filter(
    (item) => item.patientId !== context.patient.id || item.visitId !== context.visit.id,
  );
  legacyHooks.save();
  return result;
}

function databaseExamplePayload() {
  return {
    schema_version: '1',
    source: '演示临床数据库',
    external_patient_id: 'DEMO-DB-PATIENT-01',
    external_visit_id: 'DEMO-SESSION-01',
    records: [
      {
        record_id: 'DEMO-PET-01',
        version: '1',
        updated_at: '2026-12-09T08:00:00Z',
        kind: 'pet',
        date: BASE_DATE,
        level: '已有专业报告',
        reference: 'DEMO-PET-REPORT',
        summary: '虚构PET专业结果摘要，用于演示数据库结果进入综合报告。',
        permission: 'approved',
        metadata: {},
      },
      {
        record_id: 'DEMO-EEG-01',
        version: '1',
        updated_at: '2026-12-09T08:00:00Z',
        kind: 'eeg',
        date: BASE_DATE,
        level: '已有专业报告',
        reference: 'DEMO-EEG-REPORT',
        summary: '虚构EEG结果摘要，用于演示补充模态后的报告更新。',
        permission: 'approved',
        metadata: {},
      },
      {
        record_id: 'DEMO-FMRI-01',
        version: '1',
        updated_at: '2026-12-09T08:00:00Z',
        kind: 'rest',
        date: BASE_DATE,
        level: '原始采集',
        reference: 'DEMO-FMRI-MANIFEST',
        summary: '',
        permission: 'approved',
        format: 'NIfTI+JSON（演示引用）',
        metadata: { tr: '2', volumes: '240', condition: '采集状态待核对', phase: '' },
      },
    ],
  };
}
function prepareDatabaseBatch(payload, patientId, visitId) {
  if (
    !payload ||
    payload.schema_version !== '1' ||
    typeof payload.source !== 'string' ||
    !payload.source.trim() ||
    typeof payload.external_patient_id !== 'string' ||
    !payload.external_patient_id.trim() ||
    typeof payload.external_visit_id !== 'string' ||
    !payload.external_visit_id.trim() ||
    !Array.isArray(payload.records) ||
    !payload.records.length ||
    payload.records.length > 100
  )
    throw new Error('需要来源库、外部患者与时间点标识，以及1—100条标准化资料记录。');
  if (!state.imaging.visits.some((visit) => visit.patientId === patientId && visit.id === visitId))
    throw new Error('本地患者与时间点关联无效。');
  const seen = new Set();
  const records = payload.records.map((record) => {
    if (
      !record ||
      typeof record.record_id !== 'string' ||
      !record.record_id ||
      seen.has(record.record_id) ||
      typeof record.version !== 'string' ||
      !record.version ||
      !Number.isFinite(Date.parse(record.updated_at)) ||
      !imagingKinds[record.kind] ||
      !/^\d{4}-\d{2}-\d{2}$/.test(record.date || '') ||
      !['原始采集', '已有专业报告', '派生结果'].includes(record.level) ||
      !['pending', 'approved'].includes(record.permission) ||
      typeof record.reference !== 'string' ||
      !record.reference.trim()
    )
      throw new Error(
        '每条资料需要唯一编号、版本、更新时间、有效模态与日期、资料层级、授权状态和引用标识。',
      );
    seen.add(record.record_id);
    const importKey = JSON.stringify([
      payload.source.trim(),
      payload.external_patient_id,
      payload.external_visit_id,
      record.record_id,
    ]);
    const content = {
      kind: record.kind,
      date: record.date,
      level: record.level,
      reference: record.reference.trim(),
      summary: String(record.summary || '').slice(0, 5000),
      permission: record.permission,
      format: String(record.format || '').slice(0, 100),
      metadata: Object.fromEntries(
        imagingKinds[record.kind].fields.map(([key]) => [
          key,
          String(record.metadata?.[key] || '').slice(0, 500),
        ]),
      ),
      processingVersion: String(record.processing_version || '').slice(0, 150),
      notes: String(record.notes || '').slice(0, 1200),
    };
    const contentSignature = JSON.stringify(canonicalReportInput(content));
    const existing = state.imaging.assets.find((asset) => asset.provenance?.importKey === importKey);
    let status = !existing ? 'new' : 'update';
    if (existing && (existing.patientId !== patientId || existing.visitId !== visitId))
      status = 'mapping-conflict';
    else if (existing && Date.parse(record.updated_at) < Date.parse(existing.provenance.updatedAt))
      status = 'stale';
    else if (existing && existing.provenance.version === record.version)
      status =
        existing.provenance.contentSignature === contentSignature ? 'duplicate' : 'version-conflict';
    else if (existing && Date.parse(record.updated_at) <= Date.parse(existing.provenance.updatedAt))
      status = 'version-conflict';
    return {
      content,
      sourceRecordId: record.record_id,
      version: record.version,
      updatedAt: record.updated_at,
      importKey,
      contentSignature,
      existingId: existing?.id || '',
      status,
    };
  });
  return {
    patientId,
    visitId,
    source: payload.source.trim(),
    externalPatientId: payload.external_patient_id,
    externalVisitId: payload.external_visit_id,
    records,
  };
}
function applyDatabaseBatch(batch, confirmed) {
  if (!confirmed || state.portal.mode !== 'staff') return null;
  // Re-evaluate against live browser records; a stale preview cannot bypass deduplication.
  const payload = {
    schema_version: '1',
    source: batch.source,
    external_patient_id: batch.externalPatientId,
    external_visit_id: batch.externalVisitId,
    records: batch.records.map((row) => ({
      ...row.content,
      record_id: row.sourceRecordId,
      version: row.version,
      updated_at: row.updatedAt,
      processing_version: row.content.processingVersion,
    })),
  };
  const current = prepareDatabaseBatch(payload, batch.patientId, batch.visitId);
  if (
    current.records.some((row) => ['mapping-conflict', 'stale', 'version-conflict'].includes(row.status))
  )
    throw new Error('存在患者映射、旧版本或来源版本冲突，请先核对，整批尚未写入。');
  let added = 0,
    updated = 0;
  for (const row of current.records) {
    if (row.status === 'duplicate') continue;
    const existing = state.imaging.assets.find((asset) => asset.id === row.existingId);
    const provenance = {
      source: current.source,
      externalPatientId: current.externalPatientId,
      externalVisitId: current.externalVisitId,
      sourceRecordId: row.sourceRecordId,
      version: row.version,
      updatedAt: row.updatedAt,
      importKey: row.importKey,
      contentSignature: row.contentSignature,
      importedAt: companionNow(),
    };
    const asset = {
      id: existing?.id || newCareId('ASSET', state.imaging.assets),
      patientId: current.patientId,
      visitId: current.visitId,
      ...row.content,
      source: `${current.source} · ${row.sourceRecordId} · 来源版本${row.version}`,
      identityChecked: true,
      provenance,
      entryChannel: 'database',
      revision: (existing?.revision || 0) + 1,
    };
    if (existing) {
      asset.previousRevisions = [
        ...(existing.previousRevisions || []),
        { ...existing, previousRevisions: undefined },
      ];
      Object.assign(existing, asset);
      updated++;
    } else {
      asset.previousRevisions = [];
      state.imaging.assets.push(asset);
      added++;
    }
  }
  const result = updatePatientInformationReport(
    current.patientId,
    current.visitId,
    `${current.source}新增${added}份、更新${updated}份资料`,
  );
  state.databaseImports.push({
    id: newCareId('IMPORT', state.databaseImports),
    patientId: current.patientId,
    visitId: current.visitId,
    source: current.source,
    date: companionNow(),
    added,
    updated,
    skipped: current.records.length - added - updated,
    reportId: result?.report.id || '',
  });
  legacyHooks.save();
  return { result, added, updated, skipped: current.records.length - added - updated };
}
const databaseStatusLabels = {
  new: '新增登记',
  update: '来源版本更新',
  duplicate: '已存在，将跳过',
  'mapping-conflict': '患者 / 时间点映射冲突',
  stale: '来源旧版本，需核对',
  'version-conflict': '版本内容冲突，需核对',
};
function databaseIntakePage() {
  const context = staffContext();
  const preview =
    selection.databasePreview?.patientId === context.patient.id &&
    selection.databasePreview.visitId === context.visit.id
      ? selection.databasePreview
      : null;
  return `${heading('数据库资料接入', '将已有临床、影像和分析结果关联到患者，再进入同一份综合报告。', '<button class="button" data-route="work-reports">返回报告工作台</button>')}${professionalContextSelector(context)}<section class="card database-connection"><div><span class="status amber">真实数据库待连接</span><h2>现有数据库通过受控接口提供资料</h2><p>选择资料、确认患者与时间点后导入；原始文件保留受控引用，已有专业结果可先参与综合。</p></div><button class="button primary" data-professional-action="database-demo">预览数据库演示资料</button></section><details class="card database-json"><summary>预览标准化数据接口（仅使用合成资料）</summary><form id="database-preview-form"><label class="form-field">数据库适配器返回的 JSON<textarea name="payload" maxlength="100000" required placeholder="schema_version、source、external_patient_id、external_visit_id、records"></textarea></label><button class="button" type="submit">核对并预览</button></form><p class="subtle-note">浏览器不保存数据库账号或连接密码。正式连接由服务端适配器处理。</p></details>${preview ? `<section class="card database-preview"><div class="card-table-header"><div><h2>确认本次资料映射</h2><p>${escapeHtml(preview.source)} · ${escapeHtml(preview.externalPatientId)} / ${escapeHtml(preview.externalVisitId)}</p></div><span class="status">本地 ${context.patient.id} · ${context.visit.date}</span></div><div class="table-wrap"><table class="data-table"><thead><tr><th>来源记录</th><th>模态与日期</th><th>已有内容</th><th>导入状态</th></tr></thead><tbody>${preview.records.map((row) => `<tr><td>${escapeHtml(row.sourceRecordId)}<small class="block-meta">版本 ${escapeHtml(row.version)}</small></td><td>${imagingKinds[row.content.kind].title}<small class="block-meta">${row.content.date}</small></td><td>${row.content.level}<small class="block-meta">${row.content.summary ? '已有摘要，可参与综合' : '无分析摘要，登记后待处理'}${row.content.permission === 'pending' ? ' · 授权待核对' : ''}</small></td><td>${databaseStatusLabels[row.status]}</td></tr>`).join('')}</tbody></table></div><form id="database-import-form"><label class="check-line"><input name="confirmed" type="checkbox" required>已人工核对来源患者、时间点与本地档案的映射，保留各条资料的授权状态（演示）</label><button class="button primary" type="submit" ${preview.records.some((row) => ['mapping-conflict', 'stale', 'version-conflict'].includes(row.status)) ? 'disabled' : ''}>导入资料并更新报告</button></form></section>` : '<section class="card work-inline-empty section-space">先预览来源资料。已导入的相同记录会跳过，来源版本更新会保留历史。不会根据文件名自动确认患者身份。</section>'}<section class="card database-flow"><h2>资料进入报告的路径</h2><div><span>现有临床数据库</span><span>患者与时间点核对</span><span>原始资料 / 已有结果</span><span>总智能体综合</span><span>报告版本与来源回写</span></div><p>当前可演示预览、关联、去重和报告更新。真实读取、专科计算与数据库回写接口待接入。</p></section>`;
}

const staffReportBeforeProfessional = legacyHooks.staffCaseReport;
legacyHooks.staffCaseReport = function (context) {
  return `<div class="professional-case-entry"><div><strong>工作人员总智能体与报告工作台</strong><p>补充临床、PET、EEG、MRI等资料，持续形成初步报告。</p></div><button class="button primary" data-professional-action="open" data-patient="${context.patient.id}" data-visit="${context.visit.id}">进入报告工作台</button></div>${staffReportBeforeProfessional(context)}`;
};
Object.assign(pages, {
  'work-reports': legacyHooks.professionalReportWorkspace,
  'work-database': databaseIntakePage,
});

document.addEventListener('click', (event) => {
  const target = event.target.closest('[data-professional-action]');
  if (!target || state.portal.mode !== 'staff') return;
  switch (target.dataset.professionalAction) {
    case 'open':
      openProfessionalWorkspace(target.dataset.patient, target.dataset.visit);
      break;
    case 'input-kind': {
      professionalInputKind = target.dataset.kind;
      const select = document.getElementById('professional-input-kind');
      if (select) {
        select.value = professionalInputKind;
        select.focus();
        const form = document.getElementById('professional-input-form');
        if (form) saveProfessionalDraft(form);
      }
      break;
    }
    case 'generate': {
      const context = staffContext();
      const draft = state.professionalDrafts.find(
        (item) => item.patientId === context.patient.id && item.visitId === context.visit.id,
      );
      const form = document.getElementById('professional-input-form');
      if (draft?.summary.trim() && form?.requestSubmit) {
        form.requestSubmit();
        break;
      }
      const result = updatePatientInformationReport(
        context.patient.id,
        context.visit.id,
        '工作人员请求综合现有资料',
      );
      legacyHooks.save();
      legacyHooks.render();
      legacyHooks.toast(
        !result
          ? '先补充一项已有信息即可成稿'
          : result.reused
            ? '资料未变化，已读取已有报告'
            : '初步综合报告已更新',
      );
      break;
    }
    case 'database-demo': {
      const context = staffContext();
      selection.databasePreview = prepareDatabaseBatch(
        databaseExamplePayload(),
        context.patient.id,
        context.visit.id,
      );
      legacyHooks.render();
      break;
    }
  }
});
function saveProfessionalDraft(form) {
  const context = staffContext(),
    data = new FormData(form);
  const draft = {
    patientId: context.patient.id,
    visitId: context.visit.id,
    kind: String(data.get('kind')),
    date: String(data.get('date')),
    summary: String(data.get('summary') || ''),
    source: String(data.get('source') || ''),
    confirmed: !!data.get('confirmed'),
  };
  const existing = state.professionalDrafts.find(
    (item) => item.patientId === draft.patientId && item.visitId === draft.visitId,
  );
  if (existing) Object.assign(existing, draft);
  else state.professionalDrafts.push(draft);
  legacyHooks.save();
}
document.addEventListener('input', (event) => {
  const form = event.target.closest('#professional-input-form');
  if (form && state.portal.mode === 'staff') saveProfessionalDraft(form);
});
document.addEventListener('change', (event) => {
  if (state.portal.mode !== 'staff') return;
  if (event.target.id === 'professional-patient') {
    state.staffWorkspace.patientId = event.target.value;
    state.staffWorkspace.visitId = '';
    selection.databasePreview = null;
    staffContext();
    legacyHooks.save();
    legacyHooks.render();
  }
  if (event.target.id === 'professional-visit') {
    state.staffWorkspace.visitId = event.target.value;
    selection.imagingVisitId = event.target.value;
    selection.databasePreview = null;
    legacyHooks.save();
    legacyHooks.render();
  }
  if (event.target.id === 'professional-input-kind') professionalInputKind = event.target.value;
  const form = event.target.closest('#professional-input-form');
  if (form) saveProfessionalDraft(form);
});
document.addEventListener('submit', (event) => {
  const form = event.target;
  if (!(form instanceof HTMLFormElement)) return;
  if (form.id === 'professional-input-form' && state.portal.mode === 'staff') {
    event.preventDefault();
    const data = new FormData(form);
    const result = saveProfessionalInformation({
      kind: String(data.get('kind')),
      date: String(data.get('date')),
      summary: String(data.get('summary') || ''),
      source: String(data.get('source') || ''),
      confirmed: !!data.get('confirmed'),
    });
    if (!result) {
      legacyHooks.toast('请补充内容、来源与关联核对');
      return;
    }
    legacyHooks.render();
    legacyHooks.toast(result.reused ? '已有相同资料，读取原报告' : '新资料已加入，初步报告已更新');
    return;
  }
  if (form.id === 'database-preview-form' && state.portal.mode === 'staff') {
    event.preventDefault();
    const data = new FormData(form);
    const context = staffContext();
    try {
      selection.databasePreview = prepareDatabaseBatch(
        JSON.parse(String(data.get('payload'))),
        context.patient.id,
        context.visit.id,
      );
      legacyHooks.render();
    } catch (error) {
      legacyHooks.toast(error.message || '数据格式无法读取');
    }
    return;
  }
  if (form.id === 'database-import-form' && state.portal.mode === 'staff') {
    event.preventDefault();
    if (!selection.databasePreview) return;
    const data = new FormData(form);
    try {
      const batch = selection.databasePreview;
      const result = applyDatabaseBatch(batch, !!data.get('confirmed'));
      if (!result) return;
      selection.databasePreview = null;
      openProfessionalWorkspace(batch.patientId, batch.visitId);
      legacyHooks.toast(
        `新增${result.added}份、更新${result.updated}份、跳过${result.skipped}份；${!result.result ? '已登记，待授权或资料核对后形成报告' : result.result.reused ? '报告未重复生成' : '报告已更新'}`,
      );
    } catch (error) {
      legacyHooks.toast(error.message);
    }
    return;
  }
  // Save events, not keystrokes, update the shared report for either role.
  if (['staff-clinical-form', 'imaging-asset-form', 'family-exam-form'].includes(form.id)) {
    const context = state.portal.mode === 'staff' ? staffContext() : familyContext();
    const result = updatePatientInformationReport(
      context.patient.id,
      context.visit.id,
      state.portal.mode === 'staff' ? '工作人员保存新增或更新资料' : '家属补充检查描述',
    );
    legacyHooks.save();
    legacyHooks.render();
    if (result && !result.reused)
      legacyHooks.toast(`资料已保存，已更新第${result.report.version}版综合报告`);
  }
});

// Existing add-visit flow can be used from the report and database pages too.

scopeRequirements.push([
  '本次用户明确工作人员主任务',
  '家属与工作人员均可录入，各模态新增后更新初步综合报告，并预留数据库接入',
  '工作人员报告与总智能体工作台；多源资料、版本历史、数据库预览映射与去重导入',
  '本地模板与标准化资料演示；真实数据库适配器、分析服务和回写待实施',
]);

export {
  updatePatientInformationReport,
  saveProfessionalInformation,
  sourceDifference,
  openProfessionalWorkspace,
  databaseStatusLabels,
  prepareDatabaseBatch,
  databaseExamplePayload,
  applyDatabaseBatch,
};
