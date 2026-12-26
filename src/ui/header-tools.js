import { icon } from './illustrations.js';

const storageKey = 'doc-care-text-size';
const sizes = [
  ['auto', '默认', 'Default'],
  ['medium', '稍大', 'Larger'],
  ['large', '大字', 'Large'],
];

function applySize(value) {
  document.documentElement.dataset.readingSize = sizes.some(([id]) => id === value) ? value : 'auto';
}

export function installTextSize(head) {
  try {
    applySize(localStorage.getItem(storageKey));
  } catch {
    applySize('auto');
  }
  // Update the layout in place so unsaved notes, focus and open panels survive.
  head.addEventListener('change', ({ target }) => {
    if (target.id !== 'reading-size') return;
    applySize(target.value);
    try {
      localStorage.setItem(storageKey, document.documentElement.dataset.readingSize);
    } catch {
      // Storage can be unavailable for local files or private tabs.
    }
  });
}

export function headerTools(t) {
  const options = sizes.map(
    ([id, cn, en]) =>
      `<option value="${id}" ${document.documentElement.dataset.readingSize === id ? 'selected' : ''}>${t(cn, en)}</option>`,
  );
  return `<label class="reading-size"><span aria-hidden="true">${t('字号', 'Text')}${icon('down', 16)}</span>
    <select id="reading-size" aria-label="${t('调整字号', 'Text size')}">${options.join('')}</select></label>
    <button class="v-lang" type="button" data-ui="language" lang="${t('en', 'zh-CN')}" aria-label="${t('English', '中文')}">${icon('globe', 20)}<span>${t('English', '中文')}</span><span class="short-lang" aria-hidden="true">${t('EN', '中文')}</span></button>`;
}
