import { imagingKinds } from '../config/imaging.js';
import { BASE_DATE } from '../core/constants.js';
import { escapeHtml } from '../core/dom.js';
import { legacyHooks } from '../core/hooks.js';
import { newCareId } from '../core/records.js';
import { state, selection } from '../data/store.js';
import { canonicalReportInput, inReportWindow } from '../features/reports/inputs.js';
import { assessmentTotal } from '../features/assessments/scoring.js';
import { compareAssessments } from '../features/assessments/visits.js';
import { scopeRequirements } from './care.js';
import { heading, pages } from './dashboard.js';
import { activeImagingPatient, assetMetadataGaps, agentsPage, imagingSelector } from './imaging.js';

function currentInformationDraft() {
  const patient = activeImagingPatient();
  const existing = state.informationDrafts.find(
    (draft) => draft.patientId === patient.id && draft.visitId === selection.imagingVisitId,
  );
  return (
    existing || {
      patientId: patient.id,
      visitId: selection.imagingVisitId,
      clinical: '',
      pet: '',
      eeg: '',
      mri: '',
      source: '家属提供（演示）',
      focus: '',
    }
  );
}

legacyHooks.informationInputSignature = function (patientId, visitId, draft) {
  const visit = state.imaging.visits.find((item) => item.id === visitId && item.patientId === patientId);
  const assets = state.imaging.assets
    .filter((asset) => asset.patientId === patientId && asset.visitId === visitId)
    .map(({ previousRevisions, ...asset }) => asset)
    .sort((a, b) => a.id.localeCompare(b.id));
  const assessments = state.assessments
    .filter(
      (record) => record.patientId === patientId && inReportWindow(record, visit, state.imaging.visits),
    )
    .slice()
    .sort((a, b) => a.id.localeCompare(b.id));
  const outcomes = state.outcomeRecords
    .filter((record) => record.patientId === patientId && record.date <= visit?.date)
    .slice()
    .sort((a, b) => a.id.localeCompare(b.id));
  const input = {
    patientId,
    visitId,
    visit,
    clinical: draft.clinical || '',
    pet: draft.pet || '',
    eeg: draft.eeg || '',
    mri: draft.mri || '',
    source: draft.source || '',
    sourcesByKind: draft.sourcesByKind,
    assets,
    assessments,
    outcomes,
  };
  return JSON.stringify(canonicalReportInput(input));
};
legacyHooks.getInformationReport = function (patientId, visitId, draft) {
  const signature = legacyHooks.informationInputSignature(patientId, visitId, draft);
  const cached = state.informationReports.findLast(
    (report) =>
      report.patientId === patientId &&
      report.visitId === visitId &&
      report.inputSignature === signature,
  );
  const report = cached || buildInformationReport(patientId, visitId, draft);
  if (!report) return null;
  if (!cached) {
    report.inputSignature = signature;
    report.generatedAt = new Date().toLocaleString('zh-CN', {
      timeZone: 'Asia/Shanghai',
      hour12: false,
    });
    state.informationReports.push(report);
  }
  state.informationReportAccess.push({
    reportId: report.id,
    patientId,
    visitId,
    reused: !!cached,
    question: draft.focus || '',
    date: new Date().toLocaleString('zh-CN', { timeZone: 'Asia/Shanghai', hour12: false }),
  });
  return { report, reused: !!cached };
};

