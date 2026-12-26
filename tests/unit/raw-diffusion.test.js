import assert from 'node:assert/strict';
import test from 'node:test';
import { analyzeDiffusion, diffusionExample } from '../../src/features/raw/diffusion.js';

const run = (image) => analyzeDiffusion(image, image.bval, image.bvec);
const metric = (result, key) => result.metrics.find((row) => row[1] === key)?.[2];
const close = (value, expected, tol = 0.0001) =>
  assert.ok(Math.abs(value - expected) < tol, `${value} vs ${expected}`);
const axis = [
  [1, 0, 0],
  [0, 1, 0],
  [0, 0, 1],
];
const base = [0, 0, 0];
const a = 1 / Math.sqrt(2);
const directions = [base, ...axis, [a, a, 0], [a, 0, a], [0, a, a]];
function gradientFile(vectors) {
  return [0, 1, 2].map((i) => vectors.map((row) => row[i]).join('\t')).join('\r\n');
}

function singleVoxel(attenuations) {
  return {
    shape: [1, 1, 1, 7],
    data: Float32Array.from([1000, ...attenuations.map((d) => 1000 * Math.exp(-d))]),
    bval: '0 1e3 1000 1000 1000 1000 1000',
    bvec: gradientFile(directions),
  };
}

test('DWI 虚构椭球按体积计算方向 ADC、FA、MD，背景排除，保留原体积序号', () => {
  const result = run(diffusionExample());
  assert.equal(result.blocked, false);
  assert.equal(metric(result, 'Positive voxels throughout'), '1336 / 3840');
  assert.equal(metric(result, 'Positive definite tensors'), '1336');
  assert.equal(metric(result, 'Baseline / weighted volumes'), '2 / 9');
  assert.equal(result.plot.unit, '10⁻³ mm²/s');
  assert.deepEqual(result.plot.labels, ['2', '3', '4', '5', '6', '8', '9', '10', '11']);
  [1.5, 0.6, 0.3, 1.05, 1.05, 0.9, 0.9, 0.45, 0.45].forEach((d, i) => close(result.plot.values[i], d));
  close(parseFloat(metric(result, 'Mean MD')), 0.8);
  close(parseFloat(metric(result, 'ADC fit RMSE')), 0);
  const expectedFA = Math.sqrt(
    (0.9 ** 2 + 0.3 ** 2 + 1.2 ** 2) / (2 * (1.5 ** 2 + 0.6 ** 2 + 0.3 ** 2)),
  );
  close(Number(metric(result, 'Mean FA')), expectedFA);
});

test('DWI 独立构造各向同性和带非对角项的旋转张量，方向均值与 MD 可不同', () => {
  const isotropic = run(singleVoxel(Array(6).fill(0.75)));
  close(Number(metric(isotropic, 'Mean FA')), 0);
  close(parseFloat(metric(isotropic, 'Mean MD')), 0.75);
  // Principal values 1.4, 0.6, 0.4 rotated 45 degrees in the xy plane.
  const rotated = run(singleVoxel([1, 1, 0.4, 1.4, 0.7, 0.7]));
  close(parseFloat(metric(rotated, 'Mean MD')), 0.8);
  close(parseFloat(metric(rotated, 'Mean directional ADC')), 5.2 / 6);
  close(Number(metric(rotated, 'Mean FA')), Math.sqrt(0.84 / 2.48));
  assert.equal(metric(rotated, 'ADC fit RMSE'), undefined);
});

test('DWI 多个基线在每个体素内先取均值，多个 b 值不合并拟合', () => {
  const data = {
    shape: [2, 1, 1, 4],
    data: new Float32Array([900, 2000, 500, 1000, 1100, 2000, 250, 500]),
    bval: '0 1000 0 2000',
    bvec: gradientFile([base, axis[0], base, axis[1]]),
  };
  const out = run(data);
  assert.equal(out.blocked, false);
  out.plot.values.forEach((v) => close(v, Math.log(2)));
  assert.equal(metric(out, 'Distinct positive b-values'), '2');
  assert.equal(metric(out, 'Mean directional ADC'), undefined);
  assert.equal(metric(out, 'Mean FA'), undefined);
  assert.match(out.warnings.flat().join(' '), /多个非零 b/);
});

