// This separate exercise uses the same illustration sheet as the platform.
// No user profile, health data, measurements or analytics are read or saved.
import { rows, grid, order } from './catalog.js';

const root = document.getElementById('trial');
const language = document.getElementById('lang');
let en = false,
  role = '',
  answers = [],
  reading = null;
const t = (cn, english) => (en ? english : cn);
const name = (id) => (id ? rows[id][en ? 3 : 2] : t('不确定', 'Not sure'));
const question = (id) => rows[id][en ? 5 : 4];
const art = (id) => {
  const n = rows[id][0];
  return `<span aria-hidden="true" class="art art-${id}" style="--x:${[1.2, 49.1, 97.8][n % 3]}%;--y:${[1.9, 50, 99][Math.floor(n / 3)]}%"></span>`;
};
const who = (id) => (id === 'staff' ? t('工作人员', 'Staff') : t('患者家属', 'Family'));
const bigIcon = (id) =>
  `<svg aria-hidden="true" width="65" height="65" viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="1.4" stroke-linecap="round" stroke-linejoin="round">${id === 'family' ? '<circle cx="9" cy="8" r="4"/><path d="M2 20a7 7 0 0 1 14 0M16 4a4 4 0 0 1 0 8m2 2q4 1 4 6"/>' : '<rect x="3" y="5" width="18" height="16" rx="3"/><path d="M10 7V3h4v4M6 17a3 3 0 0 1 6 0m3-5h3m-3 4h3"/><circle cx="9" cy="11" r="2"/>'}</svg>`;
const headset =
  '<svg aria-hidden="true" width="21" height="21" viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="2" stroke-linecap="round" stroke-linejoin="round"><path d="M11 3 5 8H2v8h3l6 5zM15 8a6 6 0 0 1 0 8m3-11a10 10 0 0 1 0 14"/></svg>';
