import { imagingKinds } from '../../config/imaging.js';
import { assessmentWhen, compareAssessments } from '../assessments/visits.js';
import { dialog } from '../../core/dom.js';
import { currentRoute } from '../../core/navigation.js';
import { legacyHooks } from '../../core/hooks.js';
import { state } from '../../data/store.js';
import { addCompanionMessage } from '../../legacy/companion.js';
import { familyContext } from '../../legacy/portal.js';
import { saveProfessionalInformation } from '../../legacy/professional.js';
import { storeInformationDraft } from '../../legacy/reports.js';
import { uploadRows, uploadMriKinds, uploadFileSize } from '../../legacy/uploads.js';

function registerRecords(ui) {
  const {
    h,
    t,
    staff,
    ctx,
    icon,
    pic,
    action,
    go,
    btn,
    tag,
    field,
    input,
    date,
    area,
    tick,
    hint,
    modal,
    error,
    register,
    show,
    handlers,
    forms,
    more,
    label,
    options,
    visits,
    intro,
    opt,
    pair,
  } = ui;
  const exams = {
    clinical: ['病历', 'Notes', 'note'],
    eeg: ['脑电图', 'EEG', 'eeg'],
    mri: ['磁共振', 'MRI', 'mri'],
    pet: ['PET 检查', 'PET', 'pet'],
  };
  const mri = [
    ['unknown', '不清楚，请协助核对', 'Not sure · Ask staff to check'],
    ['t1', 'T1 结构像', 'T1 structural'],
    ['t2', 'T2 / FLAIR', 'T2 / FLAIR'],
    ['rest', '静息态 fMRI', 'Resting-state fMRI'],
    ['task', '任务态 fMRI', 'Task fMRI'],
    ['diffusion', '弥散像 DWI / DTI', 'Diffusion DWI / DTI'],
    ['asl', '灌注像 ASL', 'ASL perfusion'],
    ['other', '其他序列 / SWI / MRS', 'Other / SWI / MRS'],
  ];
  function nameOf(kind) {
    if (['CRS-R', 'SECONDs'].includes(kind)) return kind;
    if (kind === 'clinical') return t('病历', 'Clinical notes');
    if (exams[kind])
      return t(
        `${kind.toUpperCase()} · ${exams[kind][0]}`.replace('PET · PET 检查', 'PET 检查'),
        exams[kind][1],
      );
    const row = mri.find((r) => r[0] === kind);
    return row ? `MRI · ${t(row[1], row[2])}` : kind;
  }
  function sequence(name = 'mriKind', value = '') {
    return field(
      t('MRI 类型', 'MRI type'),
      `<select name="${name}" required>${opt('', t('请选择', 'Choose a type'), value)}${mri.map(([id, cn, en]) => opt(id, t(cn, en), value)).join('')}</select>`,
    );
  }
  function contextLine(c) {
    return `<p class="v-context">${icon('person', 18)}${h(staff() ? ui.patientOption(c.patient.id) : ui.displayName())} <span>·</span> ${h(c.visit.date)} · ${h(label(c.visit.label))}</p>`;
  }
  function series(c, type) {
    return state.assessments
      .filter((a) => a.patientId === c.patient.id && a.type === type)
      .sort(compareAssessments);
  }

  function findings(c, kind) {
    return legacyHooks
      .informationSources(c.patient.id, c.visit.id, c.draft)
      .sources.filter(
        (s) => s.group === kind && s.title !== '家属日常照护记录' && !s.text.startsWith('已登记'),
      );
  }
  function openBrief(kind) {
    if (staff()) return;
    const c = familyContext(),
      scale = ['CRS-R', 'SECONDs'].includes(kind);
    if (!scale && !Object.hasOwn(exams, kind)) return;
    const rows = scale ? series(c, kind) : findings(c, kind);
    if (!rows.length) return;
    if (kind === 'SECONDs') return handlers['scale-detail'](rows.at(-1).id);
    const prompt = {
      clinical: [
        '复诊时，可以补充最近有哪些变化、从哪天开始。',
        'At your next visit, mention recent changes and when they began.',
      ],
      mri: [
        '复诊时可以问，哪些是脑结构的变化，哪些是功能检查的结果？',
        'Ask which findings relate to structure and which relate to function.',
      ],
      eeg: [
        '复诊时可以问，检查时的清醒程度会影响结果吗？',
        'Ask how alertness during the recording may have affected the findings.',
      ],
      pet: [
        '复诊时可以问，报告中提到的脑区和其他检查结果有什么联系？',
        'Ask how the regions described here relate to findings from other tests.',
      ],
    };
    modal(
      nameOf(kind) + t(' · 专项报告', ' report'),
      scale
        ? ui.crsTrend(rows)
        : `<div class="v-stack"><h2>${t('报告要点', 'Reported findings')}</h2>${rows.map((s) => `<article class="brief-text"><small>${h(s.date)} · ${h(label(s.source))}</small><p>${h(s.text)}</p></article>`).join('')}${hint(t(...prompt[kind]))}</div>`,
      '',
      '',
      btn('file', t('看综合报告', 'Full report'), go('my-report'), 'solid'),
    );
  }
  handlers['brief'] = openBrief;
  ui.openBrief = openBrief;
  function briefButton(c, key, count) {
    const scale = ['CRS-R', 'SECONDs'].includes(key);
    const n = scale ? series(c, key).length : findings(c, key).length;
    const text = scale
      ? n > 1 && key === 'CRS-R'
        ? t('看评分变化', 'View trend')
        : t('看评估报告', 'View score')
      : t('看专项报告', 'View report');
    return n
      ? btn('file', text, action('brief', key), 'soft brief-link')
      : `<small class="brief-empty">${count ? t('待补充结果', 'Add findings') : t('暂无报告', 'No report yet')}</small>`;
  }
  document.addEventListener('submit', (e) => {
    const f = e.target;
    if (f.id !== 'multimodal-upload-form' || staff() || dialog.open) return;
    const key = f.elements.modality.value;
    if (['CRS-R', 'SECONDs'].includes(key)) {
      handlers.scale(key);
      const dateInput = document.querySelector('#assessment-record-form [name=date]');
      if (dateInput) {
        dateInput.value = f.elements.date.value;
        dateInput.dispatchEvent(new Event('input'));
      }
    } else handlers.entry(key);
  });
  function examCards(c) {
    const files = uploadRows(c);
    return `<div class="v-exams">${Object.entries(exams)
      .map(([kind, [cn, en, art]]) => {
        const count = files.filter((f) =>
          kind === 'mri' ? uploadMriKinds.includes(f.kind) : f.kind === kind,
        ).length;
        const alt = kind === 'clinical' ? 'Clinical notes' : en;
        const info =
          !!c.draft[kind] ||
          state.imaging.assets.some(
            (a) =>
              a.patientId === c.patient.id &&
              a.visitId === c.visit.id &&
              (kind === 'mri' ? uploadMriKinds.includes(a.kind) : a.kind === kind) &&
              a.summary,
          );
        const editTitle = info
          ? t('补充文字', staff() ? 'Add text' : 'Edit notes')
          : t('写文字', 'Add text');
        return `<article class="v-exam v-box bg-${{ clinical: 'butter', eeg: 'sky', mri: 'mint', pet: 'lilac' }[kind]}">
        <header>${pic(art)}<h2>${pair(cn, alt)}</h2></header>
        ${btn('camera', t('选照片或文件', 'Choose file'), `${action('upload', kind)} aria-label="${h(t(`${nameOf(kind)} 选照片或文件`, `${alt} · Choose file`))}"`, 'solid')}
        ${btn('edit', editTitle, `${action('entry', kind)} aria-label="${h(t(`${nameOf(kind)} ${editTitle}`, `${alt} · ${editTitle}`))}"`, 'plain')}
        ${staff() ? (count || info ? `<p class="v-muted">${[count ? t(`${count} 份登记`, `${count} listed`) : '', info ? t('已有文字', 'Text saved') : ''].filter(Boolean).join(' · ')}</p>` : '') : briefButton(c, kind, count)}
      </article>`;
      })
      .join('')}${staff() ? '' : scaleCards(c, files)}</div>`;
  }
  function scaleCards(c, files) {
    return ['CRS-R', 'SECONDs']
      .map((type, i) => {
        const count = files.filter((f) => f.kind === type).length;
        const art = i
          ? '<rect x="15" y="12" width="70" height="82" rx="8" fill="#ffb88a"/><rect x="22" y="19" width="56" height="68" rx="4" fill="white" stroke="none"/><rect x="34" y="6" width="32" height="18" rx="5" fill="#ffe39b"/><path d="M29 38h19m-19 17h19m-19 17h19"/>' +
            [32, 49, 66]
              .map(
                (y) =>
                  `<rect x="57" y="${y}" width="13" height="12" rx="2" fill="#ffe0ad" stroke-width="2.7"/>`,
              )
              .join('')
          : '<rect x="15" y="12" width="70" height="82" rx="8" fill="#9bdfce"/><rect x="22" y="19" width="56" height="68" rx="4" fill="white" stroke="none"/><rect x="34" y="6" width="32" height="18" rx="5" fill="#ffe39b"/>' +
            [37, 54, 71]
              .map(
                (y) =>
                  `<path transform="translate(29 ${y})" d="M0 0l4 5 9-10" stroke="#268c70"/><path d="M50 ${y}h18"/>`,
              )
              .join('');
        return `<article class="v-exam v-box bg-${i ? 'peach' : 'aqua'}">
        <header><svg class="scale-art" viewBox="0 0 100 100" stroke="#194d50" stroke-width="3.7" fill="none" stroke-linecap="round" stroke-linejoin="round" aria-hidden="true">${art}</svg><h2 class="v-pair"><strong>${type}</strong><span>${t('评估量表', 'Rating scale')}</span></h2></header>
        ${btn('camera', t('选照片或文件', 'Choose file'), `${action('upload', type)} aria-label="${type} ${t('选照片或文件', 'Choose file')}"`, 'solid')}
        ${btn('edit', t('录入评分', 'Enter scores'), `${action('scale', type)} aria-label="${type} ${t('录入评分', 'Enter scores')}"`, 'plain')}
        ${briefButton(c, type, count)}
      </article>`;
      })
      .join('');
  }
  function registry(c) {
    const files = uploadRows(c).slice().reverse();
    return files.length
      ? more(
          t(`已选的文件（${files.length}）`, `Listed files (${files.length})`),
          `${hint(t('请按原报告填写检查结论或评分，助手会据此更新报告。', 'Enter the written findings or scores to update your report.'))}${files
            .map(
              (
                f,
              ) => `<article class="v-line"><div class="v-between"><b>${h(f.name)}</b>${tag(t('已记录文件信息', 'Details saved'))}</div>
        <p>${h(nameOf(f.mriTypeLabel ? 'unknown' : f.kind))} · ${h(f.date)} · ${uploadFileSize(f.size)}</p>
        <p class="v-muted">${h(label(f.level))} · ${h(label(f.source))}</p></article>`,
            )
            .join('')}`,
          true,
          'camera',
        )
      : '';
  }
  function assessments(c) {
    const a = (staff() ? c.assessments : state.assessments.filter((r) => r.patientId === c.patient.id))
      .slice()
      .sort(compareAssessments)
      .reverse();
    if (!staff())
      return a.length
        ? more(
            t('历次评估（所有日期）', 'Assessments across all dates'),
            a
              .map(
                (r) =>
                  `<div class="v-line v-between"><span>${h(assessmentWhen(r))} · ${h(r.type)}</span>${btn('file', t('查看评分', 'View scores'), action('scale-detail', r.id))}</div>`,
              )
              .join(''),
            true,
            'notes',
          )
        : '';
    return more(
      t('已有评估表 · CRS-R / SECONDs', 'Assessment scores · CRS-R / SECONDs'),
      `<p>${staff() ? t('选择要登记的评估。', 'Choose an assessment.') : t('照着专业报告填写。没有报告可以跳过。', 'Copy a professional report. Skip if you don’t have one.')}</p>
      <div class="v-row">${['CRS-R', 'SECONDs'].map((type) => btn('plus', type, action('scale', type), 'soft')).join('')}</div>
      ${a.map((r) => `<div class="v-line v-between"><span>${h(r.type)} · ${h(assessmentWhen(r))}</span>${btn('file', r.reviewed ? t('已核对', 'Reviewed') : t('待核对', 'To check'), action('scale-detail', r.id))}</div>`).join('')}`,
      false,
      'notes',
    );
  }
  function familyRecords() {
    const c = familyContext();
    return `${intro('my-info', 'camera', btn('chat', t('看不懂？问助手', 'Not sure? Ask the assistant'), action('record-guide'), 'soft'))}${visits(c)}
      <section class="record-guide">
        <h2>${pic('report')}${t('助手会根据您填写的资料，为您的家人生成专项报告。', 'The assistant creates a report for your family member using the details you enter.')}</h2>
        <div>
          <p>${icon('file', 19)}<span><b>${t('看懂检查结果', 'Review findings')}</b>${t('填写检查结论，查看报告要点和复诊时可以问的问题。', 'Enter findings to see each report and questions for your next visit.')}</span></p>
          <p>${icon('notes', 19)}<span><b>${t('跟踪恢复变化', 'Track changes')}</b>${t('录入历次评分，看看听觉、视觉、运动等表现的变化。', 'Enter scores by date to compare responses in hearing, vision and movement over time.')}</span></p>
        </div>
      </section>
      ${examCards(c)}
      ${registry(c)}${assessments(c)}`;
  }
  register('my-info', familyRecords);
  handlers.upload = (kind) => {
    if (!Object.hasOwn(exams, kind) && !['CRS-R', 'SECONDs'].includes(kind)) return;
    const c = ctx(),
      isStaff = staff();
    const levels = isStaff
      ? ['已有专业报告', '原始采集', '派生结果']
      : ['已有专业报告', '报告照片或截图'];
    const source = isStaff ? '工作人员登记' : '患者 / 家属提供';
    const accept =
      '.pdf,.doc,.docx,.txt,.jpg,.jpeg,.png,.tif,.tiff,.webp,.heic,.heif' +
      (isStaff
        ? ',.csv,.xls,.xlsx,.json,.dcm,.dicom,.nii,.gz,.edf,.bdf,.set,.fdt,.vhdr,.vmrk,.eeg,.mat,.zip,.7z,.rar'
        : '');
    const testDate = field(
      ['CRS-R', 'SECONDs'].includes(kind)
        ? t('评估日期', 'Assessment date')
        : kind === 'clinical'
          ? t('资料日期', 'Record date')
          : t('检查日期', 'Test date'),
      date('date', c.visit.date),
    );
    const typeField = field(
      t('文件内容', 'File type'),
      `<select name="level">${options(levels)}</select>`,
    );
    const sourceField = field(
      t('来源', 'Source'),
      input('source', label(source), 'required maxlength="150" pattern=".*\\S.*"'),
    );
    modal(
      nameOf(kind),
      `<form class="v-stack" id="multimodal-upload-form" data-patient="${h(c.patient.id)}" data-visit="${h(c.visit.id)}">
      <p class="v-context">${icon('person', 18)}${h(staff() ? ui.patientOption(c.patient.id) : ui.displayName())} · ${h(c.visit.date)}</p><input type="hidden" name="modality" value="${kind}">
      ${kind === 'mri' ? sequence() : ''}
      <label class="v-pick"><input id="multimodal-file-picker" type="file" name="files" multiple required accept="${accept}" aria-label="${t('选择文件', 'Choose files')}"><span>${pic('camera')}<b>${t('点这里选文件', 'Choose files')}</b><small>${isStaff ? t('报告、影像、脑电或压缩包', 'Reports, scans, EEG or archives') : t('照片、PDF 或文档', 'Photos, PDFs or documents')}</small></span></label>
      <div id="upload-selected-files" class="v-chosen" role="status" aria-live="polite"></div>
      ${isStaff ? `<div class="v-two">${testDate}${typeField}</div>${sourceField}` : testDate + typeField + input('source', source, 'type="hidden"')}
      ${tick('confirmed', isStaff ? t('已核对患者、日期和授权', 'I checked the patient, date and permission.') : t('我已核对姓名和日期，并有权提供这份资料。', 'I checked the name and date and have permission to share this record.'))}
      ${hint(t('请遮住身份证号和联系方式。这里只保存文件信息，不会发送原件。', 'Cover ID numbers and contact details. Only file details are saved. The original stays with you.'))}</form>`,
      'multimodal-upload-form',
      isStaff
        ? t('保存文件信息', 'Save file details')
        : ['CRS-R', 'SECONDs'].includes(kind)
          ? t('下一步，录入评分', 'Next: enter scores')
          : t('下一步，填写结果', 'Next: add findings'),
      '',
      'save',
    );
  };
  document.addEventListener('change', (e) => {
    if (e.target.id !== 'multimodal-file-picker') return;
    const files = Array.from(e.target.files);
    const box = document.getElementById('upload-selected-files');
    const picker = e.target.closest('.v-pick');
    picker?.classList.toggle('v-picked', files.length > 0);
    if (picker)
      picker.querySelector('b').textContent = files.length
        ? t('重新选择', 'Choose again')
        : t('点这里选文件', 'Choose files');
    if (box)
      box.innerHTML = files
        .map((f) => `<p>${icon('file', 17)} ${h(f.name)} · ${uploadFileSize(f.size)}</p>`)
        .join('');
  });
  document.addEventListener(
    'invalid',
    (e) => {
      if (!e.target.closest('#multimodal-upload-form')) return;
      const details = e.target.closest('details');
      if (details) details.open = true;
      if (e.target.type === 'file') error(t('请先选择文件。', 'Choose a file first.'), e.target);
    },
    true,
  );
  // Normalize auto-filled provenance so switching language never creates duplicate files.
  document.addEventListener(
    'submit',
    (e) => {
      const f = e.target;
      if (f.id !== 'multimodal-upload-form') return;
      const key = staff() ? '工作人员登记' : '患者 / 家属提供';
      if (f.elements.source.value === label(key)) f.elements.source.value = key;
      const inputEl = f.elements.files;
      if (
        !staff() &&
        Array.from(inputEl.files).some(
          (file) => !/\.(pdf|docx?|txt|jpe?g|png|tiff?|webp|heic|heif)$/i.test(file.name),
        )
      ) {
        e.preventDefault();
        e.stopImmediatePropagation();
        error(
          t('请选择报告照片、PDF 或文字文档。', 'Choose a photo, a PDF or a text document.'),
          inputEl,
        );
      }
    },
    true,
  );
  const drafts = new Map();
  const entryKey = (c, k) => `${state.portal.mode}:${c.patient.id}:${c.visit.id}:${k}`;
  handlers.entry = (kind) => {
    if (!Object.hasOwn(exams, kind)) return;
    const c = ctx(),
      s = staff(),
      k = entryKey(c, kind);
    const saved =
      s &&
      state.professionalDrafts.find(
        (r) =>
          r.patientId === c.patient.id &&
          r.visitId === c.visit.id &&
          (kind === 'mri' ? uploadMriKinds.includes(r.kind) : r.kind === kind),
      );
    const draft = drafts.get(k) || saved || {};
    const source = s ? '' : '家属提供';
    const title = kind === 'clinical' ? t('说说近况', 'Add a health note') : nameOf(kind);
    modal(
      title,
      `<form id="v-entry" class="v-stack" data-ui-form="entry" data-key="${h(k)}" data-kind="${kind}">
      ${contextLine(c)}
      ${s && kind === 'mri' ? sequence('mriKind', draft.mriKind || draft.kind || '') : ''}
      ${field(
        kind === 'clinical'
          ? t('写下你知道的情况', 'What do you know?')
          : t('报告上写了什么？', 'What does the report say?'),
        area(
          'summary',
          draft.summary ?? (s ? '' : c.draft[kind]),
          kind === 'clinical'
            ? t('例如，住院时间或最近的变化', 'For example, when care started or a recent change')
            : t('抄写或粘贴原报告文字', 'Copy or paste the findings'),
          'required maxlength="5000"',
        ),
      )}
      ${s ? field(t('资料日期', 'Record date'), date('date', draft.date || c.visit.date)) : ''}
      ${s ? field(t('谁提供的？', 'Source'), input('source', s ? draft.source || '' : label(draft.source ?? source), `required maxlength="150" placeholder="${t('例如，出院记录', 'For example, discharge notes')}"`)) : ''}
      ${s ? tick('confirmed', t('已核对患者、资料日期和使用授权', 'Patient, date and permission checked')) : ''}
      <div class="v-muted" role="status" id="v-draft-status"></div></form>`,
      'v-entry',
      t('保存并看报告', 'Save and view report'),
      '',
      'save',
    );
  };
  document.addEventListener('input', (e) => {
    const f = e.target.closest('#v-entry');
    if (!f) return;
    const values = Object.fromEntries(new FormData(f));
    const c = ctx(),
      kind = f.dataset.kind;
    if (f.dataset.key !== entryKey(c, kind)) return;
    drafts.set(f.dataset.key, values);
    if (!staff()) {
      state.visualFamilyDrafts ||= {};
      const source = '家属提供';
      const draft = { summary: values.summary, source };
      drafts.set(f.dataset.key, draft);
      state.visualFamilyDrafts[f.dataset.key] = draft;
      legacyHooks.save();
    } else {
      const draft = {
        patientId: c.patient.id,
        visitId: c.visit.id,
        kind: kind === 'mri' ? values.mriKind || 'mri' : kind,
        mriKind: values.mriKind || '',
        date: values.date,
        source: values.source,
        summary: values.summary,
      };
      state.visualStaffDrafts ||= {};
      state.visualStaffDrafts[f.dataset.key] = draft;
      legacyHooks.save();
    }
    document.getElementById('v-draft-status').textContent = t(
      '草稿已存，尚未写入报告。',
      'Draft saved locally. Report unchanged.',
    );
  });
  for (const [k, v] of Object.entries(state.visualFamilyDrafts || {})) drafts.set(k, v);
  for (const [k, v] of Object.entries(state.visualStaffDrafts || {})) drafts.set(k, v);
  forms.entry = (f, v, d) => {
    const c = ctx(),
      kind = f.dataset.kind,
      s = staff();
    if (f.dataset.key !== entryKey(c, kind)) return;
    if (!v('summary') || (s && !v('source'))) {
      error(t('请写下内容和来源。', 'Add a note and its source.'));
      return;
    }
    let result;
    if (s) {
      const mk = v('mriKind');
      const actual = kind === 'mri' ? (mk === 'unknown' ? 'other' : mk) : kind;
      if (!d.has('confirmed') || !Object.hasOwn(imagingKinds, actual)) return;
      result = saveProfessionalInformation({
        kind: actual,
        source: v('source'),
        date: v('date'),
        confirmed: true,
        summary: mk === 'unknown' ? `[MRI ?] ${v('summary')}` : v('summary'),
      });
      if (state.visualStaffDrafts) delete state.visualStaffDrafts[f.dataset.key];
    } else {
      const draft = { ...c.draft, [kind]: v('summary') };
      if (c.draft[kind] !== draft[kind])
        draft.sourcesByKind = { ...draft.sourcesByKind, [kind]: '家属提供' };
      storeInformationDraft(draft);
      result = legacyHooks.getInformationReport(c.patient.id, c.visit.id, draft);
      if (result && !result.reused)
        addCompanionMessage(c.patient.id, 'assistant', '已收到资料，综合报告已更新。', {
          intent: 'intake',
          visitId: c.visit.id,
          reportId: result.report.id,
          actions: ['report', 'info'],
        });
    }
    if (!result) {
      error(t('请核对日期、来源和内容。', 'Check the date, source and text.'));
      return;
    }
    if (!s && state.visualFamilyDrafts) delete state.visualFamilyDrafts[f.dataset.key];
    drafts.delete(f.dataset.key);
    legacyHooks.save();
    if (s && currentRoute() === 'work-records') {
      dialog.close();
      legacyHooks.render();
      legacyHooks.toast(t('资料已保存，综合报告已更新', 'Records saved and report updated'));
      return;
    }
    show(s ? 'work-reports' : 'my-info');
    if (!s) openBrief(kind);
    legacyHooks.toast(
      result.reused
        ? t('内容相同，已打开原报告', 'Unchanged. Opened the existing report.')
        : t('专项报告和综合报告已更新', 'Individual and combined reports updated.'),
    );
  };
  Object.assign(ui, { examCards, assessments, registry, nameOf, contextLine });
}
export { registerRecords };
