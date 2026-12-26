import { encodeNifti } from './nifti-reader.js';
export { encodeNifti, readNifti } from './nifti-reader.js';

const format = (value) => String(Number(value.toPrecision(6)));
const percent = (n, total) => format((100 * n) / total) + '%';
const functional = (kind) => kind === 'task' || kind === 'rest';
function checkKind(kind) {
  if (!functional(kind) && kind !== 'structural' && kind !== 'pet')
    throw Error('请选择受支持的影像类型 / Choose a supported image type');
}

export function imageExample(kind) {
  checkKind(kind);
  const nx = 44,
    ny = 40,
    nz = 21,
    nt = functional(kind) ? 32 : 1;
  const data = new Float32Array(nx * ny * nz * nt);
  let i = 0;
  for (let t = 0; t < nt; t++) {
    for (let z = 0; z < nz; z++)
      for (let y = 0; y < ny; y++)
        for (let x = 0; x < nx; x++) {
          const u = (x - 22) / 19,
            v = (y - 20) / 17,
            w = (z - 10) / 10;
          const r = u * u + v * v + w * w;
          // Geometric phantoms with a known time modulation. No patient data.
          if (r < 1) {
            const center = Math.exp(-5 * r);
            const echo = Math.sin(3 * x + 5 * y + 7 * z + 2 * t);
            if (kind === 'pet') data[i] = 2 + 8 * center + 0.1 * echo;
            else if (kind === 'structural') data[i] = (r > 0.74 ? 46 : 95) + 14 * center + echo;
            else {
              const wave =
                kind === 'task' ? (t % 8 < 4 ? 0 : 7) * center : 2 * Math.sin((t * Math.PI) / 8 + u);
              data[i] = 90 + 15 * center + wave + echo;
            }
          }
          i++;
        }
  }
  return encodeNifti([nx, ny, nz, nt], data);
}

// First volume, middle stored slice. The preview is not anatomically reoriented.
function preview(data, nx, ny, nz) {
  const offset = Math.floor(nz / 2) * nx * ny;
  const scale = Math.min(1, 160 / Math.max(nx, ny));
  const width = Math.max(1, Math.round(nx * scale)),
    height = Math.max(1, Math.round(ny * scale));
  const pixels = [];
  let lo = Infinity,
    hi = -Infinity;
  for (let y = 0; y < height; y++)
    for (let x = 0; x < width; x++) {
      const col = Math.floor(((x + 0.5) * nx) / width),
        row = Math.floor(((y + 0.5) * ny) / height);
      const value = data[offset + row * nx + col];
      lo = Math.min(value, lo);
      hi = Math.max(value, hi);
      pixels.push(value);
    }
  return {
    width,
    height,
    pixels: pixels.map((v) => (hi > lo ? Math.round((255 * (v - lo)) / (hi - lo)) : 0)),
  };
}

// Welford's update avoids cancellation for nearly constant signals.
// Use a sample SD across time. Average voxel ratios, not the ratio of pooled means.
function temporalSnr(data, volume, frames) {
  let n = 0,
    avg = 0;
  for (let i = 0; i < volume; i++) {
    let mean = 0,
      m2 = 0;
    for (let t = 0; t < frames; t++) {
      const value = data[i + t * volume],
        delta = value - mean;
      mean += delta / (t + 1);
      m2 += delta * (value - mean);
    }
    if (mean > 0 && m2 > 0) {
      const ratio = mean / Math.sqrt(m2 / (frames - 1));
      n++;
      avg += (ratio - avg) / n;
    }
  }
  return { n, avg };
}

function profile(values, frames) {
  const n = Math.min(160, values.length),
    points = [],
    labels = [];
  for (let i = 0; i < n; i++) {
    const a = Math.floor((i * values.length) / n),
      b = Math.floor(((i + 1) * values.length) / n);
    let sum = 0;
    for (let j = a; j < b; j++) sum += values[j];
    points.push(sum / (b - a));
    labels.push(b === a + 1 ? String(b) : a + 1 + '–' + b);
  }
  const title =
    frames > 1
      ? ['逐帧全网格均值', 'Mean across grid by frame']
      : ['逐层全网格均值', 'Mean across grid by slice'];
  if (n < values.length) {
    title[0] += '（分组平均）';
    title[1] += ' (grouped averages)';
  }
  return { title, values: points, unit: 'a.u.', labels };
}

