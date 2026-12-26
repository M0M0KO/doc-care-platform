import zh from './observe-zh.mp4?inline';
import en from './observe-en.mp4?inline';
import { state } from '../../data/store.js';
import { currentRoute } from '../../core/navigation.js';
import { checklistDays } from '../family/checklist.js';
import { signedReports } from '../agents/releases.js';

export function registerLearning(ui) {
  const { t, h, pic, btn, action, go, modal, handlers, tag } = ui;
  const situations = () => [
    [
      'calendar',
      t('时间和情境', 'Time and context'),
      t('上午 9 点，我坐在床边说话。', 'At 9 am I sat by the bed and talked.'),
    ],
    [
      'eye',
      t('动作和次数', 'Action and count'),
      t('说话时，我看到眼睛向右动了一次。', 'While I spoke, I saw the eyes move to the right once.'),
    ],
    [
      'note',
      t('和平时比较', 'What was different'),
      t(
        '上次没注意到，今天只看到一次，不确定是否与说话有关。',
        'I had not noticed this before. It happened once today. I am unsure if it was related to my voice.',
      ),
    ],
  ];
  const practice = () => [
    [
      t('哪句话更便于工作人员复核？', 'Which note is easier for the team to review?'),
      [
        t('他肯定听懂了。', 'He definitely understood me.'),
        t('说话时，眼睛向右动了一次。', 'The eyes moved right once while I spoke.'),
      ],
      1,
      t(
        '写清当时情境、动作和次数，把原因留给团队判断。',
        'Document context, action and frequency. Let the team interpret them.',
      ),
    ],
    [
      t('没有看清时怎么记？', 'What if you could not see clearly?'),
      [
        t('写下不确定之处。', 'Note what was unclear.'),
        t('按没有反应打分。', 'Score it as no response.'),
      ],
      0,
      t(
        '没看清和没发生应当分开记录，家属无需打分。',
        'Unclear and absent are different. You do not need to score a response.',
      ),
    ],
    [
      t('想请专业人员看一下怎么办？', 'How can you request a review?'),
      [
        t('自己填写正式量表分数。', 'Assign a formal score.'),
        t('在「记一笔」勾选复核。', 'Request a review in Daily note.'),
      ],
      1,
      t(
        '工作人员接手后，可在以前的记录中查看进度和回复。',
        'Track progress and replies in your past notes.',
      ),
    ],
  ];
  ui.observationLesson =
    () => `<section class="v-box v-stack lesson" id="lesson-seconds"><div class="v-between"><h2>${t('SECONDs · 家属观察课堂', 'SECONDs · Observing at home')}</h2>
 ${btn('eye', t('看示范短片 · 24 秒', 'Watch example · 24s'), action('lesson-video'), 'soft')}</div>
 <p>${t('SECONDs 是专业人员使用的行为评估量表。家属可以记录日常看到的睁眼、视线、动作和交流变化，协助团队了解不同时间的表现。', 'SECONDs is a professional behavioral assessment. Families can share changes in eye opening, gaze, movement and communication during everyday care.')}</p>
 <div class="lesson-grid">${situations()
   .map(
     ([art, title, text], i) => `<article>${pic(art)}<b>${i + 1}. ${title}</b><p>${text}</p></article>`,
   )
   .join('')}</div>
 <p class="v-muted">${t('日常观察无需额外刺激，也不用自己打分。正式评估由专业人员完成。', 'Observe during routine care without adding stimulation or assigning scores. The clinical team conducts formal assessments.')}</p>
 <details class="lesson-try"><summary>${t('练一练 · 3 个小情境', 'Practice · 3 situations')}</summary>
 ${practice()
   .map(
     ([q, answers], i) =>
       `<section class="v-line"><b>${i + 1}. ${q}</b><div class="v-row">${answers.map((txt, j) => btn('', txt, action('lesson-try', i + '-' + j) + ' aria-pressed="false"', 'plain')).join('')}</div><p role="status"></p></section>`,
   )
   .join('')}</details>
 <div class="v-row">${btn('edit', t('去记录一次观察', 'Make an observation'), go('care-note'), 'solid')}${btn('phone', t('请工作人员帮忙', 'Ask for help'), go('care-help'), 'plain')}</div></section>`;
  handlers['lesson-try'] = (key, b) => {
    if (currentRoute() !== 'care-learning') return;
    const [i, j] = key.split('-').map(Number),
      q = practice()[i],
      box = b.closest('section');
    if (!q || !box) return;
    for (const x of box.querySelectorAll('button')) x.setAttribute('aria-pressed', String(x === b));
    box.querySelector('[role=status]').textContent =
      (q[2] === j ? t('选对了。', 'Correct. ') : t('再想一想。', 'Try again. ')) + q[3];
  };
  handlers['lesson-video'] = () => {
    if (currentRoute() !== 'care-learning' || ui.staff()) return;
    modal(
      t('从一次观察到一条记录', 'From observation to note'),
      `<video class="observation-film" playsinline controls muted preload="metadata" aria-label="${t('家属记录示范，含字幕，无声', 'A silent example with captions')}" src="${t(zh, en)}"></video><div class="v-stack">${situations()
        .map(([, title, text]) => `<p><b>${title}</b> · ${text}</p>`)
        .join('')}</div>`,
    );
    const film = document.querySelector('.observation-film');
    film.closest('dialog')?.addEventListener('close', () => film.pause(), { once: true });
    film.play().catch(() => {});
  };
  ui.careCoach = ({ patient, visit }) => {
    const day = checklistDays(state, patient)[0];
    const pending = day.rows.filter((x) => !x.done && x.key !== 'observe');
    const recent = state.dailyCareRecords
      .filter((x) => x.patientId === patient.id && x.requestReview)
      .at(-1);
    const last = signedReports(patient, visit.id).at(-1);
    const count = day.rows.length - day.done;
    return `<aside class="v-box v-stack coach" id="daily-coach"><div class="v-between"><h2>${t('今天的照护提示', 'Today’s care guide')}</h2>${tag(count ? t(`清单还剩 ${count} 项`, `${count} open tasks`) : t('今日清单已完成', 'Today’s list is complete'))}</div>
    ${
      pending.length
        ? `<p>${t('待办', 'Open')} · ${h(
            pending
              .slice(0, 2)
              .map((r) => r.title)
              .join(' / '),
          )}</p>`
        : ''
    }
    <p>${day.notes ? t('今天已记录观察。如有新的变化，可以再记一笔。', 'Today’s observations are saved. Add a note if anything changes.') : t('如果日常照护中看到新的动作，记下时间、情境和具体变化。', 'When you notice a new movement, record the time, context and what changed.')}</p>
    ${recent ? `<div><b>${t('最近申请复核的观察', 'Latest review request')} · ${h(recent.date)}</b>${ui.observationProgress(recent)}</div>` : ''}
    ${last ? `<p>${t('本次访视有医生简报', 'A brief is available for this visit')} · ${h(last.at.replace('T', ' '))}</p>` : ''}
    <div class="v-row">${btn('book', t('学做观察', 'Observation lesson'), go('care-learning'), 'soft')}${btn('edit', t('记下变化', 'Record a change'), go('care-note'), 'plain')}${pending.length ? btn('check', t('回到清单', 'Open checklist'), go('care-home'), 'plain') : ''}${last ? btn('file', t('看医生简报', 'Read brief'), go('my-report'), 'plain') : ''}</div></aside>`;
  };
}
