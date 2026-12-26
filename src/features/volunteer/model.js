import { agentTask } from '../../../scripts/care-agents.mjs';
import { agentAccess, agentAvailable, runAgent } from '../../services/agent-runtime.js';
import { demoNames } from '../../demo/patients.js';
import { renderMarkdown } from '../../ui/markdown.js';

// Only visible, enabled choices from this call. Never include the separate family-facing referral.
export function callSource(form, resultLabel, t, scopes) {
  const out = {};
  const result = form.elements.result.value;
  if (scopes.includes('survey') && result) {
    const answers = [...form.querySelectorAll('.vol-survey select:enabled,.vol-prompts select:enabled')]
      .filter((el) => el.value)
      .map(
        (el) =>
          el.closest('label').querySelector('span').textContent +
          ' · ' +
          el.selectedOptions[0].textContent,
      );
    const slot = form.elements.nextContact;
    const when =
      slot.disabled || !slot.value
        ? []
        : [t('回拨（北京时间）', 'Callback (UTC+8)') + ' · ' + slot.value];
    out.survey = [resultLabel({ result }), ...when, ...answers];
  }
  if (scopes.includes('notes')) {
    const notes = form.elements.notes.value
      .split(/\r?\n/)
      .map((v) => v.trim())
      .filter(Boolean);
    if (notes.length) out.notes = notes;
  }
  return out;
}

export function mountVolunteerAI(ui, root, id, valid, source) {
  if (!agentAvailable() || !root || !valid()) return;
  const { t, btn } = ui;
  const form = id === 'callnote' ? root : null;
  const title = form
    ? t('智能整理通话记录', 'Draft call notes')
    : t('智能随访提纲', 'Prepare call outline');
  root.insertAdjacentHTML(
    'beforeend',
    `<details class="vol-ai v-more"><summary>${title}</summary>
    <div class="v-stack">
      <p class="v-muted">${t('仅发送下方虚构信息，勿填写个人信息。每次生成消耗一次授权，可能计费。', 'Only the sample text below is sent. Omit personal data. Each generation uses one call and may incur charges.')}</p>
      <p class="vol-access"></p><p class="vol-preview"></p>
      ${btn('chat', t('生成草稿', 'Generate draft'), 'id="vol-generate-' + id + '" disabled', 'soft')}
      <p role="status"></p><div class="assistant-md"></div>
      ${form ? btn('plus', t('追加到补充记录', 'Append to notes'), 'id="vol-append" hidden', 'soft') : ''}
    </div></details>`,
  );
  const box = root.querySelector('.vol-ai');
  const find = (selector) => box.querySelector(selector);
  const live = () => box.isConnected && valid() && agentAvailable();
  const generate = find('button'),
    append = find('#vol-append'),
    status = find('[role=status]'),
    result = find('.assistant-md');
  let access,
    preview,
    busy = false,
    draft = '',
    generation = 0;
  const payload = () => ({ id, question: '', language: t('zh', 'en'), context: source(access.scopes) });
  const matches = () => live() && preview === JSON.stringify(payload());
  function update() {
    generation++;
    result.replaceChildren();
    if (append) append.hidden = true;
    draft = '';
    generate.disabled = true;
    status.textContent = '';
    find('.vol-preview').textContent = '';
    if (!live() || !access?.ready) return;
    const data = payload();
    preview = JSON.stringify(data);
    if (!Object.keys(data.context).length) {
      status.textContent = t(
        '请先填写允许整理的通话选项或补充记录。',
        'Complete allowed answers or notes first.',
      );
      return;
    }
    if (
      !agentTask(data, { [id]: { enabled: true, scopes: access.scopes, prompt: '' } }) ||
      [...demoNames.values()].flat().some((name) => preview.toLowerCase().includes(name.toLowerCase()))
    ) {
      status.textContent = t(
        '请移除姓名、编号和联系方式。每类最多 10 行，每行 350 字。',
        'Remove names, IDs and contact details. Up to 10 lines per section, 350 characters each.',
      );
      return;
    }
    find('.vol-preview').textContent = Object.values(data.context).flat().join('\n');
    generate.disabled = busy || !access.remaining;
  }
  const showAccess = () => {
    find('.vol-access').textContent = access.ready
      ? access.model + ' · ' + t('剩余 ' + access.remaining + ' 次', access.remaining + ' uses left')
      : t(access.issue, 'Check your agent grant in Settings.');
  };
  box.ontoggle = async () => {
    if (!box.open || !live() || busy) return;
    const next = await agentAccess(id);
    if (!live() || !box.open || busy) return;
    if (next.ticket !== access?.ticket || !next.ready) {
      access = next;
      update();
    } else {
      access = next;
      generate.disabled = !next.remaining || !matches() || !find('.vol-preview').textContent;
    }
    showAccess();
  };
  form?.addEventListener('input', update);
  form?.addEventListener('change', update);
  generate.onclick = async () => {
    if (busy || generate.disabled || !access?.ready || !live()) return;
    if (!matches()) {
      update();
      return;
    }
    busy = true;
    update();
    const stamp = generation;
    status.textContent = t('正在整理…', 'Generating…');
    try {
      const reply = await runAgent(access, payload());
      if (stamp !== generation || !matches()) return;
      draft = reply.text;
      result.innerHTML = renderMarkdown(draft);
      status.textContent = t(
        '请核对草稿。尚未提交或转交。',
        'Review this draft. Nothing has been submitted or referred.',
      );
      if (append) append.hidden = false;
    } catch (e) {
      if (live() && stamp === generation)
        status.textContent = t(e.message + ' 未自动重试。', 'Generation failed. No retry.');
    } finally {
      const next = live() ? await agentAccess(id) : null;
      busy = false;
      if (next && live()) {
        if (next.ready) access = next;
        else access = { ...access, remaining: 0 };
        showAccess();
        if (stamp !== generation || !matches()) update();
        else generate.disabled = !next.ready;
      }
    }
  };
  if (append)
    append.onclick = () => {
      if (!draft || !matches()) return;
      const notes = form.elements.notes;
      const text = [notes.value, t('智能整理（待审核）', 'AI draft for review') + ' · ' + draft]
        .filter(Boolean)
        .join('\n');
      if (text.length > notes.maxLength) {
        status.textContent = t(
          '合并后超出字数上限，请手动摘录。',
          'Too long. Copy selected details instead.',
        );
        return;
      }
      notes.value = text;
      notes.dispatchEvent(new Event('input', { bubbles: true }));
      box.open = false;
      notes.focus();
    };
}
