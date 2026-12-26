import { imagingKinds, imagingAgents } from '../config/imaging.js';
import { BASE_DATE } from '../core/constants.js';
import { escapeHtml, dialog } from '../core/dom.js';
import { legacyHooks } from '../core/hooks.js';
import { routeNames, navigate } from '../core/navigation.js';
import { newCareId } from '../core/records.js';
import { selection, state } from '../data/store.js';
import { scopeRequirements } from './care.js';
import { patientOptions, heading, pages, exportData } from './dashboard.js';

Object.assign(routeNames, { imaging: '多模态资料', agents: 'Agent工作台' });
document
  .querySelector('nav [data-route="assistant"]')
  .insertAdjacentHTML(
    'beforebegin',
    '<a href="#imaging" data-route="imaging"><span class="nav-icon">▩</span>多模态资料</a><a href="#agents" data-route="agents"><span class="nav-icon">⌘</span>Agent工作台</a>',
  );
selection.imagingPatientId =
  state.patients.find((patient) => patient.id === 'DOC-0001')?.id || state.patients[0].id;
selection.imagingVisitId = state.imaging.visits.find(
  (visit) => visit.patientId === selection.imagingPatientId,
).id;

function activeImagingPatient() {
  const patient =
    state.patients.find((item) => item.id === selection.imagingPatientId) || state.patients[0];
  selection.imagingPatientId = patient.id;
  const visits = state.imaging.visits.filter((visit) => visit.patientId === patient.id);
  if (!visits.some((visit) => visit.id === selection.imagingVisitId))
    selection.imagingVisitId = visits[0].id;
  return patient;
}
function patientVisits() {
  return state.imaging.visits.filter((visit) => visit.patientId === activeImagingPatient().id);
}
function selectedImagingAssets() {
  return state.imaging.assets.filter(
    (asset) =>
      asset.patientId === activeImagingPatient().id && asset.visitId === selection.imagingVisitId,
  );
}
function visitOptions() {
  return patientVisits()
    .map(
      (visit) =>
        `<option value="${escapeHtml(visit.id)}" ${visit.id === selection.imagingVisitId ? 'selected' : ''}>${escapeHtml(visit.date)} · ${escapeHtml(visit.label)}</option>`,
    )
    .join('');
}
function imagingSelector() {
  return `<div class="imaging-selector"><label>患者<select id="imaging-patient">${patientOptions(activeImagingPatient().id)}</select></label><label>就诊 / 采集时间点<select id="imaging-visit">${visitOptions()}</select></label><button class="button" data-imaging-action="visit">＋ 新建时间点</button></div>`;
}
function assetMetadataGaps(asset) {
  const type = imagingKinds[asset.kind];
  const gaps = type.fields
    .filter(([key]) => {
      const value = String(asset.metadata[key] ?? '').trim();
      return !value || /待补|待核|待确认|未知|未提供|未记录|unknown/i.test(value);
    })
    .map(([, label]) => label);
  if (!asset.date) gaps.push('采集日期');
  if (!asset.reference) gaps.push('原始资料引用');
  return gaps;
}
function assetReadiness(asset) {
  if (asset.permission !== 'approved')
    return { ready: false, label: '待授权核对', reason: '资料用途授权尚待核对' };
  if (!asset.identityChecked)
    return { ready: false, label: '待身份与时间点核对', reason: '患者关联及采集时间点尚待核对' };
  const gaps = assetMetadataGaps(asset);
  if (gaps.length) return { ready: false, label: '元数据待补充', reason: gaps.join('、') };
  return { ready: true, label: '登记字段完整', reason: '原始图像 / 信号质控与分析服务待接入' };
}

