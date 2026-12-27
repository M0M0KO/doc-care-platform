import { currentRoute } from '../../core/navigation.js';
import { legacyHooks } from '../../core/hooks.js';

// A version belongs to the current patient and visit. Changing either resets the choice.
export function registerAdminDetail(ui, reportContent, version, changes) {
  const { t, h, tag, opt, field } = ui;
  window.addEventListener('change', ({ target }) => {
    if (target.id !== 'report-edition' || !ui.admin() || currentRoute() !== 'work-patient') return;
    if (!ui.ctx().reports.some((report) => report.id === target.value)) return;
    history.replaceState({ ...history.state, reportId: target.value }, '');
    legacyHooks.render();
    document.getElementById('report-edition')?.focus({ preventScroll: true });
  });
  return (c) => {
    const reports = c.reports;
    const latest = reports.at(-1);
    const report = reports.find((r) => r.id === history.state?.reportId) || latest;
    const picker =
      reports.length > 1
        ? field(
            t('报告版本', 'Report version'),
            '<select id="report-edition">' +
              reports
                .slice()
                .reverse()
                .map((r) => opt(r.id, version(r), report.id))
                .join('') +
              '</select>',
          )
        : '';
    const status =
      report !== latest
        ? tag(t('历史版本', 'Earlier version'), 'warm')
        : c.matching?.id !== report.id
          ? tag(t('资料有变，显示已存版本', 'Records changed · Saved version'), 'warm')
          : '';
    const previous = reports.find((r) => r.id === report.update?.previousReportId);
    const diff = report.version > 1 ? changes(previous, report) : '';
    const bar =
      picker || status || diff
        ? '<div class="v-between admin-editions">' +
          picker +
          status +
          (diff ? '<span class="v-muted">' + h(diff) + '</span>' : '') +
          '</div>'
        : '';
    return bar + '<section class="v-stack" id="v-report-result">' + reportContent(report) + '</section>';
  };
}
