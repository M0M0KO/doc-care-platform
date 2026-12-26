// FSL-order sidecars, as specified in the BIDS DWI gradient orientation section.
// Nothing read from a header, filename, or sidecar is copied into report text.
function table(text, rows, volumes) {
  if (typeof text !== 'string' || text.length > 262144 || !text.trim())
    throw Error(
      '需要配套的 bval 和 bvec，单个文件不超过 256 KiB / Supply both gradient files, up to 256 KiB each',
    );
  const lines = text.trim().split(/\r\n?|\n/);
  if (lines.length !== rows)
    throw Error('bval 应为一行，bvec 应为三行 / Expected one bval row and three bvec rows');
  return lines.map((line) => {
    const words = line.trim().split(/[ \t]+/);
    if (words.length !== volumes)
      throw Error('梯度表每行列数应与影像体积数相同 / Gradient columns must match the volume count');
    return words.map((word) => {
      const value = Number(word);
      if (
        !/^[+-]?(?:\d+\.?\d*|\.\d+)(?:e[+-]?\d+)?$/i.test(word) ||
        !Number.isFinite(value) ||
        (value === 0 && /[1-9]/.test(word.split(/[eE]/)[0]))
      )
        throw Error('梯度表中有无效数值 / Invalid gradient value');
      return value;
    });
  });
}

function gradients(bval, bvec, nt) {
  const [weights] = table(bval, 1, nt);
  const axes = table(bvec, 3, nt);
  const bases = [],
    weighted = [];
  weights.forEach((b, i) => {
    if (b < 0 || b > 1e6 || (b > 0 && b < 1))
      throw Error('支持 b=0 或 1 至 10⁶ s/mm² / Expected zero or a b-value from 1 to 10⁶ s/mm²');
    const vector = axes.map((axis) => axis[i]);
    const norm = Math.hypot(...vector);
    if (b === 0 && norm === 0) return bases.push(i);
    if (Math.abs(norm - 1) > 0.001)
      throw Error('方向须为单位向量，仅 b=0 可用零向量 / Expected unit vectors or zero for b=0');
    if (b === 0) return bases.push(i);
    const [x, y, z] = vector.map((v) => v / norm);
    weighted.push({ i, b, row: [x * x, y * y, z * z, 2 * x * y, 2 * x * z, 2 * y * z] });
  });
  if (!bases.length || !weighted.length)
    throw Error('至少需要一个 b=0 和一个弥散加权体积 / Supply at least one b=0 and one weighted volume');
  return { bases, weighted };
}

function dot(a, b) {
  let value = 0;
  for (let i = 0; i < a.length; i++) value += a[i] * b[i];
  return value;
}

// One thin QR for the acquisition. Each column of R^-1 Q^T maps a measured
// directional ADC into the six unique coefficients of a symmetric tensor.
function tensorFit(weighted) {
  if (weighted.length < 6) return null;
  const q = [];
  const r = Array.from({ length: 6 }, () => new Float64Array(6));
  for (let j = 0; j < 6; j++) {
    const col = Float64Array.from(weighted, ({ row }) => row[j]);
    for (let k = 0; k < j; k++) {
      r[k][j] = dot(q[k], col);
      for (let i = 0; i < col.length; i++) col[i] -= r[k][j] * q[k][i];
    }
    r[j][j] = Math.sqrt(dot(col, col));
    if (r[j][j] < 1e-6 * Math.sqrt(weighted.length)) return null;
    q.push(col.map((v) => v / r[j][j]));
  }
  for (let j = 5; j >= 0; j--) {
    let gain = 0;
    for (let i = 0; i < weighted.length; i++) {
      for (let k = j + 1; k < 6; k++) q[j][i] -= r[j][k] * q[k][i];
      q[j][i] /= r[j][j];
      gain += Math.abs(q[j][i]);
    }
    if (gain > 1e4) return null; // Avoid excessive amplification of input rounding.
  }
  return q;
}