function imagingPage() {
  const assets = selectedImagingAssets();
  const visit = state.imaging.visits.find((item) => item.id === selection.imagingVisitId);
  return `${heading('多模态资料', '临床信息、PET、EEG与MRI序列按患者和采集时间点关联。', '<button class="button" data-imaging-action="seed">载入演示病例</button><button class="button primary" data-imaging-action="asset">＋ 登记资料</button>')}${imagingSelector()}<div class="info-banner">本原型登记虚构资料引用与参数，原始文件传输、受控存储和图像 / 信号质控待接入。已有检查报告、原始采集和派生结果分别标注。</div><section class="imaging-modality-grid">${[
    ['clinical', '临床信息', '病程、用药、临床检查与量表'],
    ['pet', 'PET', '示踪剂、采集协议与定量单位'],
    ['eeg', 'EEG', '原始记录、导联与事件信息'],
    ['mri', 'MRI各序列', '结构、功能、弥散、灌注及其他'],
  ]
    .map(([group, title, subtitle]) => {
      const count = assets.filter((asset) =>
        group === 'mri'
          ? !['clinical', 'pet', 'eeg'].includes(imagingKinds[asset.kind].group)
          : imagingKinds[asset.kind].group === group,
      ).length;
      return `<article class="card pad"><span class="eyebrow">${count} 份登记</span><h2>${title}</h2><p class="subtitle">${subtitle}</p><button class="text-button" data-imaging-action="asset" data-kind="${group === 'mri' ? 't1' : group}">登记此类资料</button></article>`;
    })
    .join(
      '',
    )}</section><section class="card section-space"><div class="card-table-header"><div><h2>本时间点的资料与缺项</h2><p>${escapeHtml(visit?.date || '')} · ${escapeHtml(visit?.label || '')}</p></div><button class="text-button" data-route="agents">查看Agent编排</button></div>${
    assets.length
      ? `<div class="table-wrap"><table class="data-table"><thead><tr><th>模态 / 序列</th><th>采集日期</th><th>原始 / 派生</th><th>登记与授权</th><th>图像 / 信号质控</th><th>操作</th></tr></thead><tbody>${assets
          .map((asset) => {
            const ready = assetReadiness(asset);
            return `<tr><td>${imagingKinds[asset.kind].title}<small class="block-meta">${escapeHtml(asset.reference)}</small></td><td>${escapeHtml(asset.date)}</td><td>${escapeHtml(asset.level)}</td><td><span class="status ${ready.ready ? '' : 'amber'}">${ready.label}</span></td><td>待接入质控流程</td><td><button class="text-button" data-imaging-action="asset-detail" data-id="${asset.id}">查看 / 补充</button></td></tr>`;
          })
          .join('')}</tbody></table></div>`
      : '<div class="empty"><strong>此时间点尚无资料登记</strong>可以载入虚构示例，体验多模态接入和Agent任务编排。</div>'
  }</section><section class="card pad section-space"><h2>MRI序列按采集类型组织</h2><div class="imaging-sequence-list">${Object.entries(
    imagingKinds,
  )
    .filter(([, kind]) => !['clinical', 'pet', 'eeg'].includes(kind.group))
    .map(
      ([id, kind]) =>
        `<button class="sequence-choice" data-imaging-action="asset" data-kind="${id}"><strong>${kind.title.replace('MRI · ', '')}</strong><span>${kind.group === 'anat' ? '结构像' : kind.group === 'func' ? 'BOLD功能像' : kind.group === 'dwi' ? '弥散像' : kind.group === 'perf' ? '灌注像' : '专用序列'} · ${kind.group}</span></button>`,
    )
    .join(
      '',
    )}</div><p class="subtle-note">各序列分别记录协议、运行与派生。任务态fMRI额外关联任务、事件及扫描同步信息。</p><a class="text-button" target="_blank" rel="noopener" href="https://bids-specification.readthedocs.io/en/stable/common-principles.html">参考 BIDS 患者、session与采集类型组织方式</a></section>`;
}

