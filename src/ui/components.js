import { titles } from '../config/routes.js';
import { BASE_DATE } from '../core/constants.js';
import { dialog } from '../core/dom.js';
import { legacyHooks } from '../core/hooks.js';
import { pic, icon } from './illustrations.js';

function createComponents({ h, t }) {
  const pair = (cn, en) =>
    `<span class="v-pair"><strong>${h(t(cn, en))}</strong><span lang="${t('en', 'zh-CN')}">${h(t(en, cn))}</span></span>`;
  const action = (name, val = '') => `data-ui="${name}" data-val="${h(val)}"`;
  const go = (route) => action('go', route);
  function tile(art, cn, en, attr, tone = 'mint', extra = '') {
    return `<button type="button" class="v-tile bg-${tone}" ${attr}>${pic(art)}<span class="v-pair"><strong>${h(t(cn, en))}</strong></span>${extra}</button>`;
  }
  const btn = (symbol, title, attr, style = '') =>
    `<button type="button" class="v-btn ${style}" ${attr}>${symbol ? icon(symbol) : ''}<span>${h(title)}</span></button>`;
  const tag = (text, tone = '') => `<span class="v-tag ${tone}">${h(text)}</span>`;
  const opt = (value, label, chosen = '') =>
    `<option value="${h(value)}"${String(value) === String(chosen) ? ' selected' : ''}>${h(label)}</option>`;
  const field = (label, content, cls = '') =>
    `<label class="v-field ${cls}"><span>${label}</span>${content}</label>`;
  const input = (name, value = '', attrs = 'required maxlength="150"') =>
    `<input name="${name}" value="${h(value)}" ${attrs}>`;
  const area = (name, value = '', hint = '', attrs = 'maxlength="2000"') =>
    `<textarea name="${name}" rows="3" placeholder="${h(hint)}" ${attrs}>${h(value)}</textarea>`;
  const date = (name = 'date', value = BASE_DATE, attrs = 'required') =>
    input(name, value, `type="date" ${attrs}`);
  const tick = (name, label, attrs = 'required') =>
    `<label class="v-tick"><input type="checkbox" name="${name}" ${attrs}><span>${label}</span></label>`;
  function submit(id, title, symbol = 'check') {
    return `<button class="v-btn solid" type="submit" form="${id}">${icon(symbol)}<span>${h(title)}</span></button>`;
  }
  function modal(title, body, id, accept, extra = '', symbol = 'check') {
    legacyHooks.openDialog(
      h(title),
      `<div class="v-area v-popup">${body}<p role="alert" class="v-error" id="v-error"></p></div>`,
      `${extra}${btn('', id ? t('取消', 'Cancel') : t('关闭', 'Close'), 'data-action="close-dialog"', 'plain')}${id ? submit(id, accept, symbol) : ''}`,
    );
    dialog.querySelector('.dialog-header button').setAttribute('aria-label', t('关闭', 'Close'));
  }
  function error(message, target) {
    let box = document.querySelector(dialog.open ? '#dialog #v-error' : '#main [data-error]');
    if (box) {
      box.textContent = message;
      box.scrollIntoView({ block: 'nearest' });
    } else legacyHooks.toast(message);
    if (target) target.focus();
  }
  const validText = 'required maxlength="150" pattern=".*\\S.*"';
  const person = (cn, en, name = 'operator') => field(t(cn, en), input(name, '', validText));
  const pid = (id) => `<input type="hidden" name="patient" value="${h(id)}">`;
  const select = (name, opts, selected = '') =>
    `<select name="${name}" required>${opt('', t('请选择', 'Choose'), selected)}${opts.map(([id, cn, en]) => opt(id, t(cn, en), selected)).join('')}</select>`;

  function choice(name, id, art, label, attrs = '', kind = 'radio') {
    return `<label class="v-choice"><input type="${kind}" name="${name}" value="${h(id)}" ${attrs}><span>${pic(art)}<b>${h(label)}</b>${icon('ok', 19)}</span></label>`;
  }
  function intro(route, art, extra = '', title = '') {
    return `<header class="v-intro">${pic(art)}<div><h1>${h(title || t(...titles[route]))}</h1></div><div class="v-row">${extra}</div></header>`;
  }
  function patientNavigator(index, total, command) {
    if (index < 0) return '';
    return `<div class="file-navigation"><small class="v-muted">${index + 1} / ${total}</small>
      ${btn('arrow', t('下一位患者', 'Next patient'), action(command) + (index + 1 === total ? ' disabled' : ''), 'soft')}</div>`;
  }
  function empty(art, title, details = '', buttons = '') {
    return `<section class="v-box v-empty">${pic(art)}<h2>${h(title)}</h2>${details ? `<p>${h(details)}</p>` : ''}<div class="v-row">${buttons}</div></section>`;
  }
  function more(label, body, opened = false, symbol = 'folder') {
    return `<details class="v-more" ${opened ? 'open' : ''}><summary>${icon(symbol)}<span>${h(label)}</span></summary><div class="v-stack">${body}</div></details>`;
  }
  const hint = (content, warn = false) =>
    `<div class="v-hint ${warn ? 'v-warn' : ''}">${icon(warn ? 'alert' : 'info', 20)}<span>${content}</span></div>`;
  return {
    person,
    pid,
    select,
    pair,
    action,
    go,
    tile,
    btn,
    tag,
    opt,
    field,
    input,
    area,
    date,
    tick,
    submit,
    modal,
    error,
    choice,
    patientNavigator,
    intro,
    empty,
    more,
    hint,
  };
}
export { createComponents };
