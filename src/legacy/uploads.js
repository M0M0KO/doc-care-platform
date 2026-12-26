import { imagingKinds } from '../config/imaging.js';
import { escapeHtml, dialog } from '../core/dom.js';
import { legacyHooks } from '../core/hooks.js';
import { newCareId, companionNow } from '../core/records.js';
import { state } from '../data/store.js';
import { scopeRequirements } from './care.js';
import { pages } from './dashboard.js';
import { familyContext } from './portal.js';
import { staffContext } from './staff.js';

function uploadContext() {
  return state.portal.mode === 'staff' ? staffContext() : familyContext();
}
function uploadFileSize(bytes) {
  if (bytes < 1024) return `${bytes} B`;
  if (bytes < 1024 * 1024) return `${(bytes / 1024).toFixed(1)} KB`;
  if (bytes < 1024 * 1024 * 1024) return `${(bytes / 1024 / 1024).toFixed(1)} MB`;
  return `${(bytes / 1024 / 1024 / 1024).toFixed(2)} GB`;
}
function uploadRows(context) {
  return state.fileSubmissions.filter(
    (item) => item.patientId === context.patient.id && item.visitId === context.visit.id,
  );
}
function uploadRegistryPanel(context) {
  const files = uploadRows(context);
  if (!files.length) return '';
  return `<details class="card upload-registry section-space"><summary>已登记的多模态文件（${files.length}份）</summary><div>${files.map((file) => `<article><div><strong>${escapeHtml(file.name)}</strong><p>${escapeHtml(file.mriTypeLabel || imagingKinds[file.kind].title)} · ${file.date} · ${uploadFileSize(file.size)} · ${escapeHtml(file.source)}</p><small>${file.level} · ${file.role === 'staff' ? '工作人员登记' : '患者 / 家属登记'}</small></div><span class="status amber">待文件传输</span></article>`).join('')}<p class="subtle-note">当前仅保留文件登记信息。文件内容尚未传输、解析或进入分析与报告。</p></div></details>`;
}
const uploadMriKinds = ['t1', 't2', 'rest', 'task', 'diffusion', 'asl', 'other'];
function uploadKindFromForm(data) {
  const modality = String(data.get('modality') || '');
  const kind =
    modality === 'mri'
      ? data.get('mriKind') === 'unknown'
        ? 'other'
        : String(data.get('mriKind') || '')
      : modality;
  return modality === 'mri'
    ? uploadMriKinds.includes(kind)
      ? kind
      : ''
    : ['clinical', 'pet', 'eeg', 'CRS-R', 'SECONDs'].includes(kind)
      ? kind
      : '';
}
function openUploadDialog(requestedKind = '') {
  const context = uploadContext();
  const modality = uploadMriKinds.includes(requestedKind)
    ? 'mri'
    : ['clinical', 'pet', 'eeg', 'mri'].includes(requestedKind)
      ? requestedKind
      : '';
  const mriKind = uploadMriKinds.includes(requestedKind) ? requestedKind : '';
  legacyHooks.openDialog(
    modality ? `上传${modality === 'clinical' ? '临床' : modality.toUpperCase()}资料` : '上传多模态资料',
    `<p class="subtitle">关联 ${context.patient.id} · ${escapeHtml(context.visit.label)} · ${context.visit.date}</p><form id="multimodal-upload-form" data-patient="${context.patient.id}" data-visit="${context.visit.id}"><div class="form-grid"><label class="form-field">资料模态<select name="modality" id="upload-modality" required><option value="">请选择资料模态</option>${[
      ['clinical', '临床信息'],
      ['pet', 'PET'],
      ['eeg', 'EEG'],
      ['mri', 'MRI'],
    ]
      .map(
        ([id, title]) => `<option value="${id}" ${modality === id ? 'selected' : ''}>${title}</option>`,
      )
      .join(
        '',
      )}</select></label><label class="form-field upload-mri-type" id="upload-mri-type-field" ${modality === 'mri' ? '' : 'hidden'}>MRI类型 / 序列<select name="mriKind" id="upload-mri-type" ${modality === 'mri' ? 'required' : 'disabled'}><option value="">请选择MRI类型</option><option value="unknown">不清楚类型，待工作人员核对</option><optgroup label="结构像"><option value="t1" ${mriKind === 't1' ? 'selected' : ''}>T1结构像</option><option value="t2" ${mriKind === 't2' ? 'selected' : ''}>T2 / FLAIR</option></optgroup><optgroup label="功能像"><option value="rest" ${mriKind === 'rest' ? 'selected' : ''}>静息态fMRI</option><option value="task" ${mriKind === 'task' ? 'selected' : ''}>任务态fMRI</option></optgroup><optgroup label="其他序列"><option value="diffusion" ${mriKind === 'diffusion' ? 'selected' : ''}>DWI / DTI弥散像</option><option value="asl" ${mriKind === 'asl' ? 'selected' : ''}>ASL灌注像</option><option value="other" ${mriKind === 'other' ? 'selected' : ''}>SWI / MRS / 其他序列</option></optgroup></select></label><label class="form-field">记录 / 检查日期<input class="field" type="date" name="date" required value="${context.visit.date}"></label><label class="form-field">资料类型<select name="level"><option>已有专业报告</option>${state.portal.mode === 'staff' ? '<option>原始采集</option><option>派生结果</option>' : '<option>报告照片或截图</option>'}</select></label><label class="form-field">信息来源<input class="field" name="source" required maxlength="150" value="${state.portal.mode === 'staff' ? '工作人员登记（演示）' : '患者 / 家属提供（演示）'}"></label></div><label class="upload-picker section-space"><strong>选择文件，可多选</strong><input id="multimodal-file-picker" type="file" name="files" multiple required accept="${state.portal.mode === 'family' ? '.pdf,.doc,.docx,.txt,.jpg,.jpeg,.png,.tif,.tiff' : '.pdf,.doc,.docx,.txt,.csv,.xls,.xlsx,.json,.dcm,.dicom,.nii,.gz,.edf,.bdf,.set,.fdt,.vhdr,.vmrk,.eeg,.mat,.zip,.7z,.rar,.jpg,.jpeg,.png,.tif,.tiff'}"><span>${state.portal.mode === 'family' ? '报告照片、PDF或文字文档即可。无需准备原始脑电或影像。' : '检查报告、DICOM / NIfTI影像、EEG文件或压缩包。不同模态可分批添加。'}</span></label><div id="upload-selected-files" class="upload-selected" role="status" aria-live="polite"></div><label class="check-line"><input name="confirmed" type="checkbox" required>已确认文件属于当前患者及时间点，并已取得相应使用授权（演示）</label><p class="subtle-note">请用演示文件体验。当前只在本浏览器登记文件名、大小及来源，不传输文件内容；受控文件存储与传输服务待接入。</p></form>${uploadRows(context).length ? uploadRegistryPanel(context) : ''}`,
    '<button class="button" data-action="close-dialog">取消</button><button class="button primary" type="submit" form="multimodal-upload-form">保存文件登记</button>',
  );
}
document.addEventListener('click', (event) => {
  const target = event.target.closest('[data-upload-action="open"]');
  if (target) openUploadDialog(target.dataset.kind || '');
});
document.addEventListener('change', (event) => {
  if (event.target.id === 'upload-modality') {
    const isMri = event.target.value === 'mri';
    const field = document.getElementById('upload-mri-type-field'),
      select = document.getElementById('upload-mri-type');
    field.hidden = !isMri;
    select.disabled = !isMri;
    select.required = isMri;
    return;
  }
  if (event.target.id !== 'multimodal-file-picker') return;
  const files = Array.from(event.target.files || []);
  document.getElementById('upload-selected-files').innerHTML = files.length
    ? `<strong>已选择${files.length}份文件</strong>${files.map((file) => `<p>${escapeHtml(file.name)} <span>${uploadFileSize(file.size)}</span></p>`).join('')}`
    : '';
});
document.addEventListener('submit', (event) => {
  const form = event.target;
  if (!(form instanceof HTMLFormElement) || form.id !== 'multimodal-upload-form') return;
  event.preventDefault();
  const data = new FormData(form),
    context = uploadContext();
  const kind = uploadKindFromForm(data);
  const files = Array.from(document.getElementById('multimodal-file-picker').files || []);
  if (
    context.patient.id !== form.dataset.patient ||
    context.visit.id !== form.dataset.visit ||
    !data.get('confirmed') ||
    !kind ||
    !files.length ||
    !String(data.get('source') || '').trim()
  ) {
    legacyHooks.toast('请核对当前患者、时间点、资料模态及MRI类型');
    return;
  }
  let added = 0;
  for (const file of files) {
    const record = {
      patientId: context.patient.id,
      visitId: context.visit.id,
      name: file.name,
      size: file.size,
      lastModified: file.lastModified,
      kind,
      mriTypeLabel:
        data.get('modality') === 'mri' && data.get('mriKind') === 'unknown' ? 'MRI类型未知，待核对' : '',
      date: String(data.get('date')),
      level: String(data.get('level')),
      source: String(data.get('source')).trim(),
      role: state.portal.mode,
    };
    // This only avoids repeated local registration; metadata does not prove identical content.
    const existing = state.fileSubmissions.some((item) =>
      Object.entries(record).every(([key, value]) => item[key] === value),
    );
    if (existing) continue;
    state.fileSubmissions.push({
      ...record,
      id: newCareId('FILE', state.fileSubmissions),
      registeredAt: companionNow(),
      transportStatus: 'pending_transport',
      analysisStatus: 'not_started',
      identityConfirmed: true,
    });
    added++;
  }
  legacyHooks.save();
  dialog.close();
  legacyHooks.render();
  legacyHooks.toast(added ? `已登记${added}份文件，文件传输服务待接入` : '所选文件已有相同本地登记');
});

const familyInfoBeforeUploads = legacyHooks.familyInformationPage;
legacyHooks.familyInformationPage = function () {
  return familyInfoBeforeUploads() + uploadRegistryPanel(familyContext());
};
pages['my-info'] = legacyHooks.familyInformationPage;
const professionalBeforeUploads = legacyHooks.professionalReportWorkspace;
legacyHooks.professionalReportWorkspace = function () {
  return professionalBeforeUploads() + uploadRegistryPanel(staffContext());
};
pages['work-reports'] = legacyHooks.professionalReportWorkspace;
const staffDataBeforeUploads = legacyHooks.staffCaseData;
legacyHooks.staffCaseData = function (context) {
  return staffDataBeforeUploads(context) + uploadRegistryPanel(context);
};
scopeRequirements.push([
  '本次用户补充',
  '患者与工作人员均保留多模态文件上传入口',
  '家属资料页、工作人员报告页及患者资料页的上传按钮；多文件选择与来源登记',
  '文件元数据本地登记；真实传输、受控存储和分析待接入',
]);

export { uploadRows, uploadMriKinds, uploadRegistryPanel, uploadFileSize };
