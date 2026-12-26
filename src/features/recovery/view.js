import { state } from '../../data/store.js';
import { currentRoute } from '../../core/navigation.js';
import { dialog } from '../../core/dom.js';
import { eligible, workTime } from '../staff/schedule.js';
import { phases, support, phaseTitle, supportTitle, recoverySummary, saveMilestone } from './model.js';

export function registerRecovery(ui) {
  const { t, h, field, date, area, input, select, opt, tick, btn, tag, more, modal, action, icon } = ui;
  const canEdit = (p) =>
    currentRoute() === 'work-patient' &&
    ui.staff() &&
    ui.signedInStaff() &&
    eligible(p) &&
    ui.ctx().patient.id === p.id;
  const outcome = (r) =>
    [r.date, ui.outcomeName(r.vital), ui.label(r.setting || '')].filter(Boolean).join(' · ');
  ui.recovery = (patient) => {
    const family = !ui.staff();
    if (family && !ui.admin() && (ui.role() !== 'family' || ui.familyId() !== patient.id)) return '';
    const snapshot = recoverySummary(state, patient.id, family);
    if (!snapshot) return '';
    const { milestones, scales, summaries, outcomes } = snapshot;
    if (family && !scales.length && !milestones.length) return '';
    const actions = canEdit(patient)
      ? btn('plus', t('记录阶段结局', 'Add milestone'), action('milestone-new', patient.id), 'solid')
      : '';
    const entries = milestones
      .map((r) => {
        if (family)
          return `<li><b>${h(r.date)} · ${phaseTitle(r.phase, t)}</b><p>${h(r.brief)}</p></li>`;
        const linked = r.outcomeId && outcomes.find((o) => o.id === r.outcomeId && o.verified);
        return `<li><div class="v-between"><b>${h(r.date)} · ${phaseTitle(r.phase, t)}</b>${tag(supportTitle(r.assistance, t), 'quiet')}</div>
       <p>${h(r.note)}</p><small>${t('信息来源', 'Source')} · ${h(r.source)} · ${h(r.by)}</small>
       ${linked ? `<p>${t('已核实结局', 'Verified outcome')} · ${h(outcome(linked))}</p>` : ''}
       ${r.brief ? `<p>${t('家属可见', 'Shared with family')} · ${h(r.brief)}</p>` : ''}</li>`;
      })
      .join('');
    const tracks = ['CRS-R', 'SECONDs']
      .map((type) => {
        const items = scales.filter((a) => a.type === type);
        if (!items.length) return '';
        return more(
          type + ' · ' + t(`${items.length} 次已核对评估`, `${items.length} checked assessments`),
          type === 'CRS-R' ? ui.crsTrend(items) : ui.secondsTrend(items),
          false,
          'chart',
        );
      })
      .join('');
    const counts = [
      t(`${summaries.length} 次访视`, `${summaries.length} visits`),
      t(`${scales.length} 次已核对评估`, `${scales.length} checked assessments`),
    ];
    if (scales.length) counts.unshift(scales[0].date + ' – ' + scales.at(-1).date);
    return `<details class="v-box milestones" id="patient-recovery">
    <summary><strong>${icon('chart')}${t('长期恢复历程', 'Long-term follow-up')}</strong><span class="recovery-mark">${tag(t(`${milestones.length} 条阶段记录`, `${milestones.length} milestones`), 'quiet')}</span></summary>
    <div class="v-stack"><div class="v-between"><span class="v-muted">${h(counts.join(' · '))}</span>${actions}</div>
    ${entries ? `<ol class="recovery-list">${entries}</ol>` : !family ? `<p>${t('可记录各阶段的交流、活动与照护需要。阶段记录不改变患者生存状态。', 'Record communication, movement and support needs at each stage. This does not change vital status.')}</p>` : ''}
    ${tracks}${outcomes.length ? more(t('历次结局核实', 'Outcome checks'), outcomes.map((o) => `<div class="v-line">${h(outcome(o))} · ${h(o.verified ? t('已核实', 'Verified') : t('待核实', 'To verify'))}</div>`).join(''), false, 'time') : ''}
   </div></details>`;
  };
  ui.handlers['milestone-new'] = (id) => {
    const p = state.patients.find((r) => r.id === id);
    if (!canEdit(p)) return;
    const outcomes = recoverySummary(state, id).outcomes.filter((o) => o.verified);
    const now = workTime().slice(0, 10);
    modal(
      t('记录阶段结局', 'Record follow-up milestone'),
      `<form id="milestone-form" data-ui-form="milestone" data-patient="${h(id)}" data-count="${p.milestones?.length || 0}" class="v-stack">
   <b>${h(ui.patientOption(id))}</b><div class="v-two">
    ${field(t('随访阶段', 'Phase'), select('phase', phases))}
    ${field(t('实际随访日期', 'Follow-up date'), date('date', now, 'required max="' + now + '"'))}
    </div>
    ${field(t('日常照护需求', 'Daily support needed'), select('assistance', support))}
    ${field(t('信息来源', 'Information source'), input('source', '', 'required maxlength="140"'))}
    ${field(t('交流、活动和照护变化（团队内部）', 'Communication, movement and care changes (team only)'), area('note', '', '', 'required maxlength="1000"'))}
    ${outcomes.length ? field(t('关联此前已核实的结局（选填）', 'Earlier verified outcome (optional)'), `<select name="outcomeId">${opt('', t('不关联', 'None'))}${outcomes.map((o) => opt(o.id, outcome(o))).join('')}</select>`) : ''}
    ${field(t('给家属的阶段小结（选填，填写后家属可见）', 'Family update (optional, visible to family)'), area('brief', '', '', 'maxlength="500"'))}
    ${tick('confirm', t('已核对来源及给家属的小结。此记录不更改生存状态或量表评分。', 'I checked the source and family update. Vital status and assessments remain unchanged.'))}
    </form>`,
      'milestone-form',
      t('保存阶段记录', 'Save milestone'),
    );
  };
  ui.forms.milestone = (form, val) => {
    const p = state.patients.find((r) => r.id === form.dataset.patient);
    if (!dialog.open || form.id !== 'milestone-form' || !canEdit(p)) return;
    const err = saveMilestone(state, p.id, ui.signedInStaff(), {
      count: Number(form.dataset.count),
      phase: val('phase'),
      date: val('date'),
      assistance: val('assistance'),
      note: val('note'),
      source: val('source'),
      brief: val('brief'),
      outcomeId: val('outcomeId'),
      confirmed: val('confirm') === 'on',
    });
    if (err)
      return ui.error(
        err === 'duplicate'
          ? t('相同的阶段记录已保存。', 'This entry is already saved.')
          : err === 'link'
            ? t('请选择随访当日或此前已核实的结局。', 'Select a check on or before the follow-up date.')
            : err === 'invalid'
              ? t('请核对日期、来源、变化和确认项。', 'Check date, source, changes and confirmation.')
              : t('资料已更新，请重新打开。', 'Record changed. Reopen the form.'),
      );
    ui.commitWork(t('阶段记录已保存', 'Milestone saved'));
    const target = document.getElementById('patient-recovery');
    if (target) {
      target.open = true;
      target.scrollIntoView({ block: 'center' });
    }
  };
}
