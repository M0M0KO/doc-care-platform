import { dialog } from '../../core/dom.js';
import { legacyHooks } from '../../core/hooks.js';
import { newCareId, companionNow } from '../../core/records.js';
import { state, selection } from '../../data/store.js';
import { patientPlans, patientDailyRecords } from '../../legacy/companion.js';
import { careJourney } from '../../legacy/journey.js';

function registerShared(ui) {
  const {
    h,
    t,
    staff,
    ctx,
    handlers,
    forms,
    icon,
    action,
    btn,
    tag,
    opt,
    field,
    input,
    area,
    date,
    tick,
    modal,
    choice,
    more,
    hint,
  } = ui;
  // Translate known UI codes only. Never replace words inside a submitted description.
  const words = {
    家属提供: 'Family',
    '患者 / 家属提供': 'Patient / family',
    工作人员登记: 'Staff',
    '初次登记 / 评估': 'First visit',
    '家属提供（演示）': 'Family (demo)',
    家属日常观察: 'Family observation',
    '患者 / 家属提供（演示）': 'Patient / family (demo)',
    '工作人员登记（演示）': 'Staff (demo)',
    临床与照护信息: 'Health and care',
    家属日常照护记录: 'Daily note',
    家属观察记录: 'Observation',
    临床信息: 'Clinical notes',
    本次输入: 'Entered text',
    来源待补: 'Source not provided',
    EEG资料描述: 'EEG',
    MRI资料描述: 'MRI',
    PET资料描述: 'PET',
    原始采集: 'Raw recording',
    派生结果: 'Processed result',
    报告照片或截图: 'Report photo',
    已有专业报告: 'Report',
    已有专业报告转录: 'Copied from a report',
    专业人员直接施测: 'Assessed by a professional',
    待处理: 'Pending',
    待工作人员处理: 'Waiting for staff',
    已联系: 'Contacted',
    '待寄回 / 待补资料': 'Waiting for return or records',
    '已收到 / 处理中': 'In progress',
    '已发出 / 待确认': 'Awaiting confirmation',
    已完成: 'Completed',
    照护助手转人工: 'Help request',
    演示临床数据库: 'Demo database',
    '设备检修 / 寄回更换': 'Device service',
    居家照护: 'Home care',
    机构照护: 'Care facility',
    '住院 / 转院': 'Hospital or transfer',
    '其他 / 待核实': 'Other or unknown',
    男: 'Male',
    女: 'Female',
    '合作医院 A': 'Hospital A',
    '合作医院 B': 'Hospital B',
    家属登记: 'Family',
    未核实: 'Not checked',
    待核实: 'To check',
    待专业评估: 'Awaiting assessment',
    尚未随访: 'No call yet',
    '家属补充，待核对': 'Reported by family · To check',
    家属端主动报告: 'Reported by family',
    家属填报: 'Family',
    未接通: 'No answer',
    家属报告死亡: 'Death reported by family',
    '已联系，患者存活': 'Confirmed alive',
    '暂时摘下 / 洗浴 / 充电': 'Temporary removal or charging',
    '设备故障 / 待更换': 'Watch fault',
    住院或转院: 'Hospital or transfer',
    完成演示档案登记与资料授权记录: 'Demo file created with sample permission',
    眼睛睁开过: 'Opened eyes',
    手有动作: 'Moved a hand',
    有声音后动了: 'Moved after a sound',
    手动过: 'Moved a hand',
    听到声音后有动作: 'Moved after a sound',
    没看到新变化: 'No change seen',
    我想问照护问题: 'I have a care question',
    手表需要帮助: 'I need help with the watch',
    请帮我看报告: 'Please help with a report',
    希望工作人员联系我: 'Please contact me',
    测量了体温: 'Temperature measured',
    请帮我确认检查类型: 'Help me identify this test',
    初次登记: 'First visit',
    复诊: 'Return visit',
    出院交接: 'Discharge',
    登记记录: 'New visit',
    演示数据: 'Demo',
  };
  const label = (code) => {
    const known = Object.hasOwn(words, code);
    if (!known) return code;
    return t(
      code
        .replace('（演示）', '')
        .replace('演示临床数据库', '临床数据库')
        .replace('演示档案', '档案')
        .replace('演示数据', '手动记录'),
      words[code]
        .replace(' (demo)', '')
        .replace('Demo database', 'Clinical database')
        .replace('Demo file created with sample permission', 'File and permission recorded')
        .replace(/^Demo$/, 'Manual entry'),
    );
  };
  const options = (labels, current = '') =>
    labels.map((text) => opt(text, label(text), current)).join('');
  const stageNames = {
    unknown: ['选择照护地点', 'Care location', 'mark'],
    inpatient: ['住院中', 'In hospital', 'inpatient'],
    discharge: ['准备出院', 'Going home', 'discharge'],
    home: ['在家', 'At home', 'homecare'],
    transfer: ['转院或机构', 'Other facility', 'staff'],
  };
  function stageTitle(id) {
    const [cn, en] = stageNames[id] || stageNames.unknown;
    return t(cn, en);
  }
  function stageButton(patientId) {
    const j = careJourney(patientId);
    return `<button type="button" class="v-stage" ${action('journey', patientId)}>${icon('mark', 19)}${h(stageTitle(j.stage))}${icon('edit', 16)}</button>`;
  }
  handlers.journey = (id) => {
    const c = ctx(),
      isStaff = staff();
    if (c.patient.id !== id) return;
    const j = careJourney(id);
    modal(
      isStaff
        ? t('出院交接', 'Care handover')
        : t('您的家人现在在哪里接受照护？', 'Where is your family member receiving care?'),
      `
      <form class="v-stack" id="ux-journey-form" data-patient="${h(id)}" data-role="${state.portal.mode}">
        ${isStaff ? `<p class="v-muted">${h(id)}</p>` : ''}
        <div class="v-choices v-four">${Object.entries(stageNames)
          .slice(1)
          .map(([value, [cn, en, art]]) =>
            choice('stage', value, art, t(cn, en), j.stage === value ? 'checked' : ''),
          )
          .join('')}</div>
        <label class="v-tick"><input type="radio" name="stage" value="unknown" ${j.stage === 'unknown' ? 'checked' : ''}>${t('还不确定', 'Not sure yet')}</label>
        ${
          isStaff
            ? `<fieldset><legend>${t('已经确认了哪些事？', 'What has been checked?')}</legend>
          ${[
            ['plan', '已交付照护计划', 'Care plan shared'],
            ['device', '已讲清手表使用和充电', 'Watch and charging explained'],
            ['training', '家属已试过一次', 'Family tried it once'],
            ['followup', '已安排随访和联系人', 'Follow-up and contact arranged'],
          ]
            .map(([k, cn, en]) => tick(k, t(cn, en), j.checklist?.[k] ? 'checked' : ''))
            .join('')}</fieldset>
          ${field(t('交接联系人（选填）', 'Team contact (optional)'), input('contact', j.contact, 'maxlength="150"'))}
          ${field(t('登记人', 'Recorded by'), input('operator', '', 'required maxlength="80" pattern=".*\\S.*"'))}`
            : `${hint(t('不确定的话，可以先选“还不确定”，以后再改。', 'You can choose “Not sure yet” and change it later.'))}${j.contact ? `<p>${t('交接联系人', 'Contact')} · ${h(j.contact)}</p>` : ''}`
        }
        ${field(t('补充说明（选填）', 'Notes (optional)'), area('notes', j.notes, '', 'maxlength="1000"'))}
      </form>`,
      'ux-journey-form',
      t('保存', 'Save'),
    );
  };
  function visits(c, patientPick = false, inFile = false) {
    const patientId = c.patient.id;
    return `<div class="v-visit">
      ${
        staff() && patientPick
          ? field(
              t('患者', 'Patient'),
              `<select aria-label="${t('患者', 'Patient')}" id="professional-patient">${state.patients
                .filter((p) => !p.archivedAt || ui.admin())
                .map((p) =>
                  opt(
                    p.id,
                    ui.patientOption(p.id) + (p.archivedAt ? ui.t('（已归档）', ' (archived)') : ''),
                    patientId,
                  ),
                )
                .join('')}</select>`,
            )
          : inFile
            ? ''
            : `<span class="v-id">${icon('person', 19)}${h(staff() ? patientId : ui.displayName())}</span>`
      }
      ${field(
        t('资料日期', 'Visit'),
        `<select aria-label="${t('资料日期', 'Visit')}" id="${staff() ? 'professional-visit' : 'ux-family-visit'}">${state.imaging.visits
          .filter((v) => v.patientId === patientId)
          .map((v) => opt(v.id, `${v.date} · ${label(v.label)}`, c.visit.id))
          .join('')}</select>`,
      )}
      ${btn('plus', t('添加另一天的资料', 'Add records for another day'), action('visit'), 'soft')}</div>`;
  }
  handlers.visit = () => {
    const c = ctx();
    modal(
      t('添加另一天的资料', 'Add records for another day'),
      `<form class="v-stack" id="v-visit" data-ui-form="visit" data-id="${h(c.patient.id)}">
      ${field(t('资料是哪一天的？', 'What date is on the record?'), date())}
      ${field(t('名称（选填）', 'Name (optional)'), input('label', '', 'maxlength="100"'))}
      ${hint(t('选好日期后，就可以添加当天的病历、检查结果或评估表。', 'Choose a date to add notes, test results or assessments for that day.'))}</form>`,
      'v-visit',
      t('使用这个日期', 'Use this date'),
    );
  };
  forms.visit = (f, val) => {
    const c = ctx(),
      when = val('date'),
      name = val('label') || '登记记录';
    if (c.patient.id !== f.dataset.id || !when) return;
    let visit = state.imaging.visits.find(
      (v) => v.patientId === c.patient.id && v.date === when && v.label === name,
    );
    if (!visit) {
      visit = {
        id: newCareId('VISIT', state.imaging.visits),
        patientId: c.patient.id,
        date: when,
        label: name,
      };
      state.imaging.visits.push(visit);
    }
    (staff() ? state.staffWorkspace : state.portal).visitId = visit.id;
    selection.imagingVisitId = visit.id;
    legacyHooks.save();
    dialog.close();
    legacyHooks.render();
    legacyHooks.toast(t('已切换日期', 'Visit selected'));
  };
  function plans(pid) {
    const plans = patientPlans(pid);
    if (!plans.length) return '';
    return `<section class="v-box v-stack"><div class="v-between"><h2>${icon('calendar')}${t('今日照护计划', 'Today’s care plan')}</h2>${tag(`${plans.filter((p) => p.completed).length} / ${plans.length}`)}</div>
      ${plans
        .map(
          (
            p,
          ) => `<div class="v-between v-line"><div><b>${h(p.time)} · ${h(p.title)}</b><p class="v-muted">${h(p.source)} · ${h(p.operator)}</p></div>
        ${p.completed ? tag(t('已记完成', 'Done')) : btn('check', t('已完成', 'Mark done'), action('done', p.id), 'soft')}</div>`,
        )
        .join('')}</section>`;
  }
  handlers.done = (id) => {
    const p = patientPlans(ctx().patient.id).find((p) => p.id === id);
    if (!p || p.completed) return;
    modal(
      t('已完成这项照护吗？', 'Is this task done?'),
      `<p>${h(p.time)} · ${h(p.title)}</p><form id="v-done" data-ui-form="planDone" data-id="${h(id)}"></form>`,
      'v-done',
      t('确认完成', 'Confirm'),
    );
  };
  forms.planDone = (f) => {
    const p = patientPlans(ctx().patient.id).find((p) => p.id === f.dataset.id);
    if (!p || p.completed) return;
    p.completed = true;
    p.completedAt = companionNow();
    p.completionSource = staff() ? '工作人员记录完成' : '家属记录完成';
    legacyHooks.save();
    dialog.close();
    legacyHooks.render();
    legacyHooks.toast(t('已记完成', 'Marked as done'));
  };
  function noteText(r) {
    const fixed = r.selections?.length ? r.selections.map(label).join(t('、', ', ')) : '';
    return r.selections ? [fixed, r.detail].filter(Boolean).join(' · ') : r.observation;
  }
  function recent(pid) {
    const rows = patientDailyRecords(pid).slice().reverse();
    return rows.length
      ? more(
          t(`照护记录（${rows.length}）`, `Daily notes (${rows.length})`),
          rows
            .map(
              (r) =>
                `<section class="v-line"><b>${h(r.date)}</b> · ${h(label(r.source))}<p>${h(noteText(r))}${r.temperature !== null ? ` · ${t('手测体温', 'Manual temperature')} ${h(r.temperature)} °C` : ''}</p></section>`,
            )
            .join(''),
          false,
          'edit',
        )
      : '';
  }
  const toasts = {
    已保存: 'Saved',
    演示接入记录已保存: 'Demo settings saved',
    演示记录已导出: 'Demo data exported',
    '阶段信息已保存，既有资料继续保留': 'Care location saved. Records kept.',
    已记录完成: 'Marked as done',
    请填写登记人员: 'Enter the name of the recorder.',
    随访记录已保存: 'Call saved',
    演示记录已保存: 'Demo entry saved',
    承接人员已保存: 'Assignment saved',
    '反馈已提交，等待工作人员联系': 'Reply saved',
    '量表已保存，等待专业核对': 'Assessment saved for review',
    已登记服务诉求: 'Help request saved',
    所选文件已有相同本地登记: 'This file is already listed',
    '浏览器存储不可用，本次修改仅在当前页面保留':
      'Browser storage is unavailable. Changes only last on this page.',
    '请核对当前患者、时间点、资料模态及MRI类型': 'Check the patient, visit, test and MRI type.',
    请核对死亡事件日期与来源证据后勾选确认: 'Check the evidence and dates before confirming.',
    核实日期需晚于或等于事件日期: 'The check date cannot precede the event.',
    已核实的死亡记录需要通过专门的更正流程处理: 'Use the correction process to amend a verified death.',
    电话升级时长需大于或等于两项提醒时长: 'Call delay must cover both reminder delays.',
    已恢复初始演示: 'Demo reset',
  };
  const oldToast = legacyHooks.toast;
  legacyHooks.toast = (message) => {
    let en = Object.hasOwn(toasts, message) ? toasts[message] : message;
    if (message.startsWith('资料已保存，已更新第')) en = 'Information saved. Summary updated.';
    if (message.startsWith('已登记 DOC-')) en = message.replace('已登记', 'Added');
    if (message.startsWith('已在待办中')) en = message.replace('已在待办中：', 'Already requested · ');
    if (/^已登记\d+份文件/.test(message)) {
      const n = message.match(/\d+/)[0];
      message = '已保存 ' + n + ' 份文件的信息';
      en = 'File details saved (' + n + ')';
    }
    const text = t(
      message
        .replace('所选文件已有相同本地登记', '这份文件已保存')
        .replace('反馈已提交，等待工作人员联系', '反馈已保存')
        .replace('阶段信息已保存，既有资料继续保留', '照护地点已保存')
        .replace(/（演示）|演示/g, ''),
      en.replace('Demo ', '').replace('Records kept.', ''),
    );
    if (dialog.open && dialog.querySelector('#v-error'))
      dialog.querySelector('#v-error').textContent = text;
    else oldToast(text);
  };
  Object.assign(ui, { label, options, stageTitle, stageButton, visits, plans, recent, noteText });
}
export { registerShared };