// The positive-definite test uses leading principal minors. Frobenius norm
// and trace give the same FA and MD as the eigenvalue definitions.
function tensorStats(matrix, weighted, signal) {
  const d = new Float64Array(6);
  let count = 0,
    fa = 0,
    md = 0,
    residual = 0;
  function add() {
    for (let i = 0; i < 6; i++) d[i] = dot(matrix[i], signal);
    const [x, y, z, xy, xz, yz] = d;
    const det = x * y * z + 2 * xy * xz * yz - x * yz * yz - y * xz * xz - z * xy * xy;
    if (x <= 0 || x * y - xy * xy <= 0 || det <= 0) return;
    const mean = (x + y + z) / 3;
    const cross = 2 * (xy * xy + xz * xz + yz * yz);
    const variance = (x - mean) ** 2 + (y - mean) ** 2 + (z - mean) ** 2 + cross;
    fa += Math.sqrt((1.5 * variance) / (x * x + y * y + z * z + cross));
    md += mean;
    count++;
    if (weighted.length > 6) {
      for (let i = 0; i < weighted.length; i++) residual += (signal[i] - dot(weighted[i].row, d)) ** 2;
    }
  }
  function report(metrics) {
    metrics.push(['正定张量体素数', 'Positive definite tensors', String(count)]);
    if (count) {
      metrics.push(
        ['平均 FA', 'Mean FA', (fa / count).toFixed(4)],
        ['平均 MD', 'Mean MD', diffusivity(md / count)],
      );
      if (weighted.length > 6)
        metrics.push([
          '方向 ADC 拟合误差',
          'ADC fit RMSE',
          diffusivity(Math.sqrt(residual / (count * weighted.length))),
        ]);
    }
    return count;
  }
  return { add, report };
}

const unit = '10⁻³ mm²/s';
const diffusivity = (value) => (value * 1000).toFixed(4) + ' × ' + unit;

