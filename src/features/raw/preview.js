import { methods, sourceLabel, caution, orderedMetrics } from './methods.js';

function graph(plot, { h, t }) {
  if (!plot?.values?.length || !plot.values.every(Number.isFinite)) return '';
  const { values, unit, labels } = plot;
  const first = labels?.[0] ?? '1',
    last = labels?.at(-1) ?? String(values.length);
  const low = Math.min(...values),
    high = Math.max(...values);
  const precise = (x) => Number(x.toPrecision(5)).toString();
  const points = values.map((v, i) => {
    const x = values.length === 1 ? 250 : 4 + (492 * i) / (values.length - 1);
    const y = high === low ? 65 : 125 - (120 * (v - low)) / (high - low);
    return x.toFixed(2) + ',' + y.toFixed(2);
  });
  const mark =
    points.length === 1
      ? '<circle cx="250" cy="65" r="4" fill="currentColor"/>'
      : '<polyline vector-effect="non-scaling-stroke" fill="none" stroke="currentColor" stroke-width="2.25" points="' +
        points.join(' ') +
        '"/>';
  return `<figure>
    <figcaption><b>${h(t(...plot.title))}</b><br>${t('范围', 'Range')} ${precise(low)} – ${precise(high)} ${h(unit)}</figcaption>
    <svg viewBox="0 0 500 130" preserveAspectRatio="none" role="img" aria-label="${h(t(...plot.title))}">
      <path d="M0 5H500 M0 65H500 M0 125H500" stroke="#bedbd2" stroke-dasharray="5 4"/>${mark}
    </svg><div class="v-between"><small>${h(first)}</small><small>${values.length > 1 ? h(last) : ''}</small></div>
    <details><summary>${t('查看曲线数值', 'View plotted data')}</summary><div class="raw-points">
    ${values.map((v, i) => '<div class="v-between"><span>' + h(labels?.[i] ?? String(i + 1)) + '</span><span>' + h(String(v)) + ' ' + h(unit) + '</span></div>').join('')}</div></details>
  </figure>`;
}

export function drawPreview(root, ui, kind, sample, result) {
  const { t, h, btn, tag } = ui;
  const { slice, plot, blocked, metrics, warnings } = result;
  const ordered = orderedMetrics(kind, metrics);
  const cards = (items) =>
    '<dl class="raw-metrics">' +
    items
      .map(([zh, en, v]) => '<div><dt>' + h(t(zh, en)) + '</dt><dd>' + h(v) + '</dd></div>')
      .join('') +
    '</dl>';
  root.innerHTML = `<div class="v-between"><h3>${t(...methods[kind].name)} · ${sourceLabel(sample, t)}</h3>${tag(blocked ? t('未通过', 'Blocked') : t('待核对', 'Review required'), 'warm')}</div>
    <div class="raw-plots">${graph(plot, ui)}
      ${
        slice
          ? `<figure><canvas width="${slice.width}" height="${slice.height}" aria-label="${t('示意切片', 'Slice preview')}"></canvas>
       <figcaption>${t('首帧中央切片 · 存储方向', 'Middle slice of first frame · storage order')}</figcaption></figure>`
          : ''
      }
    </div>
    ${cards(ordered.slice(0, 4))}
    ${ordered.length > 4 ? '<details class="v-more"><summary>' + t('其余计算指标', 'Additional metrics') + ' · ' + (ordered.length - 4) + '</summary><div class="v-stack">' + cards(ordered.slice(4)) + '</div></details>' : ''}
    <div class="raw-limits"><strong>${t('计算范围与限制', 'Scope and limitations')}</strong>
      <ul>${[...warnings.map((w) => t(...w)), ...(['eeg', 'diffusion'].includes(kind) ? [caution(kind, t)] : [])].map((line) => '<li>' + h(line) + '</li>').join('')}</ul></div>
    ${
      blocked
        ? ''
        : `<label class="v-tick"><input type="checkbox" id="raw-confirm"><span>${t('已核对患者、访视、来源和计算限制，仅把指标和说明纳入本次草稿。', 'I reviewed the patient, visit, source and limitations. Add only the metrics and notes to this draft.')}</span></label>
      <div>${btn('check', t('核对并纳入报告', 'Include reviewed results'), 'id="raw-approve" disabled', 'solid')}</div>`
    }
  `;
  if (slice) {
    const ctx = root.querySelector('canvas').getContext('2d');
    if (!ctx) return;
    const pixels = ctx.createImageData(slice.width, slice.height);
    slice.pixels.forEach((v, i) => pixels.data.set([v, v, v, 255], 4 * i));
    ctx.putImageData(pixels, 0, 0);
  }
}