function agentPlanSignature(job) {
  return JSON.stringify(
    canonicalReportInput({
      patientId: job.patientId,
      visitId: job.visitId,
      assets: job.assetSnapshot.slice().sort((a, b) => a.id.localeCompare(b.id)),
      assessments: job.assessmentIds,
      tasks: job.tasks.map((task) => ({
        agentId: task.agentId,
        assetIds: task.assetIds,
        readyAssetIds: task.readyAssetIds,
        connector: task.connector,
      })),
    }),
  );
}
function branchInputSignature(task, job) {
  return JSON.stringify(
    canonicalReportInput({
      patientId: job.patientId,
      visitId: job.visitId,
      assets: job.assetSnapshot
        .filter((asset) => task.assetIds.includes(asset.id))
        .sort((a, b) => a.id.localeCompare(b.id)),
      connector: task.connector,
    }),
  );
}
const planImagingBeforeReuse = legacyHooks.planImagingJob;
legacyHooks.planImagingJob = function (patientId, visitId) {
  const candidate = planImagingBeforeReuse(patientId, visitId);
  if (!candidate) return null;
  candidate.inputSignature = agentPlanSignature(candidate);
  const cached = state.imaging.jobs.findLast(
    (job) =>
      job.patientId === patientId &&
      job.visitId === visitId &&
      (job.inputSignature || agentPlanSignature(job)) === candidate.inputSignature,
  );
  if (cached) return { ...cached, reused: true };
  for (const task of candidate.tasks) {
    task.inputSignature = branchInputSignature(task, candidate);
    const previous = state.imaging.jobs.findLast(
      (job) =>
        job.patientId === patientId &&
        job.visitId === visitId &&
        job.tasks.some(
          (oldTask) =>
            oldTask.agentId === task.agentId &&
            (oldTask.inputSignature || branchInputSignature(oldTask, job)) === task.inputSignature,
        ),
    );
    if (previous && task.assetIds.length) task.reuseFromJobId = previous.id;
  }
  return candidate;
};
const jobReportBeforeReuse = legacyHooks.jobReport;
legacyHooks.jobReport = function (job) {
  const reused = job.tasks.filter((task) => task.reuseFromJobId);
  const access = state.imaging.lastAccess;
  const note =
    access?.jobId === job.id && access.reused
      ? '本次读取已有任务清单，输入与流程版本保持一致。'
      : reused.length
        ? `${reused.length}个分支的输入与配置保持一致，复用其已有任务清单。`
        : '新的或变化的输入分别建立处理依赖。';
  return (
    `<div class="info-banner section-space">${note} 当前专科分析接口仍待接入。</div>` +
    jobReportBeforeReuse(job)
  );
};

legacyHooks.informationSources = function (patientId, visitId, draft) {
  const sources = [];
  const add = (source) =>
    sources.push({ id: `资料${String(sources.length + 1).padStart(2, '0')}`, ...source });
  for (const [key, label] of [
    ['clinical', '临床与照护信息'],
    ['pet', 'PET资料描述'],
    ['eeg', 'EEG资料描述'],
    ['mri', 'MRI资料描述'],
  ]) {
    if (draft[key]?.trim())
      add({
        group: key,
        title: label,
        date: state.imaging.visits.find((visit) => visit.id === visitId).date,
        source: draft.sourcesByKind?.[key] || draft.source || '来源待补',
        text: draft[key].trim(),
        type: '本次输入',
        assetId: '',
      });
  }
  const assets = state.imaging.assets.filter(
    (asset) => asset.patientId === patientId && asset.visitId === visitId,
  );
  for (const asset of assets) {
    if (asset.permission !== 'approved' || !asset.identityChecked) continue;
    const kind = imagingKinds[asset.kind];
    const group = ['clinical', 'pet', 'eeg'].includes(kind.group) ? kind.group : 'mri';
    const details = kind.fields
      .filter(([key]) => asset.metadata[key])
      .map(([key, label]) => `${label}：${asset.metadata[key]}`)
      .join('；');
    const text = asset.summary
      ? `已有结果描述：${asset.summary}${asset.processingVersion ? `；处理流程／模型版本：${asset.processingVersion}` : ''}`
      : asset.kind === 'clinical' && asset.metadata.report
        ? asset.metadata.report
        : `已登记${kind.title}，资料层级为${asset.level}。${details ? `${details}。` : ''}${asset.level === '已有专业报告' && asset.notes ? `原记录补充说明：${asset.notes}` : ''}`;
    add({
      group,
      title: kind.title,
      date: asset.date,
      source: `${asset.source} · ${asset.reference}`,
      text,
      type: asset.level,
      assetId: asset.id,
      revision: asset.revision || 1,
      metadataGaps: assetMetadataGaps(asset),
    });
  }
  return { sources, assets };
};

