// Continuous, 16-bit EDF and EDF+C. Signal fields are stored in columns.
// https://www.edfplus.info/specs/edf.html and https://www.edfplus.info/specs/edfplus.html
const maxBytes = 64 * 1024 * 1024;
const voltage = { uV: 1, mV: 1000, V: 1e6 };
const invalid = () => {
  throw Error('EDF 头、记录长度或采样值无效 / Invalid EDF header, record length or sample');
};

function checkClock(bytes, position, length, start, elapsed) {
  // Inspect only the mandatory timekeeping prefix of the first annotation signal.
  let onset = '';
  const end = position + Math.min(length, 32);
  while (position < end && bytes[position] !== 20) onset += String.fromCharCode(bytes[position++]);
  if (position + 1 >= end || bytes[position + 1] !== 20 || !/^\+\d+(?:\.\d+)?$/.test(onset)) invalid();
  const time = Number(onset);
  if (
    (start === undefined && time >= 1) ||
    (start !== undefined && Math.abs(time - start - elapsed) > 1e-6)
  )
    throw Error('EDF+C 时间不连续 / Non-contiguous EDF+C recording');
  return start ?? time;
}

function readHeader(bytes) {
  if (!(bytes instanceof Uint8Array) || bytes.length < 512 || bytes.length > maxBytes)
    throw Error('请选择完整的 EDF 文件，最大 64 MiB / Select a complete EDF file up to 64 MiB');
  const field = (offset, width) => {
    let value = '';
    for (const c of bytes.subarray(offset, offset + width)) {
      if (c < 32 || c > 126) invalid();
      value += String.fromCharCode(c);
    }
    return value.trim();
  };
  const number = (offset, width, integer = false) => {
    const text = field(offset, width);
    if (!(integer ? /^[+-]?\d+$/ : /^[+-]?(?:\d+\.?\d*|\.\d+)(?:[Ee][+-]?\d+)?$/).test(text)) invalid();
    const value = Number(text);
    if (!Number.isFinite(value)) invalid();
    return value;
  };
  const header = number(184, 8, true),
    type = field(192, 44);
  if (field(0, 8) !== '0' || (type && !type.startsWith('EDF+C')))
    throw Error('仅支持连续的 16 位 EDF 或 EDF+C / Continuous 16-bit EDF or EDF+C required');
  const records = number(236, 8, true),
    duration = number(244, 8),
    count = number(252, 4, true);
  if (
    count < 1 ||
    count > 128 ||
    header !== (count + 1) * 256 ||
    bytes.length <= header ||
    records < 1 ||
    records > 1000000 ||
    duration <= 0
  )
    invalid();
  const channels = [];
  let clock,
    stride = 0,
    fs;
  for (let i = 0; i < count; i++) {
    const at = (column, width = 8) => 256 + count * column + width * i;
    const name = field(at(0, 16), 16),
      samples = number(at(216), 8, true);
    if (samples < 1) invalid();
    const offset = stride;
    stride += samples * 2;
    if (name === 'EDF Annotations') clock ??= { offset, length: samples * 2 };
    if (!/^EEG(?:\b|\d)/i.test(name)) continue;
    const unit = field(at(96), 8);
    if (!Object.hasOwn(voltage, unit))
      throw Error('EEG 电压单位应为 uV、mV 或 V / Expected uV, mV or V');
    const rate = samples / duration;
    if (
      rate < 80 ||
      rate > 4096 ||
      Math.abs(rate - Math.round(rate)) > 1e-7 ||
      (fs && fs !== Math.round(rate))
    )
      throw Error(
        '各 EEG 通道需相同的整数采样率 80–4096 Hz / All EEG channels need the same integer rate of 80–4096 Hz',
      );
    fs = Math.round(rate);
    const lo = number(at(120), 8, true),
      hi = number(at(128), 8, true);
    const min = number(at(104), 8),
      max = number(at(112), 8);
    if (
      lo < -32768 ||
      hi > 32767 ||
      lo >= hi ||
      min === max ||
      Math.max(Math.abs(min), Math.abs(max)) * voltage[unit] > 1e10
    )
      invalid();
    const gain = ((max - min) * voltage[unit]) / (hi - lo);
    if (Math.abs(gain) < 1e-12) invalid();
    channels.push({ offset, samples, lo, hi, gain });
  }
  if (stride * records !== bytes.length - header) invalid();
  if (!channels.length) throw Error('未找到标签以 EEG 开头的通道 / No channel with an EEG prefix');
  if (channels[0].samples * records < 2 * fs)
    throw Error('EEG 记录至少需要 2 秒 / At least 2 seconds of EEG required');
  if (type) {
    if (!clock) invalid();
    let start;
    for (let i = 0; i < records; i++)
      start = checkClock(bytes, header + i * stride + clock.offset, clock.length, start, i * duration);
  }
  return { header, records, stride, channels, fs, count };
}

