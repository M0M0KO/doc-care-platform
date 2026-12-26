import { requestDate } from '../coordination/requests.js';
import { scheduledTime, timelineStamp } from '../staff/schedule.js';
import { currentRoute } from '../../core/navigation.js';
import { legacyHooks } from '../../core/hooks.js';

// The request history is append-only. Older replies have no ID and can share a timestamp.
export function messageThreads(requests, patientId) {
  return requests
    .filter((r) => r.patientId === patientId)
    .reverse()
    .sort((a, b) => requestDate(b).localeCompare(requestDate(a)))
    .map((request) => {
      const rows = (entries, kind) =>
        (entries || []).map((entry, i) => ({
          request,
          entry,
          kind,
          at: timelineStamp(entry.date),
          order: entry.seq ?? i,
          key: kind === 'reply' ? JSON.stringify([request.id, entry.id ?? i, entry.date || '']) : null,
        }));
      const events = [...rows(request.questions, 'question'), ...rows(request.history, 'reply')].sort(
        (a, b) => a.at.localeCompare(b.at) || a.order - b.order,
      );
      return { request, events };
    });
}

// Store only opaque receipt keys in this browser tab, never reply text or account credentials.
export function receipts(storage, workspace, account, patientId, replies) {
  const key = 'care.replies.v2.' + JSON.stringify([workspace, account, patientId]);
  let saved;
  try {
    saved = JSON.parse(storage.getItem(key));
  } catch {
    saved = null;
  }
  const seen = new Set(Array.isArray(saved) ? saved : []);
  const save = () => storage.setItem(key, JSON.stringify([...seen]));
  // v53 only recorded the number of replies present on the last visit.
  // Map that prefix once, without treating newer arrivals as read.
  if (saved === null && workspace !== 'cloud') {
    const count = Number(storage.getItem(`care.replies.${workspace}.${account}.${patientId}`));
    if (Number.isSafeInteger(count) && count > 0) {
      const oldestFirst = [...replies].sort((a, b) => a.at.localeCompare(b.at) || a.order - b.order);
      for (const item of oldestFirst.slice(0, count)) seen.add(item.key);
      try {
        save();
      } catch {
        /* Read-only storage still permits viewing the inbox. */
      }
    }
  }
  return {
    unread: replies.filter((r) => !seen.has(r.key)),
    mark(key) {
      if (!replies.some((r) => r.key === key) || seen.has(key)) return false;
      seen.add(key);
      try {
        save();
        return true;
      } catch {
        seen.delete(key);
        return false;
      }
    },
  };
}

