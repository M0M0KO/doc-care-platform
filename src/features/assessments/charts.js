import { CRS_R_FIELDS, assessmentTotal } from './scoring.js';
import { assessmentWhen, compareAssessments } from './visits.js';

function registerCharts(ui) {
  const { t, h, more } = ui;
  ui.assessmentAxis = (rows) => {
    const crossYear = rows[0].date.slice(0, 4) !== rows.at(-1).date.slice(0, 4);
    const timed = rows.some((r) => r.time);
    const width = (crossYear ? 108 : 60) + (timed ? 50 : 0);
    const long = rows.length > 5 || crossYear || timed;
    const sameDay = rows.some((r, i) => i && rows[i - 1].date === r.date);
    const note = sameDay
      ? t(
          '同日未注明时刻的记录排在前面。相同时刻按录入顺序排列。',
          'Date-only entries appear first each day. Ties follow entry order.',
        )
      : t('每个点代表一次评估，按先后顺序排列。', 'Each point is one assessment, in order.');
    return {
      attributes: `${long ? 'class="crs-long" tabindex="0"' : ''} style="--plot-min:${rows.length * width + 24}px"`,
      hint: note + (long ? t(' 左右滑动查看更多日期。', ' Scroll sideways for more dates.') : ''),
    };
  };
  // The caller supplies a single patient's records or an immutable report snapshot.
  ui.scorePlot = (rows, values, key, name, max) => {
    const n = rows.length,
      v = values.at(-1),
      previous = values.at(-2);
    const delta = previous != null && v != null ? v - previous : null;
    const crossYear = rows[0].date.slice(0, 4) !== rows.at(-1).date.slice(0, 4);
    const x = (i) => (100 * (i + 0.5)) / n,
      y = (a) => 100 - (100 * a) / max;
    const lines = values
      .map((a, i) => (a == null ? '' : `${i === 0 || values[i - 1] == null ? 'M' : 'L'}${x(i)},${y(a)}`))
      .join(' ');
    const meta = rows
      .map((r, i) =>
        [
          assessmentWhen(r),
          values[i] ?? t('缺项', 'Missing'),
          r.reviewed ? '' : t('待核对', 'Pending'),
        ].join(' '),
      )
      .join(', ');
    return `<article data-crs="${key}" class="crs-card">
        <div class="crs-top"><strong>${name}</strong><span><b>${v ?? '—'}</b> / ${max}</span>
        ${delta == null ? '' : `<small>${delta === 0 ? t('持平', 'Same') : (delta > 0 ? '+' : '') + delta}</small>`}</div>
        <div class="crs-plot" role="img" aria-label="${h(name + ' · ' + meta)}">
          <svg viewBox="0 0 100 100" preserveAspectRatio="none" aria-hidden="true">
            <path d="M0 0H100 M0 50H100 M0 100H100" stroke="#dce8e6" stroke-dasharray="4 3" vector-effect="non-scaling-stroke"/>
            <path d="${lines}" fill="none" stroke="currentColor" stroke-width="3" stroke-linejoin="round" vector-effect="non-scaling-stroke"/>
          </svg>
          ${rows
            .map(
              (r, i) => `<div class="crs-tick" style="left:${x(i)}%">
            ${values[i] == null ? '<span class="crs-gap">—</span>' : `<span class="crs-point" style="top:${y(values[i])}%"><b>${values[i]}</b></span>`}
            <time>${h(assessmentWhen(r).slice(crossYear ? 0 : 5))}${r.reviewed ? '' : '*'}</time></div>`,
            )
            .join('')}
        </div></article>`;
  };
  function crsTrend(records) {
    const rows = records.filter((r) => r.type === 'CRS-R').sort(compareAssessments);
    if (!rows.length) return '';
    const names = ['Auditory', 'Visual', 'Motor', 'Oromotor / verbal', 'Communication', 'Arousal'];
    const fields = [
      ['total', t('总分', 'Total'), 23],
      ...CRS_R_FIELDS.map(([key, cn, max], i) => [key, t(cn, names[i]), max]),
    ];
    const data = rows.map((r) => [
      r.scores ? assessmentTotal(r) : null,
      ...CRS_R_FIELDS.map(([key, , max]) => {
        const n = r.scores?.[key];
        return Number.isInteger(n) && n >= 0 && n <= max ? n : null;
      }),
    ]);
    const n = rows.length,
      last = data.at(-1),
      prev = data.at(-2);
    const changes = fields.slice(1).flatMap(([, name], i) => {
      const a = prev?.[i + 1],
        b = last[i + 1];
      return a == null || b == null || a === b ? [] : [name + ' ' + a + ' → ' + b];
    });
    const missing = data.some((d) => d.includes(null)),
      pending = rows.some((r) => !r.reviewed);
    const note = !prev
      ? t(
          '目前只有一次评估，下一次可对照变化。',
          'One assessment so far. Compare after another assessment.',
        )
      : changes.length
        ? t('与上次相比，', 'Since last time, ') + changes.join(t('，', ', '))
        : prev.includes(null) || last.includes(null)
          ? t(
              '最近两次有缺项，仅比较两次都记录的项目。',
              'Some items are missing from the last two assessments.',
            )
          : t(
              '最近两次的六项评分均相同。',
              'All six scores were unchanged at the last two assessments.',
            );
    const axis = ui.assessmentAxis(rows);
    const chart = ([key, name, max], j) =>
      ui.scorePlot(
        rows,
        data.map((d) => d[j]),
        key,
        name,
        max,
      );
    return `<section class="crs-trend">
      <div class="v-between"><h3>${t('CRS-R 评分变化', 'CRS-R score trends')}</h3><small>${h(rows[0].date)}${n > 1 ? ' — ' + h(rows.at(-1).date) : ''}</small></div>
      <p>${prev && prev[0] != null && last[0] != null ? `<b>${t('总分', 'Total')} ${prev[0]} → ${last[0]}</b> · ` : ''}${h(note)}</p>
      <small>${axis.hint}
      ${pending ? t(' * 待核对', ' * Pending review') : ''}${missing ? t('　— 表示缺项，缺项时不计总分。', ' — Missing item. No total for incomplete assessments.') : ''}</small>
      <div ${axis.attributes}><div class="crs-graphs">${fields.map(chart).join('')}</div></div>
      ${more(
        t('查看历次分数明细', 'All scores by date'),
        `<div class="crs-data" tabindex="0"><table><thead><tr><th>${t('日期', 'Date')}</th>${fields.map(([, s]) => `<th>${s}</th>`).join('')}</tr></thead>
      <tbody>${rows.map((r, i) => `<tr><th>${h(assessmentWhen(r))}${r.reviewed ? '' : '*'}</th>${data[i].map((v) => `<td>${v ?? '—'}</td>`).join('')}</tr>`).join('')}</tbody></table></div>`,
        false,
        'notes',
      )}
      <small>${t('各项满分不同。分数记录当次表现，恢复情况请结合医生评估。', 'Each scale has its own range. Discuss changes with the care team.')}</small>
    </section>`;
  }
  ui.crsTrend = crsTrend;
}
export { registerCharts };
