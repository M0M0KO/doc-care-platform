import { channels } from './stream.js';
import { names } from './report.js';

export const gapNames = {
  missing: ['缺测', 'Missing'],
  removed: ['脱戴', 'Removed'],
  charging: ['充电', 'Charging'],
  offline: ['离线待补传', 'Offline, pending upload'],
  restored: ['已补传', 'Uploaded later'],
  optical: ['光学信号不可用', 'Optical signal unavailable'],
};

function path(values, lo, hi) {
  const dots = [];
  const points = values
    .map((v, i) => {
      if (v == null) return '';
      const x = Math.round((740 * (i + 0.5)) / values.length);
      const y = Math.round(145 - (130 * (v - lo)) / (hi - lo));
      if (values.length <= 30 || (values[i - 1] == null && values[i + 1] == null))
        dots.push(`<circle cx="${x}" cy="${y}" r="4" fill="currentColor"/>`);
      return (values[i - 1] == null ? 'M' : 'L') + x + ' ' + y;
    })
    .join(' ');
  return `<svg viewBox="0 0 740 154" preserveAspectRatio="none" aria-hidden="true">
    <path d="${points}" fill="none" stroke="currentColor" vector-effect="non-scaling-stroke" stroke-width="2.5" stroke-linejoin="round" stroke-linecap="round"/>${dots.join('')}</svg>`;
}
function pulse(ui, mean) {
  const { t } = ui;
  // A synthetic waveform illustration, independent of the heart rate channel.
  const samples = Array.from({ length: 100 }, (_, i) => {
    const f = (i % 20) / 20;
    return mean * (Math.exp(-((f - 0.24) ** 2) / 0.012) + 0.25 * Math.exp(-((f - 0.57) ** 2) / 0.018));
  });
  return `<div class="wb-pulse"><small>${t('独立模拟波形 · 4 秒 · 25 Hz · 未接入传感器', 'Separate synthetic waveform · 4 s · 25 Hz · no sensor connected')}</small>${path(samples, 0, mean * 1.2)}</div>`;
}

function readings(ui, series, key) {
  const { t, h, btn, action } = ui;
  const daily = series.days === 1;
  const entries = (daily ? series.hourly : series.bins).filter((bin) => bin.planned);
  if (!entries.length) return '';
  return `<details class="wb-entries"><summary>${daily ? t('逐小时明细', 'Hourly values') : t('逐日明细', 'Daily values')}</summary>
    <small>${t(...names[key])} · ${t('均值和有效分钟', 'Mean and usable minutes')}</small>
    <div class="wb-entries-list" tabindex="0" role="group" aria-label="${t(...names[key])}">${entries
      .map((bin) => {
        const metric = bin.groups[key];
        return `<div class="wb-row"><b>${h(bin.label)}</b><div>${metric.mean ?? '—'} ${names[key][2]}<small>${metric.n} / ${bin.planned} min</small></div>${daily ? '' : btn('', t('看当天', 'View day'), action('wearable-view', 'date:' + bin.day), 'soft')}</div>`;
      })
      .join('')}</div>
  </details>`;
}
export function renderSignals(ui, series, key) {
  const { t, h, action } = ui;
  const bins = series.bins;
  const name = names[key],
    unit = name[2];
  const points = bins.map((b) => b.groups[key].mean);
  const valid = points.filter((v) => v != null);
  const pad = key === 'ppg' || key === 'skin' ? 0.1 : 1;
  const n = Math.min(...valid),
    m = Math.max(...valid);
  const lo = Math.max(0, n - pad),
    hi = m + pad;
  const daily = series.days === 1;
  const labels = daily
    ? ['00:00', '06:00', '12:00', '18:00', '24:00']
    : [0, 0.33, 0.66, 1].map((k) => bins[Math.round((bins.length - 1) * k)].label);
  const granularity = daily ? t('每 5 分钟均值', '5-minute means') : t('每天均值', 'Daily means');
  const tiles = channels
    .map((ch) => {
      const [cn, en, u] = names[ch],
        g = series.groups[ch];
      return `<button type="button" ${action('wearable-view', 'channel:' + ch)} aria-pressed="${key === ch}">
      <span>${t(cn, en)}</span><b>${g.mean ?? '—'} <small>${u}</small></b>
      <small>${t('有效覆盖', 'Coverage')} ${g.coverage == null ? '—' : g.coverage + '%'}</small></button>`;
    })
    .join('');
  return `<div class="wb-channels" role="group" aria-label="${t('按通道查看趋势', 'Channel trends')}">${tiles}</div>
  <div class="wb-plot" data-channel="${key}"><div class="v-between"><b>${t(...name)} · ${unit}</b><small>${granularity}</small></div>
  ${
    valid.length
      ? `<div class="wb-chart" role="img" aria-label="${h(t(...name) + ' · ' + n + ' – ' + m + ' ' + unit)}">
    <div class="wb-scale"><small>${Number(hi.toFixed(2))}</small><small>${Number(lo.toFixed(2))}</small></div>
    <div class="wb-line">${path(points, lo, hi)}</div></div>
    <div class="wb-axis">${labels.map((s) => `<small>${s}</small>`).join('')}</div>
    ${key === 'ppg' ? pulse(ui, series.groups.ppg.mean) : ''}
    <small>${t(`有效 ${series.groups[key].n} / ${series.planned} 分钟 · 无读数时留空，部分时段按有效分钟求均值。`, `${series.groups[key].n} / ${series.planned} usable min · Empty intervals stay blank. Means use available minutes.`)}</small>`
      : `<p>${t('所选时段没有有效读数。', 'No usable readings in this period.')}</p>`
  }
    ${readings(ui, series, key)}</div>`;
}