// Welch PSD: de-mean, periodic Hann, 2 s frames at 1 s steps. Zero pad only for
// radix-2 FFT. Positive bins below Nyquist have twice the two-sided density.
function spectrum(fs) {
  const length = 2 * fs,
    n = 2 ** Math.ceil(Math.log2(length)),
    step = fs / n;
  const begin = Math.ceil(0.5 / step),
    end = Math.ceil(40 / step);
  const hann = Float64Array.from({ length }, (_, i) => 0.5 - 0.5 * Math.cos((2 * Math.PI * i) / length));
  const norm = hann.reduce((sum, x) => sum + x * x, 0);
  const scale = 2 / (fs * norm);
  const re = new Float64Array(n),
    im = new Float64Array(n),
    rev = new Uint16Array(n);
  const cos = new Float64Array(n / 2),
    sin = new Float64Array(n / 2);
  for (let i = 1; i < n; i++) rev[i] = (rev[i >> 1] >> 1) | ((i & 1) * (n / 2));
  for (let i = 0; i < n / 2; i++) {
    cos[i] = Math.cos((2 * Math.PI * i) / n);
    sin[i] = -Math.sin((2 * Math.PI * i) / n);
  }
  const frequencies = Array.from({ length: end - begin }, (_, i) => (i + begin) * step);
  function accumulate(frame, gain, sums) {
    let mean = 0;
    for (const v of frame) mean += v;
    mean /= length;
    re.fill(0);
    im.fill(0);
    // Demeaning cancels the physical calibration intercept.
    let energy = 0;
    for (let i = 0; i < length; i++) {
      const x = (frame[i] - mean) * gain * hann[i];
      re[rev[i]] = x;
      energy += x * x;
    }
    for (let span = 2; span <= n; span *= 2) {
      const half = span / 2;
      for (let base = 0; base < n; base += span)
        for (let i = 0; i < half; i++) {
          const a = base + i,
            b = a + half,
            k = (i * n) / span;
          const r = re[b] * cos[k] - im[b] * sin[k],
            j = re[b] * sin[k] + im[b] * cos[k];
          re[b] = re[a] - r;
          im[b] = im[a] - j;
          re[a] += r;
          im[a] += j;
        }
    }
    for (let i = begin; i < end; i++) sums[i - begin] += (re[i] ** 2 + im[i] ** 2) * scale;
    return energy / norm;
  }
  return { step, frequencies, accumulate };
}

function channelPSD(view, info, channel, fft) {
  const { header, records, stride, fs } = info;
  const { offset, samples, lo, hi, gain } = channel;
  const values = new Float64Array(fft.frequencies.length),
    frame = new Int16Array(fs * 2);
  let index = 0,
    min = Infinity,
    max = -Infinity,
    previousGood = false,
    previousUsed = false,
    usable = 0,
    allBands = 0,
    frames = 0;
  let flat = 0,
    clipped = 0;
  for (let r = 0; r < records; r++) {
    const position = header + r * stride + offset;
    for (let i = 0; i < samples; i++) {
      const v = view.getInt16(position + 2 * i, true);
      if (v < lo || v > hi) invalid();
      frame[index++] = v;
      min = Math.min(v, min);
      max = Math.max(v, max);
      if (index !== fs && index !== 2 * fs) continue;
      const good = min !== max && min > lo && max < hi;
      if (min === max) flat++;
      if (min === lo || max === hi) clipped++;
      const use = good && previousGood;
      if (use) {
        allBands += fft.accumulate(frame, gain, values);
        frames++;
        usable += previousUsed ? 1 : 2;
      }
      previousGood = good;
      previousUsed = use;
      if (index === 2 * fs) {
        frame.copyWithin(0, fs);
        index = fs;
      }
      min = Infinity;
      max = -Infinity;
    }
  }
  return { values, usable, frames, flat, clipped, allBands };
}