function intro() {
  return `<section class="lead"><h1>${t('只看图片，你会点哪里？', 'Which picture would you tap?')}</h1>
      <p>${t('选一个身份。听或读一个小场景，点你第一眼想到的图。看不懂就选“不确定”。', 'Pick a role. Read or listen to each situation. Choose the first picture that comes to mind, or tap “Not sure”.')}</p></section>
      <div class="roles">${['family', 'staff'].map((k) => `<button data-start="${k}">${bigIcon(k)}<b>${who(k)}</b><span lang="${t('en', 'zh-CN')}">${k === 'family' ? t('Family', '患者家属') : t('Staff', '工作人员')}</span><small>${t(`${order[k].length} 个场景`, `${order[k].length} situations`)}</small></button>`).join('')}</div>
      <p class="lead">${t('我们想知道哪些图片容易看懂。最后可以一起看，哪张图让你犹豫了。', 'We’re checking the pictures. At the end, see which ones could be clearer.')}</p>`;
}
function step() {
  const ids = order[role],
    i = answers.length,
    now = ids[i];
  return `<div class="row"><b>${who(role)} · ${i + 1} / ${ids.length}</b><button class="listen" data-say aria-pressed="false">${headset}${t('听一听', 'Listen')}</button></div>
      <div class="pace" aria-hidden="true">${ids.map((_, j) => `<span class="${j === i ? 'now' : j < i ? 'past' : ''}"></span>`).join('')}</div>
      <h1 aria-live="polite">${question(now)}</h1><div class="tip" role="status"></div>
      <section class="choices choices-${role}" aria-label="${t('请选择一张图', 'Choose a picture')}">${grid[
        role
      ]
        .map(
          (id) =>
            `<button class="choice" data-answer="${id}" style="--tone:${rows[id][1]}" aria-label="${name(id)}">${art(id)}</button>`,
        )
        .join('')}</section>
      <div class="row"><button data-reset>${t('重新开始', 'Restart')}</button><button class="main" data-answer="">${t('不确定', 'Not sure')}</button></div>`;
}
function results() {
  const expected = order[role],
    ok = answers.filter((a, i) => a === expected[i]).length;
  return `<div class="lead"><h1>${t('哪些图容易看懂？', 'Which pictures were clear?')}</h1>
      <p>${t(`${expected.length} 个场景中，有 ${ok} 次第一下就点到了对应的图。`, `${ok} of ${expected.length} first taps matched the intended action.`)}</p></div>
      <div class="feedback">${expected
        .map(
          (id, i) => `<article class="result ${answers[i] === id ? '' : 'remember'}">${art(id)}<div>
        <b>${question(id)}</b><p>${t('对应入口', 'Intended action')} · ${name(id)}</p><p>${t('第一次选择', 'First tap')} · ${name(answers[i])}</p></div></article>`,
        )
        .join('')}</div>
      <p>${t('如果有图看不懂，可以指着它说说，你原以为它能做什么。', 'If a picture was unclear, tell the facilitator what you thought it meant.')}</p>
      <div class="row center"><button data-reset>${t('换个身份', 'Choose a role')}</button><button class="main" data-start="${role}">${t('再试一次', 'Try again')}</button></div>`;
}
function stop() {
  if (reading) {
    reading = null;
    window.speechSynthesis?.cancel();
  }
  const b = document.querySelector('[data-say]');
  if (b) {
    b.setAttribute('aria-pressed', 'false');
    b.innerHTML = headset + t('听一听', 'Listen');
  }
}
function speak() {
  if (reading) {
    stop();
    return;
  }
  const fallback = () => {
    stop();
    const tip = root.querySelector('.tip');
    if (tip)
      tip.textContent = t(
        '这里无法朗读，可以请旁边的人念一遍。',
        'Audio unavailable. Someone nearby can read the situation aloud.',
      );
  };
  if (!window.speechSynthesis || !window.SpeechSynthesisUtterance) {
    fallback();
    return;
  }
  const say = new SpeechSynthesisUtterance(question(order[role][answers.length]));
  say.lang = t('zh-CN', 'en-US');
  say.rate = 0.9;
  const voices = window.speechSynthesis.getVoices();
  const match = voices.filter((v) => v.lang.toLowerCase().startsWith(t('zh', 'en')));
  if (voices.length && !match.length) {
    fallback();
    return;
  }
  say.voice = match.find((v) => v.localService) || match[0] || null;
  const b = root.querySelector('[data-say]');
  b.setAttribute('aria-pressed', 'true');
  b.innerHTML = headset + t('停止', 'Stop');
  reading = say;
  say.onend = () => {
    if (reading === say) {
      reading = null;
      stop();
    }
  };
  say.onerror = () => {
    if (reading === say) fallback();
  };
  try {
    window.speechSynthesis.speak(say);
  } catch {
    fallback();
  }
}
function render(focus = true) {
  stop();
  document.documentElement.lang = t('zh-CN', 'en');
  document.getElementById('brand').textContent = t('看图试用', 'Try the pictures');
  document.getElementById('privacy').textContent = t(
    '不用登录。选择只在本页显示，刷新后清空。',
    'No sign-in. Your choices stay on this page and clear when you reload.',
  );
  document.getElementById('platform').textContent = t('打开照护平台', 'Open the care platform');
  language.lang = t('en', 'zh-CN');
  language.textContent = t('English', '中文');
  root.innerHTML = !role ? intro() : answers.length === order[role].length ? results() : step();
  if (focus) {
    root.focus({ preventScroll: true });
    window.scrollTo(0, 0);
  }
}
let lastTap = -Infinity;
root.addEventListener('click', (e) => {
  const b = e.target.closest('button');
  if (!b) return;
  if (b.hasAttribute('data-say')) {
    speak();
    return;
  }
  if (b.hasAttribute('data-answer')) {
    const now = performance.now();
    if (b.dataset.answer === answers.at(-1) && (e.detail > 1 || now - lastTap < 300)) return;
    lastTap = now;
    answers.push(b.dataset.answer);
  } else {
    answers = [];
    role = b.dataset.start || '';
    lastTap = -Infinity;
  }
  render();
});
language.addEventListener('click', () => {
  en = !en;
  render(false);
});
window.addEventListener('pagehide', stop);
render(false);
