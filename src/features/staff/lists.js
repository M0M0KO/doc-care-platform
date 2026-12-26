// 每个工作页面独立保留筛选条件，所有任务仍来自同一份工作区记录。
export function listTools({ h, t, icon, btn, action }) {
  function pageBar(num, count, actionName, size) {
    const pages = Math.ceil(count / size);
    return pages > 1
      ? `<div class="v-between v-pagination">${btn('', t('上一页', 'Previous'), action(actionName, num - 1) + (num === 1 ? ' disabled' : ''))}<span>${num} / ${pages}</span>${btn('', t('下一页', 'Next'), action(actionName, num + 1) + (num === pages ? ' disabled' : ''))}</div>`
      : '';
  }
  const search = (id, value, title) =>
    `<label class="v-search">${icon('search')}<input type="search" id="${id}" value="${h(value)}" placeholder="${h(title)}" aria-label="${h(title)}"></label>`;
  return { search, pageBar };
}