const compact = (x) => Number(x.toPrecision(6));
export function analyzeEeg(bytes) {
  const info = readHeader(bytes),
    { channels, fs, records, count } = info;
  const view = new DataView(bytes.buffer, bytes.byteOffset, bytes.byteLength);
  const fft = spectrum(fs),
    { frequencies, step } = fft;
  const duration = (records * channels[0].samples) / fs;
  const mean = new Float64Array(frequencies.length);
  let used = 0,
    allBands = 0,
    usable = 0,
    frames = 0,
    flat = 0,
    clipped = 0;
  for (const channel of channels) {
    const c = channelPSD(view, info, channel, fft);
    flat += c.flat;
    clipped += c.clipped;
    if (!c.frames) continue;
    used++;
    usable += c.usable;
    frames += c.frames;
    allBands += c.allBands / c.frames;
    for (let i = 0; i < mean.length; i++) mean[i] += c.values[i] / c.frames;
  }
  const warnings = [];
  if (count > channels.length)
    warnings.push([
      '仅处理标签以 EEG 开头的通道，已跳过其余信号和注释。',
      'Only EEG-prefixed signals included. Other signals and annotations skipped.',
    ]);
  if (!Number.isInteger(duration))
    warnings.push(['末尾不足 1 秒的片段未参与计算。', 'Trailing partial second excluded.']);
  if (flat || clipped)
    warnings.push([
      '包含整秒平直或触及量程边界的窗口已排除。',
      'Windows with a constant second or a sample at either digital limit excluded.',
    ]);
  const metrics = [
    ['方法', 'Method', 'Welch · Hann 2 s · 50%'],
    ['有效 / 识别 EEG 通道', 'Used / detected EEG channels', used + ' / ' + channels.length],
    ['采样率', 'Sample rate', fs + ' Hz'],
    ['记录时长', 'Duration', compact(duration) + ' s'],
    [
      '平均有效时长（全部 EEG 通道）',
      'Mean usable time (all EEG channels)',
      compact(usable / channels.length) + ' s',
    ],
    ['有效窗总数', 'Usable windows', String(frames)],
    ['平直 / 触及量程（通道秒）', 'Flat / at limits (channel-seconds)', flat + ' / ' + clipped],
  ];
  const plot = {
    title: ['平均功率谱密度（频率 Hz）', 'Mean PSD (frequency in Hz)'],
    unit: 'µV²/Hz',
    values: [],
    labels: [],
  };
  if (!used) {
    warnings.push([
      '没有可用的连续 2 秒窗，无法估计频谱。',
      'No usable 2-second window for a spectrum.',
    ]);
    return { metrics, warnings, plot, blocked: true };
  }
  // Avoid selecting a spurious peak when only FFT round-off is present in the display band.
  if (mean.reduce((sum, density) => sum + density * step, 0) <= Number.EPSILON * allBands) {
    warnings.push([
      '0.5 至 40 Hz 范围内没有可分辨的功率。',
      'No resolvable power in the displayed frequency band.',
    ]);
    return { metrics, warnings, plot, blocked: true };
  }
  const power = Array.from(mean, (v) => v / used);
  plot.labels = frequencies.map((f) => String(compact(f)));
  plot.values = power.map(compact);
  const peak = frequencies[power.indexOf(Math.max(...power))];
  metrics.push(['主峰（0.5 至 <40 Hz）', 'Peak (0.5 to <40 Hz)', compact(peak) + ' Hz']);
  const edges = [0.5, 4, 8, 13, 30, 40];
  for (let i = 1; i < edges.length; i++) {
    const low = edges[i - 1],
      high = edges[i];
    const total = power.reduce(
      (sum, v, k) => (frequencies[k] >= low && frequencies[k] < high ? sum + v * step : sum),
      0,
    );
    const band = '[' + low + ', ' + high + ') Hz';
    metrics.push([band + ' 平均功率', band + ' mean power', compact(total) + ' µV²']);
  }
  return { metrics, warnings, plot, blocked: false };
}

// Two deterministic sinusoidal signals with known amplitudes. Decode these
// bytes with the same code as a selected file, including voltage scaling.
export function eegExample() {
  const fs = 128,
    records = 12;
  const bytes = new Uint8Array(768 + 2 * records * fs * 2);
  const view = new DataView(bytes.buffer);
  let header = '';
  const field = (v, width = 8) => {
    header += String(v).padEnd(width);
  };
  field(0);
  field('X X X X', 80);
  field('Startdate 01-JAN-2026 X X X', 80);
  field('01.01.26');
  field('00.00.00');
  field(768);
  field('', 44);
  field(records);
  field(1);
  field(2, 4);
  for (const [width, a, b = a] of [
    [16, 'EEG F3', 'EEG F4'],
    [80, ''],
    [8, 'uV', 'mV'],
    [8, -327.68, -0.32768],
    [8, 327.67, 0.32767],
    [8, -32768],
    [8, 32767],
    [80, ''],
    [8, fs],
    [32, ''],
  ]) {
    field(a, width);
    field(b, width);
  }
  bytes.set(new TextEncoder().encode(header));
  for (let r = 0; r < records; r++)
    for (let c = 0; c < 2; c++)
      for (let i = 0; i < fs; i++) {
        const angle = (2 * Math.PI * i) / fs;
        const amplitude = (c ? 12 : 20) * Math.sin(10 * angle) + 6 * Math.sin(6 * angle);
        view.setInt16(768 + ((r * 2 + c) * fs + i) * 2, Math.round(amplitude * 100), true);
      }
  return bytes;
}