export function createMessages(ui, getState, workspace) {
  const { t, h, btn, action, tag, more, label, handlers, show } = ui;
  const own = (id) =>
    ui.role() === 'family' &&
    ui.familyId() === id &&
    getState().portal.patientId === id &&
    getState().portal.mode === 'family';
  const inbox = (id) => {
    const threads = messageThreads(getState().serviceRequests, id);
    const replies = threads.flatMap((x) => x.events).filter((x) => x.kind === 'reply');
    const read = own(id)
      ? receipts(
          sessionStorage,
          workspace,
          sessionStorage.getItem('care.issued.current') || 'family',
          id,
          replies,
        )
      : null;
    const unread = read?.unread.reverse().sort((a, b) => b.at.localeCompare(a.at)) || [];
    return { threads, read, unread };
  };
  function summary(id) {
    const { threads, unread } = inbox(id);
    const open = threads.filter(({ request }) => request.status !== '已完成').length;
    const latest = unread[0];
    if (!latest) return { open, unread: 0, banner: '' };
    const count = unread.length;
    return {
      open,
      unread: count,
      banner: `<section class="v-box v-between family-inbox-banner">
     <div><h2>${ui.icon('chat')}${t('工作人员有 ' + count + ' 条新回复', count === 1 ? '1 new staff reply' : count + ' new staff replies')}</h2>
     <p>${h(ui.requestTitle(latest.request))} · ${h(scheduledTime(latest.at))}</p></div>
     <div class="v-row">${btn('chat', count > 1 ? t('查看最新回复', 'Latest reply') : t('查看回复', 'Read reply'), action('inbox-open', latest.key), 'solid')}
       ${count > 1 ? btn('', t('全部未读', 'All unread'), action('inbox-open'), 'soft') : ''}</div></section>`,
    };
  }
  function message(item, unread, onlyUnread) {
    const { entry: x, key, at } = item;
    if (item.kind === 'question')
      return `<div class="family-question"><strong>${t('家属追问', 'Family follow-up')}</strong> · <small>${h(scheduledTime(at) || x.date)}</small><p>${h(x.notes)}</p></div>`;
    const waiting = unread?.has(key);
    return `<div class="family-reply" data-reply-key="${h(key)}" tabindex="-1">
      <div class="v-between"><strong>${t('工作人员回复', 'Staff reply')}${x.status ? ' · ' + h(label(x.status)) : ''}</strong>
      <div class="v-row"><small>${h(scheduledTime(at) || x.date)}</small>${unread ? (waiting ? tag(t('未读', 'Unread'), 'warm') : tag(t('已读', 'Read'), 'quiet')) : ''}</div></div>
      <p>${h(x.notes)}</p>
      ${waiting ? `<div class="v-row reply-actions">${btn('check', t('标为已读', 'Mark as read'), action('inbox-read', key))}${onlyUnread ? btn('chat', t('查看完整对话', 'View conversation'), action('inbox-open', key), 'plain') : ''}</div>` : ''}</div>`;
  }
  function thread({ request: r, events }, unread, onlyUnread) {
    const visible = onlyUnread ? events.filter((e) => unread.has(e.key)) : events;
    if (onlyUnread && !visible.length) return '';
    const status = r.needsReply
      ? t('追问待回复', 'Awaiting reply')
      : r.status === '待工作人员处理'
        ? r.acceptedAt
          ? t('已接手', 'Accepted')
          : t('待处理', 'Pending')
        : label(r.status);
    const question = r.quickTopic ? ui.requestDetails(r) : r.notes;
    return `<article class="v-line v-stack">
      <div class="v-between"><h3>${h(ui.requestTitle(r))}</h3>${tag(status, r.status === '已完成' ? '' : 'warm')}</div>
      ${question ? `<p>${h(question)}</p>` : ''}
      ${ui.publicUpdates({ ...r, questions: [] })}
      ${visible.map((item) => message(item, unread, onlyUnread)).join('')}
      <div class="v-between">${r.createdAt ? `<small class="v-muted">${t('提交时间', 'Submitted')} · ${h(scheduledTime(r.createdAt) || r.createdAt)}</small>` : ''}
      ${unread ? btn('chat', t('继续追问', 'Ask a follow-up'), action('family-question', r.id), 'soft') : ''}</div>
    </article>`;
  }
  function requests(id, onlyUnread = false) {
    const { threads, read, unread } = inbox(id);
    if (!threads.length && currentRoute() !== 'care-help') return '';
    const keys = read && new Set(unread.map((item) => item.key));
    const filter = (flag, word) =>
      btn(
        '',
        word,
        action('inbox-filter', flag ? 'unread' : 'all') + ` aria-pressed="${flag === onlyUnread}"`,
        flag === onlyUnread ? 'solid' : 'soft',
      );
    const filters = read
      ? `<div class="v-row" role="group" aria-label="${t('筛选消息', 'Filter messages')}">
      ${filter(false, t('全部', 'All'))}${filter(true, t('未读', 'Unread') + ' (' + unread.length + ')')}</div>`
      : '';
    const list = threads.map((row) => thread(row, keys, onlyUnread)).join('');
    const empty = onlyUnread
      ? t('没有未读回复。', 'No unread replies.')
      : t(
          '暂无求助记录。提交问题后，可在这里查看进度和回复。',
          'No requests yet. After submitting a question, check here for progress and replies.',
        );
    return `<section id="family-inbox" data-unread="${onlyUnread}" tabindex="-1">${more(t('消息中心 · 我的求助进度与回复', 'Inbox · My requests and replies'), filters + (list || `<p class="v-muted">${empty}</p>`), true, 'chat')}</section>`;
  }
  function reveal(id, onlyUnread, key = '') {
    const box = document.getElementById('family-inbox');
    if (!box || !own(id)) return;
    box.outerHTML = requests(id, onlyUnread);
    const next = document.getElementById('family-inbox');
    const reply =
      key && [...next.querySelectorAll('[data-reply-key]')].find((el) => el.dataset.replyKey === key);
    const target = reply || next.querySelector('[aria-pressed="true"]') || next;
    target.focus({ preventScroll: true });
    (reply || next).scrollIntoView({ block: 'start' });
  }
  handlers['inbox-filter'] = (value) => reveal(ui.familyId(), value === 'unread');
  handlers['inbox-open'] = (key) => {
    const id = ui.familyId();
    if (!own(id)) return;
    if (currentRoute() === 'care-help') return reveal(id, false, key);
    window.addEventListener('hashchange', () => reveal(id, !key, key), { once: true });
    show('care-help');
  };
  handlers['inbox-read'] = (key) => {
    const id = ui.familyId();
    const box = document.getElementById('family-inbox');
    if (!box || !own(id)) return;
    const onlyUnread = box.dataset.unread === 'true';
    if (!inbox(id).read.mark(key))
      return legacyHooks.toast(t('已读状态未保存，请重试。', 'Could not save. Please retry.'));
    reveal(id, onlyUnread, key);
    legacyHooks.toast(t('已标为已读', 'Marked as read'));
  };
  return { summary, requests };
}