function metadataFields(kind, metadata = {}) {
  return imagingKinds[kind].fields
    .map(
      ([key, label]) =>
        `<label class="form-field">${label}<input class="field" name="meta_${key}" value="${escapeHtml(metadata[key] || '')}" maxlength="500" placeholder="缺失时留空，保留待补状态"></label>`,
    )
    .join('');
}
function imagingAssetDialog(kind = 'clinical', assetId = '') {
  const asset = state.imaging.assets.find((item) => item.id === assetId);
  if (asset) kind = asset.kind;
  legacyHooks.openDialog(
    asset ? '查看与补充资料登记' : '登记演示多模态资料',
    `<form id="imaging-asset-form" data-id="${escapeHtml(assetId)}"><div class="form-grid"><label class="form-field">患者<input class="field" value="${escapeHtml(activeImagingPatient().id)}" disabled></label><label class="form-field">时间点<input class="field" value="${escapeHtml(state.imaging.visits.find((visit) => visit.id === selection.imagingVisitId)?.label)}" disabled></label><label class="form-field">模态 / 具体序列<select name="kind" id="imaging-kind">${Object.entries(
      imagingKinds,
    )
      .map(
        ([id, type]) => `<option value="${id}" ${id === kind ? 'selected' : ''}>${type.title}</option>`,
      )
      .join(
        '',
      )}</select></label><label class="form-field">采集日期<input type="date" name="date" class="field" value="${escapeHtml(asset?.date || BASE_DATE)}" required></label><label class="form-field">资料层级<select name="level">${['原始采集', '已有专业报告', '派生结果'].map((level) => `<option ${asset?.level === level ? 'selected' : ''}>${level}</option>`).join('')}</select></label><label class="form-field">来源渠道<select name="source">${['医院受控接入', '专业人员登记', '家属提交已有报告', '合成演示资料'].map((source) => `<option ${asset?.source === source ? 'selected' : ''}>${source}</option>`).join('')}</select></label><label class="form-field full">资料引用 / Series或文件清单标识<input class="field" name="reference" required maxlength="180" placeholder="如 DEMO-SERIES-01，不填写真实患者或内部地址" value="${escapeHtml(asset?.reference || '')}"></label><label class="form-field">格式<input class="field" name="format" maxlength="100" placeholder="如 DICOM、NIfTI+JSON、EDF、结构化记录" value="${escapeHtml(asset?.format || '')}"></label><label class="form-field">授权情况<select name="permission"><option value="pending" ${asset?.permission === 'pending' ? 'selected' : ''}>待确认授权用途</option><option value="approved" ${asset?.permission === 'approved' ? 'selected' : ''}>已记录授权（演示）</option></select></label></div><h3 class="detail-heading">序列与采集参数</h3><div class="form-grid" id="imaging-metadata-fields">${metadataFields(kind, asset?.metadata)}</div><label class="check-line"><input type="checkbox" name="identity" ${asset?.identityChecked ? 'checked' : ''}>已核对演示资料属于本患者及本时间点</label><label class="form-field">已有报告 / Agent结果描述（可选）<textarea name="summary" maxlength="5000" placeholder="引用已有专业报告或分析结果的文字摘要">${escapeHtml(asset?.summary || '')}</textarea></label><label class="form-field section-space">处理流程 / 模型版本（可选）<input name="processingVersion" class="field" maxlength="150" value="${escapeHtml(asset?.processingVersion || '')}" placeholder="已有分析结果的生成流程和版本"></label><label class="form-field section-space">说明 / 原始与派生关系<textarea name="notes" maxlength="1200" placeholder="记录原始资产、处理版本、空间及缺项">${escapeHtml(asset?.notes || '')}</textarea></label></form>`,
    '<button class="button" data-action="close-dialog">取消</button><button class="button primary" type="submit" form="imaging-asset-form">保存资料登记</button>',
  );
}

function seedImagingCase() {
  const patientId = activeImagingPatient().id;
  if (
    state.imaging.assets.some(
      (asset) => asset.patientId === patientId && asset.visitId === selection.imagingVisitId,
    )
  ) {
    legacyHooks.toast('此时间点已有资料，请新增时间点体验示例');
    return;
  }
  const samples = {
    clinical: {
      etiology: '演示病因记录',
      onsetDate: '2026-10-01',
      medication: '采集期镇静信息待补',
      report: '虚构病程摘要，关联已有量表与随访。',
    },
    pet: {
      tracer: '18F-FDG（演示）',
      uptake: '45',
      units: '原始记录待核对',
      reconstruction: '演示重建协议',
    },
    eeg: {
      sampling: '500',
      channels: '64',
      reference: '采集参考待核对',
      duration: '600',
      state: '静息，镇静情况待补',
      events: '静息记录，事件文件待核对',
    },
    t1: { sequence: '3D T1w', resolution: '1 × 1 × 1', orientation: '全脑覆盖（演示）' },
    rest: { tr: '2', volumes: '240', condition: '采集状态待核对', phase: '' },
    diffusion: { bval: 'bval演示引用', bvec: '', resolution: '2 × 2 × 2', phase: '待核对' },
  };
  const visitDate = state.imaging.visits.find((visit) => visit.id === selection.imagingVisitId).date;
  for (const [kind, metadata] of Object.entries(samples))
    state.imaging.assets.push({
      id: newCareId('ASSET', state.imaging.assets),
      patientId,
      visitId: selection.imagingVisitId,
      kind,
      date: visitDate,
      level: kind === 'clinical' ? '已有专业报告' : '原始采集',
      source: '合成演示资料',
      reference: `DEMO-${kind.toUpperCase()}-${patientId}`,
      format:
        kind === 'eeg'
          ? 'EDF（演示引用）'
          : kind === 'clinical'
            ? '结构化演示记录'
            : 'NIfTI+JSON（演示引用）',
      permission: kind === 'pet' ? 'pending' : 'approved',
      identityChecked: true,
      metadata,
      notes: '用于设计演示。未接入真实图像、信号或临床资料。',
    });
  legacyHooks.save();
  legacyHooks.render();
  legacyHooks.toast('已载入虚构的多模态资料与待补字段');
}