function buildInformationReport(patientId, visitId, draft) {
  const patient = state.patients.find((item) => item.id === patientId);
  const visit = state.imaging.visits.find((item) => item.id === visitId && item.patientId === patientId);
  if (!patient || !visit) return null;
  const { sources, assets } = legacyHooks.informationSources(patientId, visitId, draft);
  const assessments = state.assessments
    .filter(
      (record) => record.patientId === patientId && inReportWindow(record, visit, state.imaging.visits),
    )
    .sort(compareAssessments);
  const outcomes = state.outcomeRecords.filter(
    (record) => record.patientId === patientId && record.date <= visit.date,
  );
  if (!sources.length && !assessments.length && !outcomes.length) return null;
  const groupNames = { clinical: '临床与照护信息', pet: 'PET', eeg: 'EEG', mri: 'MRI' };
  const groups = Object.keys(groupNames).filter((group) =>
    sources.some((source) => source.group === group),
  );
  const sections = [];
  const overview = `本次围绕${visit.label}整理已有资料，参考日期为${visit.date}。${groups.length ? `目前包含${groups.map((group) => groupNames[group]).join('、')}，共${sources.length}条资料来源。` : ''}${assessments.length ? `本次访视近 7 天内有${assessments.length}份量表记录。` : ''}`;
  sections.push({ title: '资料概况', paragraphs: [{ text: overview, sourceIds: [] }] });
  const clinical = sources.filter((source) => source.group === 'clinical');
  if (clinical.length)
    sections.push({
      title: '已知临床与照护情况',
      paragraphs: clinical.map((source) => ({
        text: `${source.source}所提供的资料描述：${source.text}`,
        sourceIds: [source.id],
      })),
    });
  const tests = sources.filter((source) => source.group !== 'clinical');
  if (tests.length)
    sections.push({
      title: '已有检查信息',
      paragraphs: tests.map((source) => ({
        text: `${source.title}（${source.date}，${source.type}）：${source.text}`,
        sourceIds: [source.id],
      })),
    });
  const assessmentParagraphs = assessments.map((record) => {
    const total = assessmentTotal(record);
    return {
      text: `${record.type}记录日期为${record.date}，${total === null ? '存在缺项，总分保留为空' : `记录分数为${total}/${record.type === 'CRS-R' ? 23 : 8}`}。来源为${record.source}，原评估者／机构为${record.examiner}，${record.reviewed ? '来源核对已登记' : '来源等待专业核对'}。`,
      sourceIds: [],
    };
  });
  const outcome = outcomes.at(-1);
  if (outcome)
    assessmentParagraphs.push({
      text: `截至参考日期，最近的结局联系记录为${outcome.date}，来源为${outcome.source}，${outcome.verified ? '已登记人工核实' : '仍待核实'}。原联系记录：${outcome.notes}`,
      sourceIds: [],
    });
  if (assessmentParagraphs.length)
    sections.push({ title: '量表与随访记录', paragraphs: assessmentParagraphs });
  const dates = [...new Set(sources.map((source) => source.date))].sort();
  const synthesis = `这些资料均按患者${patientId}与当前时间点关联。${dates.length > 1 ? `资料涉及${dates.join('、')}，采集日期存在差异，需要核对期间病情、用药或干预是否发生变化。` : `现有资料参考日期为${dates[0] || visit.date}。`}${groups.length ? `本次可将${groups.map((group) => groupNames[group]).join('与')}的已有描述放在同一份记录中查看。` : ''}后续新增资料将形成更新版本，并保留本次内容与来源。`;
  sections.push({
    title: '信息综合',
    paragraphs: [{ text: synthesis, sourceIds: sources.map((source) => source.id) }],
  });
  const checks = [];
  const absent = Object.keys(groupNames).filter((group) => !groups.includes(group));
  if (absent.length)
    checks.push({
      text: `本次资料中尚未包含${absent.map((group) => groupNames[group]).join('、')}的描述，当前报告按已提供内容形成。`,
      sourceIds: [],
    });
  for (const source of sources) {
    if (source.metadataGaps?.length)
      checks.push({
        text: `${source.title}的${source.metadataGaps.join('、')}仍需核对。`,
        sourceIds: [source.id],
      });
  }
  const pending = assets.filter((asset) => asset.permission !== 'approved' || !asset.identityChecked);
  if (pending.length)
    checks.push({
      text: `另有${pending.length}份资料的授权或患者／时间点关联待核对，报告中保留其待核对状态。`,
      sourceIds: [],
    });
  const otherDateAssessments = state.assessments.filter(
    (record) => record.patientId === patientId && !inReportWindow(record, visit, state.imaging.visits),
  );
  if (otherDateAssessments.length)
    checks.push({
      text: `另有${otherDateAssessments.length}份量表未纳入本次报告，请核对所属访视与日期。`,
      sourceIds: [],
    });
  if (!checks.length)
    checks.push({
      text: '现有描述已按来源整理，原始报告内容、采集条件和记录日期可在资料核对时继续补充。',
      sourceIds: [],
    });
  sections.push({ title: '资料范围与核对点', paragraphs: checks });
  const previous = state.informationReports.filter(
    (report) => report.patientId === patientId && report.visitId === visitId,
  );
  return JSON.parse(
    JSON.stringify({
      id: newCareId('REPORT', state.informationReports),
      version: previous.length + 1,
      patientId,
      visitId,
      visitLabel: visit.label,
      referenceDate: visit.date,
      generatedDate: BASE_DATE,
      title: '患者信息综合报告',
      generation: '模板演示',
      status: '待核对',
      focus: draft.focus || '',
      sections,
      sources,
      inputSnapshot: draft,
      assessmentSnapshot: assessments,
      outcomeSnapshot: outcomes,
      clinicalInference: false,
    }),
  );
}