test('DWI 反向重复和近共线梯度不做 DTI，非正定张量或无衰减时标记阻断', () => {
  for (const eps of [0, 1e-8]) {
    const image = singleVoxel(Array(6).fill(0.75));
    image.bvec = gradientFile([base, ...axis, [-1, eps, 0], [0, -1, eps], [eps, 0, -1]]);
    const result = run(image);
    assert.equal(result.blocked, false);
    assert.equal(metric(result, 'Mean FA'), undefined);
    assert.match(result.warnings.flat().join(' '), /独立方向不足/);
  }
  for (const series of [Array(6).fill(0), Array(6).fill(-0.5), [1, 1, 1, 3, 1, 1]]) {
    const rejected = run(singleVoxel(series));
    assert.equal(rejected.blocked, true);
    assert.equal(metric(rejected, 'Mean FA'), undefined);
    assert.equal(metric(rejected, 'Mean MD'), undefined);
    assert.equal(metric(rejected, 'Positive definite tensors'), '0');
  }
});

test('DWI 不接受维度或梯度错误、缺基线、非数和全零图像，不返回输入中的标识', () => {
  const ok = singleVoxel(Array(6).fill(1));
  for (const extra of [
    { shape: [1, 1, 1] },
    { shape: [1, 1, 1, 1] },
    { shape: [2, 1, 1, 7] },
    { bval: '' },
    { bval: '0 1000' },
    { bval: '1 2 3 4 5 6 7', bvec: gradientFile([axis[0], ...directions.slice(1)]) },
    { bval: '0 0 0 0 0 0 0' },
    { bval: '0 1 2 3 4 5 -6' },
    { bval: '0 1 2 3 4 5 Infinity' },
    { bval: '1e-999 1 2 3 4 5 6' },
    { bval: '0 1 2 3 4 5 0x10' },
    { bvec: null },
    { bvec: 'x'.repeat(262145) },
    { bvec: '1 2 3' },
    { bvec: gradientFile([base, base, ...directions.slice(2)]) },
    { bvec: gradientFile([[0.7, 0, 0], ...directions.slice(1)]) },
    { data: new Float32Array(7) },
    { data: new Float32Array(7).fill(NaN) },
  ])
    assert.throws(() => run({ ...ok, ...extra }), / \/ /);
  assert.throws(
    () => run({ ...ok, bval: '0 1000 1000 1000 1000 1000 PRIVATE' }),
    (e) => !e.message.includes('PRIVATE'),
  );
  assert.ok(!JSON.stringify(run({ ...ok, header: 'PRIVATE', name: 'PRIVATE' })).includes('PRIVATE'));
});

test('DWI 混合信号只将正定张量纳入 FA 和 MD，负信号体素从全部方向中排除', () => {
  const valid = singleVoxel(Array(6).fill(0.75));
  const indefinite = singleVoxel([1, 1, 1, 3, 1, 1]);
  const data = Float32Array.from(
    Array.from(valid.data).flatMap((v, k) => [v, indefinite.data[k], k === 4 ? -1 : 5]),
  );
  const out = run({ ...valid, shape: [3, 1, 1, 7], data });
  assert.equal(out.blocked, false);
  assert.equal(metric(out, 'Positive voxels throughout'), '2 / 3');
  assert.equal(metric(out, 'Positive definite tensors'), '1');
  close(parseFloat(metric(out, 'Mean MD')), 0.75);
  close(Number(metric(out, 'Mean FA')), 0);
  close(out.plot.values[3], (0.75 + 3) / 2);
  assert.match(out.warnings.flat().join(' '), /非正定/);
});

test('DWI 方向图限长但统计仍覆盖末尾，负 ADC 保留原值并告警', () => {
  const out = run({
    shape: [1, 1, 1, 201],
    data: new Float32Array([8, ...Array(199).fill(4), 16]),
    bval: ['0', ...Array(200).fill('1000')].join(' '),
    bvec: gradientFile([base, ...Array(200).fill(axis[0])]),
  });
  assert.equal(out.plot.values.length, 160);
  assert.equal(out.plot.labels.at(-1), '201');
  close(out.plot.values.at(-1), -Math.log(2));
  close(parseFloat(metric(out, 'Mean directional ADC')), (Math.log(2) * 198) / 200);
  assert.equal(metric(out, 'Measurements above baseline'), '1 / 200');
});