legacyHooks.planImagingJob = function (patientId, visitId) {
  const assets = state.imaging.assets.filter(
    (asset) => asset.patientId === patientId && asset.visitId === visitId,
  );
  const visit = state.imaging.visits.find((item) => item.id === visitId && item.patientId === patientId);
  if (!visit) return null;
  const tasks = imagingAgents
    .filter((agent) => agent.id !== 'fusion')
    .map((agent) => {
      const candidates = assets.filter(
        (asset) =>
          imagingKinds[asset.kind].agent === agent.id &&
          (agent.id === 'clinical' || asset.level === '原始采集'),
      );
      const usable = candidates.filter((asset) => assetReadiness(asset).ready);
      const connector = state.imaging.connectors.find((item) => item.agentId === agent.id);
      return {
        agentId: agent.id,
        name: agent.name,
        assetIds: candidates.map((asset) => asset.id),
        readyAssetIds: usable.map((asset) => asset.id),
        status: !candidates.length ? 'missing' : !usable.length ? 'metadata-blocked' : 'runtime-pending',
        gaps: candidates.flatMap((asset) =>
          assetReadiness(asset).ready ? [] : [`${asset.reference}：${assetReadiness(asset).reason}`],
        ),
        connector: {
          model: connector.model,
          version: connector.version,
          endpointRegistered: !!connector.endpoint,
        },
      };
    });
  return {
    id: newCareId('JOB', state.imaging.jobs),
    patientId,
    visitId,
    date: BASE_DATE,
    type: '编排演示',
    tasks,
    assetSnapshot: assets.map((asset) => ({
      id: asset.id,
      revision: asset.revision || 1,
      kind: asset.kind,
      date: asset.date,
      reference: asset.reference,
      source: asset.source,
      format: asset.format,
      level: asset.level,
      permission: asset.permission,
      identityChecked: asset.identityChecked,
      metadata: { ...asset.metadata },
      notes: asset.notes,
    })),
    assessmentIds: state.assessments
      .filter((record) => record.patientId === patientId && record.date === visit.date)
      .map((record) => record.id),
    otherDateAssessmentIds: state.assessments
      .filter((record) => record.patientId === patientId && record.date !== visit.date)
      .map((record) => record.id),
    temporalNotes: assets
      .filter((asset) => asset.date !== visit.date)
      .map(
        (asset) =>
          `${asset.reference}采集于${asset.date}，参考时间点为${visit.date}，需核对关联与采集期临床状态。`,
      ),
    result: '数据可用性与任务清单',
    clinicalInference: false,
  };
};
function taskLabel(status) {
  return {
    missing: '尚无本模态资料',
    'metadata-blocked': '先补齐输入与授权',
    'runtime-pending': '登记可推进 · 待分析接口',
  }[status];
}
function agentCards() {
  const assets = selectedImagingAssets();
  return imagingAgents
    .map((agent) => {
      const connector = state.imaging.connectors.find((item) => item.agentId === agent.id);
      const related = assets.filter((asset) => imagingKinds[asset.kind].agent === agent.id);
      const ready = related.filter((asset) => assetReadiness(asset).ready);
      return `<article class="card agent-card"><div class="follow-card-top"><span class="status ${connector.endpoint ? 'blue' : 'gray'}">${connector.endpoint ? '接入草案已登记' : '分析接口待接入'}</span><span class="eyebrow">${agent.modality}</span></div><h2>${agent.name}</h2><p>${agent.purpose}</p><div class="agent-io"><span>拟接收</span><strong>${agent.id === 'fusion' ? '经审核的单模态结果' : `${related.length} 份登记 / ${ready.length} 份字段完整`}</strong></div><div class="agent-io"><span>拟输出</span><strong>${agent.outputs}</strong></div><div class="agent-io"><span>模型 / 流程版本</span><strong>${escapeHtml(connector.model || '待选择')} ${escapeHtml(connector.version)}</strong></div><button class="button" data-imaging-action="connector" data-agent="${agent.id}">配置接入草案</button></article>`;
    })
    .join('');
}
legacyHooks.jobReport = function (job) {
  const snapshot = job.assetSnapshot;
  return `<article class="card pad section-space"><div class="care-section-heading"><div><h2>${escapeHtml(job.id)} · ${escapeHtml(job.patientId)}</h2><p class="subtitle">${escapeHtml(job.visitId)} · ${job.date} · 编排演示</p></div><button class="button compact" data-imaging-action="export-job" data-id="${job.id}">导出任务清单</button></div><div class="table-wrap"><table class="data-table"><thead><tr><th>专科Agent</th><th>输入登记 / 字段完整</th><th>当前依赖状态</th><th>需补内容</th></tr></thead><tbody>${job.tasks.map((task) => `<tr><td>${task.name}</td><td>${task.assetIds.length} / ${task.readyAssetIds.length}</td><td><span class="status ${task.status === 'runtime-pending' ? 'blue' : 'gray'}">${taskLabel(task.status)}</span></td><td class="job-gaps">${task.gaps.length ? task.gaps.map(escapeHtml).join('<br>') : task.status === 'missing' ? '本模态可按实际情况补充' : '真实数据质控、分析适配器与接口验证'}</td></tr>`).join('')}</tbody></table></div><div class="agent-report-note"><h3>多模态汇总与人工审核</h3><p>${job.otherDateAssessmentIds.length} 份同患者其他日期量表等待时间点关联核对。</p>${job.temporalNotes.length ? `<p>${job.temporalNotes.map(escapeHtml).join('<br>')}</p>` : ''}<p>本次固定 ${snapshot.length} 份资料引用及 ${job.assessmentIds.length} 份量表记录标识。单模态结果完成并审核后，多模态Agent再汇总结果、缺失模态和采集日期差，生成专业审核草稿。</p><p>当前产物为输入与任务清单。真实分析输出、临床结论和融合模型尚待接入及验证。</p></div></article>`;
};
function agentsPage() {
  const jobs = state.imaging.jobs
    .filter(
      (job) => job.patientId === activeImagingPatient().id && job.visitId === selection.imagingVisitId,
    )
    .slice()
    .reverse();
  return `${heading('Agent工作台', '从资料登记到模态分析，再到有来源的多模态汇总与人工审核。', '<button class="button" data-route="imaging">管理输入资料</button><button class="button primary" data-imaging-action="plan">模拟任务编排</button>')}${imagingSelector()}<div class="info-banner">Agent 分析能力按接口、流程和模型版本逐项登记。当前仅生成编排与缺项清单，实际数据、分析运行环境和融合模型待接入。</div><div class="agent-pipeline"><div><strong>患者与时间点</strong><span>资料来源、用途与身份核对</span></div><b>›</b><div><strong>输入与质控</strong><span>采集参数、原始数据与质控任务</span></div><b>›</b><div><strong>各模态 Agent</strong><span>依赖满足的分支分别推进</span></div><b>›</b><div><strong>多模态汇总</strong><span>保留缺失模态与时间差</span></div><b>›</b><div><strong>专业审核</strong><span>结果、证据与反馈对象</span></div></div><section class="agent-grid">${agentCards()}</section>${jobs.length ? jobs.map(legacyHooks.jobReport).join('') : '<div class="card empty section-space"><strong>选择本时间点，查看接入需求</strong>登记资料或载入演示病例后，运行模拟编排查看每个Agent的输入和阻塞项。</div>'}<section class="card pad section-space"><h2>接入合同需要明确的内容</h2><p class="subtitle">输入资产标识、患者与时间点、授权用途、原始与派生关系、处理配置、模型和代码版本、资源、任务状态、质控结果、输出文件、失败恢复及人工审核记录。</p><p class="subtitle">融合路线可登记现有 PET 引导或其他缺失模态模型。实际启用条件、获准用途与验证结果随接口记录，待逐项确认。</p></section>`;
}

