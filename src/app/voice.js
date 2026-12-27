import { titles } from '../config/routes.js';
import { currentPanel, currentRoute } from '../core/navigation.js';
import { icon } from '../ui/illustrations.js';

function createVoice({ t, h, modal, hint, btn, go, home }) {
  const guides = {
    'care-home': [
      '这里可以查看今天的安排和新回复。点今日清单，逐项记录完成情况。点照护历程，回顾之前的变化。',
      'Check today’s plans and new replies. Open Daily checklist to mark tasks done, or Care history to review earlier changes.',
    ],
    'care-home/checklist': [
      '对照今天的安排，完成一项就勾选一项。也可以查看以往的清单。',
      'Mark each item when it is done. You can also review earlier checklists.',
    ],
    'care-home/journey': [
      '这里汇总之前的照护和评估记录。按时间查看最近有哪些变化。',
      'Review care and assessment records over time to see what has changed.',
    ],
    'care-note/notes': [
      '在这里查看之前记下的体温和观察。要记下新的变化，请选择日常记录。',
      'Review previous temperatures and observations. Select New note to record a change.',
    ],
    'my-report/prepare': [
      '复诊前，查看最近的记录和需要补充的资料，记下想问工作人员的问题。',
      'Before a visit, review recent records, missing information and questions for staff.',
    ],
    'my-info': [
      '有评估表可以直接录入评分。拿不准是哪份资料，点问助手。选照片或文件，可以记下文件名和日期。点写文字，填入检查结论，复诊或随访时就能在一份报告里查看。',
      'Copy scores from an assessment or ask the assistant which record to choose. Choose file to list its name and date. Choose Add text to include the findings in your summary for your next visit.',
    ],
    'care-note': [
      '点选看到的变化、写下观察，或填入体温计上的数字。填一项就能保存。',
      'Pick a picture, write a note, or enter the thermometer reading. Any one is enough to save.',
    ],
    'my-report': [
      '点一项查看来源。没有新资料时，会显示上一份报告。',
      'Choose a section to see its sources. The previous report is shown if nothing changed.',
    ],
    'care-assistant': [
      '点图片就能提问。也可以写下问题，再点发送。',
      'Choose a picture to ask a question, or type and press Send.',
    ],
    'care-watch': [
      '查看手表有没有读数。如果有提醒，点一下告诉我们发生了什么。',
      'Check the watch readings. If there is a reminder, tap it to explain what happened.',
    ],
    'care-help': [
      '这里可以查看求助进度和回复。要提出新问题，请点提交求助。紧急情况请立即联系医护人员或当地急救服务。',
      'Check progress and replies here. Select Ask for help for a new question. In an emergency, contact medical staff or local emergency services immediately.',
    ],
    'care-help/request': [
      '请选择需要的帮助，填写问题后提交。可以在消息与回复中查看进度。紧急情况请立即联系医护人员或当地急救服务。',
      'Select the help you need and submit a question. Track it in Messages. In an emergency, contact medical staff or local emergency services immediately.',
    ],
    'care-watch/monitor': [
      '选择日期，查看手表的连续记录和没有读数的时段。',
      'Choose a date to review watch readings and gaps.',
    ],
    'care-learning': [
      '点你想了解的图片。可以查看照护计划，或请工作人员解答。',
      'Choose a topic to see the care plan or ask staff.',
    ],
    'work-calls': [
      '选择要随访的患者，记录通话结果。未接通的任务会继续保留。',
      'Choose a patient and record the call result. Unanswered calls stay open.',
    ],
    'work-requests': [
      '打开家属的问题，填写处理进度和给家属的回复。完成后可在已处理记录里查看。',
      'Open a request to update its status and reply to the family. Completed requests appear in work history.',
    ],
    'work-watch': [
      '请核实未处理的提醒。要查看或管理设备，请选择全部手表。',
      'Review the open alerts. To manage devices, choose All watches.',
    ],
    'work-watch/devices': [
      '选择手表，查看设备和佩戴情况。',
      'Select a watch to check the device and wear status.',
    ],
    'work-watch/monitor': [
      '选择患者和日期，查看连续记录和缺测时段。',
      'Choose a patient and date to review readings and gaps.',
    ],
    'work-history/stats': [
      '选择统计期间，查看完成情况和随访覆盖率。',
      'Choose a period to review completion and follow-up coverage.',
    ],
    'work-calls/calendar': [
      '选择日期，查看当天安排的电话随访。',
      'Choose a day to review scheduled calls.',
    ],
    'work-calls/reviews': [
      '核对志愿者提交的随访记录。需要补充时，请说明原因。',
      'Review volunteer call notes. Explain any missing details when returning a note.',
    ],
    'work-records/collection': [
      '先核对患者和访视，再查看各项资料的采集和质控情况。',
      'Check the patient and visit, then review collection and quality checks.',
    ],
    'work-reports/ask': [
      '先核对患者和发送给模型的摘要，再输入问题。',
      'Check the patient and the summary to be sent before asking a question.',
    ],
    'work-reports/agents': [
      '按访视查看各项报告草稿和已核对的资料。',
      'Review draft reports and checked records for the visit.',
    ],
    'work-records': [
      '选择患者和资料日期，补充检查资料、录入量表或导入已有资料。',
      'Choose a patient and date, then add test results, enter scores or import records.',
    ],
    'work-history': [
      '这里汇总已处理的随访、资料核对和家属求助。可以搜索患者姓名或编号。',
      'Search completed calls, reviews and family requests by name or patient ID.',
    ],
    'work-integrations': [
      '先核对患者和资料日期，再检查已登记的资料是否齐全。',
      'Choose a patient and visit, then check the recorded inputs.',
    ],
    'work-database': [
      '先选患者和日期，再核对要导入的资料。',
      'Check the patient and the date, then review the records.',
    ],
    'work-today': [
      '点电话看随访，点文件夹看待核对的资料，点家人看求助。先处理有优先标记的任务。',
      'Choose calls, checks or family requests. Start with priority tasks.',
    ],
    'work-patients': [
      '输入姓名或患者编号，筛选后打开档案。',
      'Search by name or ID, then open the matching file.',
    ],
    'work-patient': [
      '先看患者编号。再选择联系、交接、补资料或查看报告。',
      'Check the patient ID. Then choose follow-up, handover, records or report.',
    ],
    'work-reports': [
      '选择患者和资料日期，查看综合报告。需要补充资料时，打开资料管理。',
      'Choose a patient and visit to view the report. Open Records to add information.',
    ],
  };
  let reading = null;
  function stopVoice() {
    if (reading && window.speechSynthesis) window.speechSynthesis.cancel();
    reading = null;
    const b = document.querySelector('.v-listen');
    if (b) {
      b.setAttribute('aria-pressed', 'false');
      b.innerHTML = icon('speaker') + `<span>${t('听提示', 'Listen')}</span>`;
    }
  }
  function listen() {
    if (reading) {
      stopVoice();
      return;
    }
    const sentence = t(
      ...(guides[currentRoute() + '/' + currentPanel()] ||
        guides[currentRoute()] || [
          `${t(...(titles[currentRoute()] || ['首页', 'Home']))}。点图选择，点首页返回。`,
          'Choose a picture to begin. Use the top menu to go back.',
        ]),
    );
    const fallback = () => {
      stopVoice();
      modal(
        t('操作提示', 'Quick guide'),
        `${hint(t('此设备暂时无法朗读。', 'Audio is unavailable on this device.'))}<p>${h(sentence)}</p>`,
        '',
        '',
        btn('home', t('回首页', 'Home'), go(home())),
      );
    };
    if (!window.speechSynthesis || !window.SpeechSynthesisUtterance) {
      fallback();
      return;
    }
    // Speak only fixed instructions. Never pass patient details or typed content.
    const synth = window.speechSynthesis,
      say = new SpeechSynthesisUtterance(sentence);
    say.lang = t('zh-CN', 'en-US');
    say.rate = 0.91;
    const voices = synth
      .getVoices()
      .filter((v) => v.lang.toLowerCase().replace('_', '-').startsWith(t('zh', 'en')));
    if (synth.getVoices().length && !voices.length) {
      fallback();
      return;
    }
    say.voice = voices.find((v) => v.localService) || voices[0] || null;
    const b = document.querySelector('.v-listen');
    b.setAttribute('aria-pressed', 'true');
    b.innerHTML = icon('stop') + `<span>${t('停止', 'Stop')}</span>`;
    reading = say;
    say.onend = () => {
      if (reading === say) {
        reading = null;
        stopVoice();
      }
    };
    say.onerror = () => {
      if (reading === say) {
        reading = null;
        fallback();
      }
    };
    try {
      synth.speak(say);
    } catch {
      fallback();
    }
  }
  return { stopVoice, listen };
}
export { createVoice };