export function analyzeDiffusion(image, bval, bvec) {
  const { shape, data } = image || {};
  if (
    !Array.isArray(shape) ||
    shape.length !== 4 ||
    !shape.every((n) => Number.isSafeInteger(n) && n > 0) ||
    shape[3] < 2 ||
    shape[3] > 4096 ||
    !(data instanceof Float32Array) ||
    data.length !== shape.reduce((a, b) => a * b) ||
    data.length > 32 * 1024 * 1024
  )
    throw Error('需要 2 至 4096 个体积的四维 DWI 序列 / Expected a 4D DWI with 2–4096 volumes');
  const nt = shape[3],
    n = data.length / nt;
  const { bases, weighted } = gradients(bval, bvec, nt);
  const shells = [...new Set(weighted.map(({ b }) => b))].sort((a, b) => a - b);
  const matrix = shells.length === 1 && tensorFit(weighted);
  const adc = new Float64Array(weighted.length);
  const sums = new Float64Array(weighted.length);
  const stats = matrix ? tensorStats(matrix, weighted, adc) : null;
  let included = 0,
    increases = 0,
    positive = 0;
  // Use a common set of voxels across all directions. A signal mask is
  // deliberately not presented as an anatomical segmentation.
  for (const value of data)
    if (!Number.isFinite(value)) throw Error('序列含非有限数值 / Non-finite DWI signal');
  voxel: for (let v = 0; v < n; v++) {
    let baseline = 0;
    for (const i of bases) {
      const s = data[i * n + v];
      if (s <= 0) continue voxel;
      baseline += s;
    }
    baseline /= bases.length;
    for (let j = 0; j < weighted.length; j++) {
      const { i, b } = weighted[j];
      const s = data[i * n + v];
      if (s <= 0) continue voxel;
      adc[j] = Math.log(baseline / s) / b;
    }
    included++;
    for (let j = 0; j < adc.length; j++) {
      sums[j] += adc[j];
      if (adc[j] < 0) increases++;
      if (adc[j] > 0) positive++;
    }
    stats?.add();
  }
  if (!included)
    throw Error('没有跨全部体积均为正信号的体素 / No voxels with positive signal throughout');
  const metrics = [
    ['图像维度', 'Image dimensions', shape.join(' × ')],
    ['基线 / 加权体积', 'Baseline / weighted volumes', bases.length + ' / ' + weighted.length],
    ['非零 b 值种类', 'Distinct positive b-values', String(shells.length)],
    [
      '非零 b 值',
      'Positive b-values',
      (shells.length === 1 ? shells[0] : shells[0] + '–' + shells.at(-1)) + ' s/mm²',
    ],
    ['全程正信号体素', 'Positive voxels throughout', included + ' / ' + n],
    [
      '信号高于基线的测量',
      'Measurements above baseline',
      increases + ' / ' + included * weighted.length,
    ],
  ];
  const warnings = [
    [
      '仅汇总各体积均为正信号的体素，未分割脑区。请核对梯度与图像的对应关系。',
      'All-positive voxels only. No brain masking. Verify gradient alignment.',
    ],
  ];
  let blocked = positive === 0;
  if (increases)
    warnings.push([
      '部分加权信号高于基线，保留了负 ADC 值。',
      'Some signals exceed baseline. Negative ADCs were retained.',
    ]);
  if (blocked)
    warnings.push(['未观察到弥散信号衰减，请核对序列。', 'No signal attenuation. Check the series.']);
  if (shells.length === 1) {
    metrics.push([
      '方向 ADC 均值',
      'Mean directional ADC',
      diffusivity(sums.reduce((a, b) => a + b) / (included * weighted.length)),
    ]);
    if (stats) {
      const count = stats.report(metrics);
      blocked ||= count === 0;
      if (weighted.length === 6)
        warnings.push([
          '仅有六个独立方向，缺少额外观测，无法用残差核对拟合。',
          'Six directions exactly determine the tensor. Residual checks are unavailable.',
        ]);
      if (count < included)
        warnings.push([
          '已排除非正定张量，FA 和 MD 只汇总正定张量。',
          'FA and MD exclude tensors that are not positive definite.',
        ]);
    } else
      warnings.push([
        '独立方向不足或梯度矩阵不稳定，仅计算方向 ADC。',
        'Insufficient independent directions or unstable design. Directional ADC only.',
      ]);
  } else
    warnings.push([
      '存在多个非零 b 值，仅展示逐体积 ADC，未合并拟合张量。',
      'Multiple b-values. Per-volume ADC only, without a pooled tensor fit.',
    ]);
  const samples = Math.min(160, weighted.length);
  if (samples < weighted.length)
    warnings.push([
      '图中等距抽取 160 个加权体积，统计包含全部体积。',
      'Plot shows 160 evenly spaced weighted volumes. Statistics use all volumes.',
    ]);
  const indices = Array.from({ length: samples }, (_, k) =>
    samples === 1 ? 0 : Math.round((k * (weighted.length - 1)) / (samples - 1)),
  );
  const plot = {
    title: ['各加权体积方向 ADC 均值', 'Directional ADC by weighted volume'],
    unit,
    values: indices.map((j) => (sums[j] * 1000) / included),
    labels: indices.map((j) => String(weighted[j].i + 1)),
  };
  return { metrics, warnings, plot, blocked };
}

export function diffusionExample() {
  // Two b=0 volumes and nine directions in a noise-free virtual ellipsoid.
  const a = Math.SQRT1_2;
  const directions = [
    [0, 0, 0],
    [1, 0, 0],
    [0, 1, 0],
    [0, 0, 1],
    [a, a, 0],
    [a, -a, 0],
    [0, 0, 0],
    [a, 0, a],
    [a, 0, -a],
    [0, a, a],
    [0, a, -a],
  ];
  const shape = [24, 20, 8, directions.length];
  const [nx, ny, nz] = shape,
    n = nx * ny * nz;
  const data = new Float32Array(n * directions.length);
  const weights = directions.map(([x, y, z]) => (x || y || z ? 1000 : 0));
  directions.forEach(([gx, gy, gz], t) => {
    const attenuation = Math.exp(-weights[t] * (0.0015 * gx * gx + 0.0006 * gy * gy + 0.0003 * gz * gz));
    for (let z = 0; z < nz; z++)
      for (let y = 0; y < ny; y++)
        for (let x = 0; x < nx; x++) {
          const r = ((x - 11.5) / 10) ** 2 + ((y - 9.5) / 8) ** 2 + ((z - 3.5) / 4) ** 2;
          if (r < 1) data[t * n + (z * ny + y) * nx + x] = (1000 - 100 * r) * attenuation;
        }
  });
  const bval = weights.join(' ');
  const bvec = [0, 1, 2].map((k) => directions.map((v) => v[k]).join(' ')).join('\n');
  return { shape, data, bval, bvec };
}