function connectorDialog(agentId) {
  const agent = imagingAgents.find((item) => item.id === agentId);
  const connector = state.imaging.connectors.find((item) => item.agentId === agentId);
  legacyHooks.openDialog(
    `${agent.name} · 接入草案`,
    `<form id="agent-connector-form" data-agent="${agentId}"><div class="form-grid"><label class="form-field full">服务标识 / API地址<input name="endpoint" class="field" maxlength="240" placeholder="仅登记演示服务标识，真实凭据由后端管理" value="${escapeHtml(connector.endpoint)}"></label><label class="form-field">模型 / 分析流程<input name="model" class="field" required maxlength="100" placeholder="填写拟接入流程或模型" value="${escapeHtml(connector.model)}"></label><label class="form-field">版本<input name="version" class="field" required maxlength="100" placeholder="代码、配置或模型版本" value="${escapeHtml(connector.version)}"></label></div><p class="subtle-note">保存后标记为接入草案。服务鉴权、健康检查、真实数据质控、代表运行与输出审核仍需实施。密钥由服务端管理。</p></form>`,
    '<button class="button" data-action="close-dialog">取消</button><button class="button primary" form="agent-connector-form" type="submit">保存接入草案</button>',
  );
}

const showPatientBeforeImaging = legacyHooks.showPatient;
legacyHooks.showPatient = function (id) {
  showPatientBeforeImaging(id);
  const visits = state.imaging.visits.filter((visit) => visit.patientId === id);
  const count = state.imaging.assets.filter((asset) => asset.patientId === id).length;
  document
    .querySelector('#dialog .dialog-body')
    .insertAdjacentHTML(
      'beforeend',
      `<h3 class="detail-heading">临床与多模态检查</h3><p class="subtitle">已登记 ${visits.length} 个就诊 / 采集时间点，${count} 份资料引用。</p><button class="button" data-imaging-action="open-patient" data-patient="${escapeHtml(id)}">打开临床、PET、EEG与MRI资料</button>`,
    );
};
const architectureBeforeImaging = pages.architecture;
pages.architecture = function () {
  return (
    architectureBeforeImaging() +
    `<section class="card pad section-space"><h2>多模态 Agent 接入层</h2><p class="subtitle">临床资料、PET、EEG和MRI各序列通过专用适配器进入质控与分析任务。编排服务绑定患者、时间点、资料引用、处理版本和审核记录，再将获准结果交给汇总Agent。</p><button class="button primary" data-route="agents">打开Agent工作台</button></section>`
  );
};
scopeRequirements.push([
  '本次用户补充',
  '接入临床信息、PET、EEG、MRI各序列及专科Agent',
  '多模态资料、时间点、序列参数、Agent注册与编排',
  '可操作接入设计；真实质控、处理接口与模型待接入',
]);
Object.assign(pages, { imaging: imagingPage, agents: agentsPage });