function reportDocumentHtml(report, interactive = true) {
  return `<div class="information-report-document"><header class="information-report-header"><span class="eyebrow">${escapeHtml(report.generation)} · ${escapeHtml(report.status)}</span><h2>${report.title}</h2><p>${escapeHtml(report.patientId)} · ${escapeHtml(report.visitLabel)} · 第${report.version}版</p><small>资料参考日期 ${escapeHtml(report.referenceDate)} · 整理日期 ${report.generatedDate}</small></header>${report.sections.map((section) => `<section class="information-report-section"><h3>${section.title}</h3>${section.paragraphs.map((paragraph) => `<p>${escapeHtml(paragraph.text)}${paragraph.sourceIds.length ? `<span class="report-source-tags">${paragraph.sourceIds.map((id) => (interactive ? `<button class="report-source-tag" data-report-action="source" data-report="${report.id}" data-source="${id}">${id}</button>` : `<span class="report-source-tag">${id}</span>`)).join('')}</span>` : ''}</p>`).join('')}</section>`).join('')}<section class="information-report-section"><h3>资料来源</h3>${report.sources.map((source) => `<p class="source-index"><strong>${source.id} · ${escapeHtml(source.title)}</strong><span>${escapeHtml(source.date)} · ${escapeHtml(source.source)} · ${escapeHtml(source.type)}</span></p>`).join('') || '<p>同日量表与随访记录，来源见相应段落。</p>'}</section><p class="report-footer-note">本页为已有信息的整理草稿。模板演示依据输入文本与登记记录生成，原始资料及描述由专业人员核对。</p></div>`;
}

