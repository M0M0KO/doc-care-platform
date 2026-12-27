import { familyUpdates } from './updates.js';
import { recoverySummary } from '../recovery/model.js';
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
      const oldestFirst = replies
        .filter((e) => e.kind !== 'update')
        .sort((a, b) => a.at.localeCompare(b.at) || a.order - b.order);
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
    const updates = familyUpdates(getState(), id, t);
    const replies = threads
      .flatMap((x) => x.events)
      .filter((x) => x.kind === 'reply')
      .concat(updates.slice().reverse());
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
    return { threads, read, unread, updates };
  };
  function summary(id) {
    const { threads, unread } = inbox(id);
    const open = threads.filter(({ request }) => request.status !== '已完成').length;
    const latest = unread[0];
    if (!latest) return { open, unread: 0, banner: '' };
    const count = unread.length;
    const mixed = unread.some((x) => x.kind === 'update');
    return {
      open,
      unread: count,
      banner: `<section class="v-box v-between family-inbox-banner">
     <div><h2>${ui.icon('chat')}${mixed ? t(count + ' 条新消息', count + ' new update' + (count === 1 ? '' : 's')) : t('工作人员有 ' + count + ' 条新回复', count === 1 ? '1 new staff reply' : count + ' new staff replies')}</h2>
     <p>${h(latest.title || ui.requestTitle(latest.request))} · ${h(scheduledTime(latest.at))}</p></div>
     <div class="v-row">${btn('chat', mixed ? t('查看消息', 'View update') : count > 1 ? t('查看最新回复', 'Latest reply') : t('查看回复', 'Read reply'), action('inbox-open', latest.key), 'solid')}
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
    const { threads, read, unread, updates } = inbox(id);
    if (!threads.length && !updates.length && currentRoute() !== 'care-help') return '';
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
    const notices = updates
      .filter((x) => !onlyUnread || keys?.has(x.key))
      .map((x) => {
        const waiting = keys?.has(x.key);
        return {
          at: x.at,
          html: `<article class="v-line v-stack family-reply" data-reply-key="${h(x.key)}" tabindex="-1"><div class="v-between"><strong>${h(x.title)}</strong><small>${h(scheduledTime(x.at))} ${waiting ? tag(t('未读', 'Unread'), 'warm') : ''}</small></div><p>${h(x.body)}</p>${read ? `<div class="v-row">${btn('folder', t('查看相关记录', 'Related records'), action('update-open', x.key), 'soft')}${waiting ? btn('check', t('标为已读', 'Mark as read'), action('inbox-read', x.key)) : ''}</div>` : ''}</article>`,
        };
      });
    const list = threads
      .map((row) => ({
        at: row.events.at(-1)?.at || requestDate(row.request),
        html: thread(row, keys, onlyUnread),
      }))
      .concat(notices)
      .sort((a, b) => b.at.localeCompare(a.at))
      .map((x) => x.html)
      .join('');
    const empty = onlyUnread
      ? t('没有未读回复。', 'No unread replies.')
      : t(
          '暂无求助记录。提交问题后，可在这里查看进度和回复。',
          'No requests yet. After submitting a question, check here for progress and replies.',
        );
    return `<section id="family-inbox" data-unread="${onlyUnread}" tabindex="-1">${more(updates.length ? t('消息中心 · 照护、报告与求助', 'Inbox · Care, reports and requests') : t('消息中心 · 我的求助进度与回复', 'Inbox · My requests and replies'), filters + (list || `<p class="v-muted">${empty}</p>`), true, 'chat')}</section>`;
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
  function destination(id, item) {
    const match = (selector, field) =>
      [...document.querySelectorAll(selector)].find((el) => el.dataset[field] === String(item.ref));
    switch (item.target) {
      case 'note':
        return match('#family-notes [data-note-id]', 'noteId');
      case 'release':
        return match('[data-brief-ref]', 'briefRef');
      case 'plan':
        return ui.planUpdate(id, item.ref);
      case 'callback':
        return document.querySelector('.family-callback');
      case 'milestone': {
        const data = getState();
        const source = data.patients
          .find((p) => p.id === id)
          ?.milestones?.find((m) => m.id === item.ref && (!m.patientId || m.patientId === id));
        if (!source) return;
        // The family projection omits internal identifiers. Follow its public
        // sort order, rather than using the position in the staff record.
        const index = recoverySummary(data, id, true).milestones.findIndex(
          (m) => m.phase === source.phase && m.date === source.date && m.brief === source.brief,
        );
        return document.querySelectorAll('#patient-recovery .recovery-list > li')[index];
      }
    }
  }
  handlers['update-open'] = (key) => {
    const id = ui.familyId();
    if (!own(id)) return;
    const current = inbox(id),
      item = current.updates.find((x) => x.key === key);
    if (!item) return;
    if (item.target === 'release') {
      if (getState().imaging.visits.some((v) => v.patientId === id && v.id === item.visitId))
        getState().portal.visitId = item.visitId;
      else item.route = 'care-home/journey'; // A legacy release can outlive the original visit.
    }
    // Mark this receipt before the home page renders its unread count.
    if (current.unread.some((x) => x.key === key) && !current.read.mark(key))
      legacyHooks.toast(t('已读状态未保存，请重试。', 'Could not save. Please retry.'));
    // Some plans concern a future date, and older updates may refer to a
    // prior version. In those cases show the exact original item in history.
    function openRecord(route) {
      window.addEventListener(
        'hashchange',
        () => {
          if (!own(id) || location.hash !== '#' + route) return;
          const history = route === 'care-home/journey';
          const el = destination(id, item) || (history && ui.historyEntry(key));
          if (!el && !history) return openRecord('care-home/journey');
          if (!el)
            return legacyHooks.toast(
              t(
                '未找到这条记录，请返回消息中心查看。',
                'Record not found. Return to the inbox to read the update.',
              ),
            );
          for (let n = el; n; n = n.parentElement) if (n.tagName === 'DETAILS') n.open = true;
          el.tabIndex = -1;
          el.focus({ preventScroll: true });
          el.scrollIntoView({ block: 'center' });
        },
        { once: true },
      );
      show(route);
    }
    openRecord(item.route);
  };
  handlers['inbox-filter'] = (value) => reveal(ui.familyId(), value === 'unread');
  handlers['inbox-open'] = (key) => {
    const id = ui.familyId();
    if (!own(id)) return;
    if (document.getElementById('family-inbox')) return reveal(id, false, key);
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