document.addEventListener('change', (event) => {
  if (event.target.id === 'imaging-patient') {
    selection.imagingPatientId = event.target.value;
    selection.imagingVisitId = patientVisits()[0].id;
    legacyHooks.render();
  }
  if (event.target.id === 'imaging-visit') {
    selection.imagingVisitId = event.target.value;
    legacyHooks.render();
  }
  if (event.target.id === 'imaging-kind')
    document.getElementById('imaging-metadata-fields').innerHTML = metadataFields(event.target.value);
});
document.addEventListener('click', (event) => {
  const target = event.target.closest('[data-imaging-action]');
  if (!target) return;
  switch (target.dataset.imagingAction) {
    case 'seed':
      seedImagingCase();
      break;
    case 'asset':
      imagingAssetDialog(target.dataset.kind || 'clinical');
      break;
    case 'asset-detail':
      imagingAssetDialog('clinical', target.dataset.id);
      break;
    case 'connector':
      connectorDialog(target.dataset.agent);
      break;
    case 'plan': {
      const job = legacyHooks.planImagingJob(activeImagingPatient().id, selection.imagingVisitId);
      if (!selectedImagingAssets().length) {
        legacyHooks.toast('请先登记资料或载入虚构示例');
        return;
      }
      if (!state.imaging.jobs.some((existing) => existing.id === job.id)) state.imaging.jobs.push(job);
      state.imaging.lastAccess = { jobId: job.id, reused: !!job.reused, date: BASE_DATE };
      legacyHooks.save();
      legacyHooks.render();
      legacyHooks.toast(job.reused ? '已读取已有Agent任务清单' : '已生成Agent输入与依赖清单');
      break;
    }
    case 'visit':
      legacyHooks.openDialog(
        '新建就诊 / 采集时间点',
        '<form id="imaging-visit-form"><div class="form-grid"><label class="form-field">时间点名称<input class="field" name="label" required maxlength="100" placeholder="如首次评估、干预后或随访"></label><label class="form-field">日期<input class="field" type="date" name="date" required value="' +
          BASE_DATE +
          '"></label></div></form>',
        '<button class="button" data-action="close-dialog">取消</button><button class="button primary" type="submit" form="imaging-visit-form">保存时间点</button>',
      );
      break;
    case 'export-job':
      exportData(
        'doc-agent-input-manifest-demo.json',
        state.imaging.jobs.find((job) => job.id === target.dataset.id),
      );
      break;
    case 'open-patient':
      selection.imagingPatientId = target.dataset.patient;
      selection.imagingVisitId = patientVisits()[0].id;
      dialog.close();
      navigate('imaging');
      break;
  }
});
document.addEventListener('submit', (event) => {
  const form = event.target;
  if (
    !(form instanceof HTMLFormElement) ||
    !['imaging-asset-form', 'imaging-visit-form', 'agent-connector-form'].includes(form.id)
  )
    return;
  event.preventDefault();
  const data = new FormData(form);
  const value = (key) => String(data.get(key) || '').trim();
  if (form.id === 'imaging-visit-form') {
    const visits = patientVisits();
    const id = `VIS-${activeImagingPatient().id}-${String(visits.length + 1).padStart(2, '0')}`;
    state.imaging.visits.push({
      id,
      patientId: activeImagingPatient().id,
      label: value('label'),
      date: value('date'),
    });
    selection.imagingVisitId = id;
  }
  if (form.id === 'imaging-asset-form') {
    const kind = value('kind');
    if (!imagingKinds[kind]) return;
    const existing = state.imaging.assets.find((asset) => asset.id === form.dataset.id);
    const asset = {
      id: existing?.id || newCareId('ASSET', state.imaging.assets),
      patientId: existing?.patientId || activeImagingPatient().id,
      visitId: existing?.visitId || selection.imagingVisitId,
      kind,
      date: value('date'),
      level: value('level'),
      source: value('source'),
      reference: value('reference'),
      format: value('format'),
      permission: value('permission'),
      identityChecked: !!data.get('identity'),
      metadata: Object.fromEntries(
        imagingKinds[kind].fields.map(([key]) => [key, value(`meta_${key}`)]),
      ),
      notes: value('notes'),
      summary: value('summary'),
      processingVersion: value('processingVersion'),
    };
    if (existing) {
      const changed = Object.entries(asset).some(
        ([key, value]) => JSON.stringify(existing[key] ?? '') !== JSON.stringify(value ?? ''),
      );
      if (changed) {
        asset.revision = (existing.revision || 1) + 1;
        asset.previousRevisions = [
          ...(existing.previousRevisions || []),
          { ...existing, previousRevisions: undefined },
        ];
        Object.assign(existing, asset);
      }
    } else state.imaging.assets.push(asset);
  }
  if (form.id === 'agent-connector-form') {
    const connector = state.imaging.connectors.find((item) => item.agentId === form.dataset.agent);
    Object.assign(connector, {
      endpoint: value('endpoint'),
      model: value('model'),
      version: value('version'),
      status: 'draft',
    });
  }
  legacyHooks.save();
  dialog.close();
  legacyHooks.render();
  legacyHooks.toast('演示接入记录已保存');
});

export {
  activeImagingPatient,
  assetMetadataGaps,
  agentsPage,
  imagingSelector,
  selectedImagingAssets,
  assetReadiness,
  metadataFields,
  taskLabel,
};
