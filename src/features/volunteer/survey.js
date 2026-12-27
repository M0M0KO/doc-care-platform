// Stable codes keep the original answers independent of the interface language.
const questions = {
  contact: {
    label: ['接听人', 'Who answered'],
    options: [
      ['family', '家属', 'Family member'],
      ['carer', '照护人员', 'Caregiver'],
      ['patient', '患者本人', 'Patient'],
    ],
  },
  careSetting: {
    label: ['目前在哪里接受照护', 'Current care setting'],
    options: [
      ['home', '家中', 'Home'],
      ['hospital', '医院', 'Hospital'],
      ['facility', '康复或照护机构', 'Rehabilitation or care facility'],
    ],
  },
  change: {
    label: ['接听人描述的近期变化', 'Recent changes reported by the caller'],
    options: [
      ['same', '没有明显变化', 'No clear change'],
      ['better', '比之前好', 'Better than before'],
      ['worse', '比之前差', 'Worse than before'],
      ['varies', '有波动', 'Fluctuating'],
    ],
  },
  support: {
    label: ['主要需求', 'Main request'],
    options: [
      ['none', '暂无需求', 'None at present'],
      ['care', '照护咨询', 'Care question'],
      ['report', '报告解读', 'Help with a report'],
      ['watch', '手表使用', 'Watch support'],
      ['staff', '希望工作人员联系', 'Contact from staff'],
    ],
  },
  unreachableReason: {
    label: ['未接通情况', 'Why the call did not connect'],
    options: [
      ['noAnswer', '无人接听', 'No answer'],
      ['busy', '占线', 'Busy line'],
      ['offline', '关机或无法接通', 'Phone off or unavailable'],
      ['invalid', '号码有误', 'Incorrect number'],
      ['declined', '对方拒接', 'Call declined'],
    ],
  },
  callbackReason: {
    label: ['约好回拨的原因', 'Reason for the agreed callback'],
    options: [
      ['busy', '现在不方便', 'Not a convenient time'],
      ['absent', '主要照护人不在', 'Main caregiver unavailable'],
      ['records', '需要准备资料', 'Needs time to prepare records'],
      ['requested', '对方希望稍后再谈', 'Requested another time'],
    ],
  },
};

const fields = {
  contacted: ['contact', 'careSetting', 'change', 'support'],
  unreachable: ['unreachableReason'],
  retry: ['contact', 'callbackReason'],
};
const keysFor = (result) => (Object.hasOwn(fields, result) ? fields[result] : []);
const answers = (key) => [
  ...questions[key].options,
  ['other', '其他', 'Other'],
  ['unknown', '不知道', 'Unknown'],
  ...(key === 'unreachableReason' ? [] : [['notAsked', '未问', 'Not asked']]),
];
const answer = (key, value) => answers(key).find(([code]) => code === value);

// Never infer an answer from a patient file or an unselected field.
export function readSurvey(result, value) {
  const survey = { version: 1 };
  for (const key of keysFor(result)) {
    const v = value(key);
    if (v) survey[key] = v;
  }
  return Object.keys(survey).length > 1 ? survey : undefined;
}
export function validSurvey(result, survey) {
  if (survey === undefined) return true; // Older records and calls documented in notes only.
  if (survey?.version !== 1 || Array.isArray(survey)) return false;
  const keys = Object.keys(survey).filter((key) => key !== 'version');
  return (
    keys.length > 0 && keys.every((key) => keysFor(result).includes(key) && answer(key, survey[key]))
  );
}

function rows(result, survey, t) {
  if (!survey || !validSurvey(result, survey)) return [];
  return keysFor(result)
    .filter((key) => survey[key])
    .map((key) => [t(...questions[key].label), t(...answer(key, survey[key]).slice(1))]);
}

// Corrections are append-only. Summaries use the latest recorded value for each item.
export function latestSurvey(r) {
  const values = validSurvey(r.result, r.survey) ? { ...r.survey } : {};
  for (const update of r.review?.history || []) {
    if (update.status === 'resubmit' && validSurvey(r.result, update.survey))
      Object.assign(values, update.survey);
  }
  return values;
}
export function surveyText(r, t) {
  return rows(r.result, latestSurvey(r), t)
    .map((pair) => pair.join(' · '))
    .join(' / ');
}
export function surveyDetails(r, { t, h }, survey = r.survey) {
  const items = rows(r.result, survey, t);
  return items.length
    ? `<dl class="vol-answers">${items.map(([label, value]) => `<div><dt>${h(label)}</dt><dd>${h(value)}</dd></div>`).join('')}</dl>`
    : '';
}

export function surveyForm({ t, field, opt }, previous) {
  const updating = !!previous;
  const selected = updating ? latestSurvey(previous) : {};
  return `<fieldset class="vol-survey" hidden>
    <legend>${updating ? t('补充或更正随访表', 'Update answers') : t('电话随访表', 'Call questionnaire')}</legend>
    <p>${
      updating
        ? t(
            '只需补充或更正有变化的项目。原始回答会保留。',
            'Change only the answers that need updating. Original answers are kept.',
          )
        : t(
            '按通话内容选择。未确认的项目可以留空，请勿填写姓名或电话。',
            'Use what was said on this call. Leave unconfirmed items blank. Omit names and phone numbers.',
          )
    }</p>
    <div class="vol-questions">${Object.keys(questions)
      .map((key) => {
        const q = questions[key];
        const current = updating && answer(key, selected[key]);
        const prompt = updating
          ? t('不修改', 'No change') + (current ? ' · ' + t(...current.slice(1)) : '')
          : t('请选择', 'Choose');
        const options = [
          opt('', prompt),
          ...answers(key).map(([code, zh, en]) => opt(code, t(zh, en))),
        ].join('');
        return field(t(...q.label), `<select name="${key}" disabled>${options}</select>`);
      })
      .join('')}</div>
    <p class="vol-refer-hint" hidden>${t('如需工作人员回复，请选择「转交家属问题」，只在问题栏填写家属希望转交的内容。', 'For a reply, select “Refer family question” and share only the question the family wants to send.')}</p>
  </fieldset>`;
}

export function showQuestions(form, result) {
  const box = form.querySelector('.vol-survey');
  const keys = keysFor(result === 'transfer' ? 'contacted' : result);
  box.hidden = !keys.length;
  box.querySelector('.vol-refer-hint').hidden = result !== 'contacted' || !!form.dataset.call;
  for (const control of box.querySelectorAll('select')) {
    control.disabled = !keys.includes(control.name);
    control.closest('label').hidden = control.disabled;
  }
}
