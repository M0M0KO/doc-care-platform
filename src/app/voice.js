import { titles } from '../config/routes.js';
import { currentRoute } from '../core/navigation.js';
import { icon } from '../ui/illustrations.js';

function createVoice({ t, h, modal, hint, btn, go, home }) {
  const guides = {
    'care-home': [
      '点本子，记变化。点手机，传资料。点放大镜，看报告。点手表，看佩戴。点对话框，问助手。点电话，联系工作人员。',
      'Tap the notebook for a note. The phone camera adds records. The chart opens your report. The watch shows wear time. The chat icon opens the assistant. The phone is for help.',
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
      '请留下您的问题，工作人员收到后会按顺序给您打电话。紧急情况请立即联系医护人员或当地急救服务。',
      'Staff call back in order for non-urgent requests. In an emergency, contact medical staff or local emergency services immediately.',
    ],
    'care-learning': [
      '点你想了解的图片。可以查看照护计划，或请工作人员解答。',
      'Choose a topic to see the care plan or ask staff.',
    ],
    'work-settings': [
      '点手表设置提醒，点日历记录佩戴情况。点文件夹查看分析工具。',
      'Choose the watch for reminders, or the calendar for a wear log.',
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
      '核对患者和日期。选择检查，填入已有资料后保存。',
      'Check the patient and date. Choose a test and save the existing findings.',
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
      ...(guides[currentRoute()] || [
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