function informationReportPage() {
  const patient = activeImagingPatient();
  const draft = currentInformationDraft();
  const reports = state.informationReports
    .filter((report) => report.patientId === patient.id && report.visitId === selection.imagingVisitId)
    .slice()
    .reverse();
  const latest = reports[0];
  const access = state.informationReportAccess
    .filter((item) => item.patientId === patient.id && item.visitId === selection.imagingVisitId)
    .at(-1);
  const accessedReport = access ? reports.find((report) => report.id === access.reportId) : null;
  const currentReport = accessedReport || latest;
  const technical = agentsPage();
  const advanced = technical.slice(technical.indexOf('<div class="info-banner">'));
  return `${heading('总智能体', '汇总已有资料与各模态结果；同一批数据优先读取上次综合报告。', '<button class="button" data-route="imaging">管理检查资料</button>')}${imagingSelector()}${access ? `<div class="info-banner">${access.reused ? '已读取上次结果' : '已形成新的综合报告'} · 第${currentReport.version}版 · 原报告生成于 ${escapeHtml(currentReport.generatedAt || currentReport.generatedDate)}。${access.reused ? '本次使用已有报告与来源快照。' : '后续补充资料后更新相应内容。'}</div>` : ''}<div class="information-report-layout"><section class="card report-input-panel"><div class="card-table-header"><div><h2>本次已有信息</h2><p>内容任选填写。总智能体先核对输入版本，再决定读取已有报告或更新。</p></div><button class="text-button" data-report-action="sample">填入演示</button></div><form id="information-report-form"><label class="form-field">临床与照护情况<textarea name="clinical" maxlength="5000" placeholder="如病程、当前照护、用药或家属观察；填写已知内容即可">${escapeHtml(draft.clinical)}</textarea></label><div class="form-grid section-space"><label class="form-field">PET信息（可选）<textarea name="pet" maxlength="5000" placeholder="已有报告中的描述或检查情况">${escapeHtml(draft.pet)}</textarea></label><label class="form-field">EEG信息（可选）<textarea name="eeg" maxlength="5000" placeholder="已有报告中的描述或检查情况">${escapeHtml(draft.eeg)}</textarea></label><label class="form-field full">MRI信息（可选）<textarea name="mri" maxlength="5000" placeholder="注明结构像、功能像等具体类型及已有描述">${escapeHtml(draft.mri)}</textarea></label><label class="form-field">上述信息来源<input name="source" class="field" maxlength="150" placeholder="如家属转述、某份专业报告" value="${escapeHtml(draft.source)}"></label><label class="form-field">本次关注的问题（可选）<input name="focus" class="field" maxlength="500" placeholder="问题变化优先引用已有结果回答" value="${escapeHtml(draft.focus)}"></label></div><p class="subtle-note">当前为模板演示，请填写虚构信息。相同数据读取已有报告；新资料保留输入快照并形成更新版本。</p><button class="button primary report-generate-button" type="submit">获取信息综合报告</button><div id="report-draft-status" class="phone-status" role="status"></div></form></section><section class="card report-preview-panel">${currentReport ? `<div class="report-preview-toolbar"><span class="count-label">当前时间点 · ${reports.length} 个报告版本</span><div class="filter-group"><button class="button compact" data-report-action="view" data-id="${currentReport.id}">展开阅读</button><button class="button compact" data-report-action="export" data-id="${currentReport.id}">导出报告</button></div></div>${reportDocumentHtml(currentReport)}` : '<div class="report-empty"><span class="sparkle">✧</span><h2>先把已有资料放在一起</h2><p>报告会整理已知情况、已有检查、量表与随访，以及资料来源和需要核对的地方。</p><p>填写一段临床信息或一项检查描述，就可以预览初步报告。</p></div>'}</section></div>${reports.length > 1 ? `<section class="card pad section-space"><h2>已有报告版本</h2>${reports.map((report) => `<div class="device-line"><span>第${report.version}版 · ${report.generatedDate} · ${report.sources.length}条资料来源</span><button class="text-button" data-report-action="view" data-id="${report.id}">阅读此版本</button></div>`).join('')}</section>` : ''}<details class="card technical-details section-space"><summary>专科Agent接入与分析任务设计</summary><div class="technical-details-body">${advanced}</div></details>`;
}

function reportDraftFromForm(form) {
  const data = new FormData(form);
  return {
    patientId: activeImagingPatient().id,
    visitId: selection.imagingVisitId,
    ...Object.fromEntries(
      ['clinical', 'pet', 'eeg', 'mri', 'source', 'focus'].map((key) => [
        key,
        String(data.get(key) || '').trim(),
      ]),
    ),
  };
}
function storeInformationDraft(draft) {
  const index = state.informationDrafts.findIndex(
    (item) => item.patientId === draft.patientId && item.visitId === draft.visitId,
  );
  if (index < 0) state.informationDrafts.push(draft);
  else state.informationDrafts[index] = draft;
}
function openInformationReport(id) {
  const report = state.informationReports.find((item) => item.id === id);
  if (!report) return;
  legacyHooks.openDialog(
    `信息综合报告 · 第${report.version}版`,
    reportDocumentHtml(report),
    `<button class="button" data-action="close-dialog">关闭</button><button class="button primary" data-report-action="export" data-id="${report.id}">导出此版本</button>`,
  );
}
function exportInformationReport(id) {
  const report = state.informationReports.find((item) => item.id === id);
  if (!report) return;
  const html = `<!doctype html><html lang="zh-CN"><meta charset="utf-8"><meta name="viewport" content="width=device-width,initial-scale=1"><title>${report.patientId} · 信息综合报告 v${report.version}</title><style>body{max-width:850px;margin:40px auto;padding:0 25px;font:16px/1.9 "Microsoft YaHei",sans-serif;color:#294739}h2{font-size:27px}h3{font-size:19px;margin-top:30px}.information-report-header{border-bottom:1px solid #dce7de;padding-bottom:22px}.information-report-header p,.information-report-header small,.eyebrow,.report-footer-note{color:#7b9182}.report-source-tag{font-size:12px;color:#64816e;margin:0 4px}.source-index span{display:block;font-size:13px;color:#819386}.report-footer-note{font-size:12px;border-top:1px solid #dce7de;padding-top:20px}@media print{body{margin:0;max-width:none}}</style>${reportDocumentHtml(report, false)}</html>`;
  const url = URL.createObjectURL(new Blob([html], { type: 'text/html;charset=utf-8' }));
  const anchor = document.createElement('a');
  anchor.href = url;
  anchor.download = `${report.patientId}-信息综合报告-v${report.version}.html`;
  anchor.click();
  setTimeout(() => URL.revokeObjectURL(url), 1000);
  legacyHooks.toast('已导出当前报告版本');
}