export function analyzeImage({ shape, spacing, tr, data }, kind) {
  checkKind(kind);
  const [nx, ny, nz, nt] = shape,
    plane = nx * ny,
    volume = plane * nz;
  if (kind === 'structural' && nt !== 1)
    throw Error('结构 MRI 请选择单体积序列 / Use a single structural MRI volume');
  if (functional(kind) && nt < 2) throw Error('功能 MRI 需要多帧序列 / fMRI requires multiple volumes');
  let lo = Infinity,
    hi = -Infinity,
    mean = 0,
    m2 = 0,
    nonzero = 0,
    neg = 0,
    positiveSum = 0;
  let flat = 0,
    emptySlices = 0,
    peak = 0,
    peakFrame = 0;
  const signal = new Float64Array(nt > 1 ? nt : nz);
  for (let t = 0; t < nt; t++) {
    let squared = 0,
      constant = true;
    for (let z = 0; z < nz; z++) {
      let empty = true;
      const start = t * volume + z * plane;
      for (let i = start; i < start + plane; i++) {
        const v = data[i];
        if (v !== data[t * volume]) constant = false;
        if (v !== 0) {
          nonzero++;
          empty = false;
          if (v < 0) neg++;
          else positiveSum += v;
        }
        lo = Math.min(lo, v);
        hi = Math.max(hi, v);
        const delta = v - mean;
        mean += delta / (i + 1);
        m2 += delta * (v - mean);
        signal[nt > 1 ? t : z] += v;
        if (t > 0) squared += (v - data[i - volume]) ** 2;
      }
      if (empty) emptySlices++;
    }
    if (constant) flat++;
    const rms = Math.sqrt(squared / volume);
    if (rms > peak) {
      peak = rms;
      peakFrame = t + 1;
    }
  }
  for (let i = 0; i < signal.length; i++) signal[i] /= nt > 1 ? volume : plane;
  const metrics = [],
    warnings = [];
  const add = (zh, en, value) => metrics.push([zh, en, String(value)]);
  const warn = (zh, en) => warnings.push([zh, en]);
  let blocked = flat > 0;
  if (flat)
    warn(
      '发现全帧恒值，请核对图像和采集范围。',
      'A constant volume was found. Check the image and coverage.',
    );
  if (functional(kind)) {
    const snr = temporalSnr(data, volume, nt);
    if (snr.n) add('平均时间信噪比', 'Mean voxel tSNR', format(snr.avg));
    add('计算 tSNR 的体素', 'Voxels used for tSNR', snr.n + ' / ' + volume);
    // Center on the actual frame means, avoiding apparent variation for a spatial
    // rearrangement with exactly the same mean in every frame.
    const center = signal.reduce((m, v, i) => m + (v - m) / (i + 1), 0);
    const sd = Math.sqrt(signal.reduce((sum, v) => sum + (v - center) ** 2, 0) / (nt - 1));
    add('逐帧均值的时间标准差', 'Temporal SD of frame means', format(sd) + ' a.u.');
    add('相邻帧差的最大均方根', 'Peak frame difference RMS', format(peak) + ' a.u.');
    if (peakFrame) add('最大帧差对应帧', 'Peak frame pair', peakFrame - 1 + ' ~ ' + peakFrame);
    if (!peak) {
      blocked = true;
      warn('各帧完全相同，请检查时间序列。', 'All frames are identical. Check the time series.');
    }
    if (tr) add('标称采样间隔', 'Nominal frame interval', format(tr) + ' s');
    else warn('时间单位未标明，按帧序号展示。', 'Time units are absent. Values are shown by frame.');
    warn(
      'tSNR 只统计时间均值为正且有波动的体素，采用样本标准差。未经头动校正。',
      'tSNR uses sample SD for fluctuating voxels with positive mean. No motion correction.',
    );
    if (kind === 'task') warn('未纳入任务设计，不推断激活。', 'No task design or activation analysis.');
    else
      warn('仅描述时间稳定性，未分析功能连接。', 'Temporal stability only. No connectivity analysis.');
  } else if (kind === 'pet') {
    const pos = nonzero - neg;
    add('正值占比', 'Positive samples', percent(pos, data.length));
    if (pos) add('正值均值', 'Mean of positive samples', format(positiveSum / pos) + ' a.u.');
    add('负值占比', 'Negative samples', percent(neg, data.length));
    if (!pos) {
      blocked = true;
      warn('无正值，请核对数据与强度缩放。', 'No positive samples. Check data and scaling.');
    }
    warn(
      '缺少示踪剂、计量与校正信息，数值仅用于信号检查，未计算 SUV。',
      'Tracer, dose and correction details are unavailable. Signal checks only. No SUV computed.',
    );
  } else {
    add('非空层数', 'Slices with nonzero signal', nz - emptySlices + ' / ' + nz);
    add('非零体素数', 'Nonzero voxels', nonzero);
    warn(
      '非零范围仅描述文件内容，未做组织分割或体积测量。',
      'Nonzero signal describes file content only. No tissue segmentation or volumetry.',
    );
  }
  add('网格与帧数', 'Grid and frames', shape.join(' × '));
  if (spacing.every((v) => v > 0))
    add('体素间距', 'Voxel spacing', spacing.map(format).join(' × ') + ' mm');
  else warn('空间单位未知，未换算体素间距。', 'Unknown spatial units. Voxel spacing omitted.');
  add('强度范围', 'Intensity range', format(lo) + ' ~ ' + format(hi) + ' a.u.');
  add('全网格均值', 'Grid mean', format(mean) + ' a.u.');
  add('全网格标准差', 'Grid SD', format(Math.sqrt(m2 / data.length)) + ' a.u.');
  add('非零值占比', 'Nonzero samples', percent(nonzero, data.length));
  add('恒值帧数', 'Constant volumes', flat);
  warn(
    '全网格统计含背景。预览按首帧中间层的存储方向显示。',
    'Grid statistics include background. Preview uses the first volume’s middle slice in storage order.',
  );
  return { metrics, warnings, plot: profile(signal, nt), slice: preview(data, nx, ny, nz), blocked };
}