pages.agents = informationReportPage;
scopeRequirements.push([
  '本次用户明确定位',
  '输入部分信息，形成初步的信息综合报告',
  'Agent工作台主入口、部分信息录入、来源、历史版本与报告导出',
  '模板可生成已有资料综述；模型生成与专业内容核对待接入',
]);
scopeRequirements.push([
  '本次用户补充',
  '总智能体汇总结果，无新数据时读取上次结果，避免重复计算',
  '按患者与时间点核对输入内容；报告复用、分支清单复用与来源时间',
  '浏览器端复用已实现；服务端任务去重与真实分析结果缓存待接入',
]);

document.addEventListener('input', (event) => {
  const form = event.target.closest('#information-report-form');
  if (!form) return;
  storeInformationDraft(reportDraftFromForm(form));
  legacyHooks.save();
  document.getElementById('report-draft-status').textContent = '输入草稿已在本浏览器保存';
});
document.addEventListener('submit', (event) => {
  const form = event.target;
  if (!(form instanceof HTMLFormElement) || form.id !== 'information-report-form') return;
  event.preventDefault();
  const draft = reportDraftFromForm(form);
  storeInformationDraft(draft);
  const result = legacyHooks.getInformationReport(draft.patientId, draft.visitId, draft);
  if (!result) {
    legacyHooks.save();
    legacyHooks.toast('填写一项已有信息或登记一份可关联资料后即可生成');
    return;
  }
  legacyHooks.save();
  legacyHooks.render();
  legacyHooks.toast(result.reused ? '已读取上次综合报告' : '已形成新的信息综合报告');
});
document.addEventListener('click', (event) => {
  const target = event.target.closest('[data-report-action]');
  if (!target) return;
  const action = target.dataset.reportAction;
  if (action === 'sample') {
    const draft = {
      ...currentInformationDraft(),
      clinical:
        '演示家属提供：患者脑损伤后正在接受照护，近期希望把已有病程与检查资料统一整理。当前用药记录尚未补充。',
      eeg: '演示资料描述：已完成一次EEG检查，具体报告原文等待补充。',
      source: '虚构病例演示',
      focus: '目前有哪些信息，哪些记录还需核对',
    };
    storeInformationDraft(draft);
    legacyHooks.save();
    legacyHooks.render();
    legacyHooks.toast('已填入虚构示例，可直接生成报告');
  }
  if (action === 'view') openInformationReport(target.dataset.id);
  if (action === 'export') exportInformationReport(target.dataset.id);
  if (action === 'source') {
    const report = state.informationReports.find((item) => item.id === target.dataset.report);
    const source = report?.sources.find((item) => item.id === target.dataset.source);
    if (source)
      legacyHooks.openDialog(
        `${source.id} · ${escapeHtml(source.title)}`,
        `<p class="subtitle">${escapeHtml(source.date)} · ${escapeHtml(source.source)} · ${escapeHtml(source.type)}</p><p class="source-detail-text">${escapeHtml(source.text)}</p><p class="subtle-note">报告生成时的资料快照。</p>`,
        `<button class="button" data-report-action="view" data-id="${report.id}">返回报告</button>`,
      );
  }
});

export { currentInformationDraft, reportDocumentHtml, storeInformationDraft };
