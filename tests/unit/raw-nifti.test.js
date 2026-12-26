import test from 'node:test';
import assert from 'node:assert/strict';
import { analyzeImage, encodeNifti, imageExample, readNifti } from '../../src/features/raw/nifti.js';

const input = (shape, values) => readNifti(encodeNifti(shape, Float32Array.from(values)));
const valueOf = (result, key) => result.metrics.find(([name]) => name === key)[2];

// Independent big-endian int16 image, byte subview, two extensions and private text.
// None of its text fields may influence the result.
function independent() {
  const bytes = new Uint8Array(412).subarray(9, 401);
  const view = new DataView(bytes.buffer, bytes.byteOffset, bytes.length);
  view.setInt32(0, 348);
  [4, 2, 1, 1, 2].forEach((size, i) => view.setInt16(40 + 2 * i, size));
  view.setInt16(70, 4);
  view.setInt16(72, 16);
  [500, 800, 2500, 1500].forEach((size, i) => view.setFloat32(80 + 4 * i, size));
  view.setFloat32(108, 384);
  view.setFloat32(112, -2);
  view.setFloat32(116, 4);
  view.setUint8(123, 19);
  bytes.set(new TextEncoder().encode('PRIVATE_HEADER'), 148);
  bytes.set([110, 43, 49, 0, 1], 344);
  for (const at of [352, 368]) {
    view.setInt32(at, 16);
    view.setInt32(at + 4, 2);
    bytes.set(new TextEncoder().encode('PRIVATE'), at + 8);
  }
  [-1, 0, 1, 2].forEach((v, i) => view.setInt16(384 + 2 * i, v));
  return { bytes, view };
}

test('大端 NIfTI 正确定位体素，应用负斜率与单位换算，舍弃所有私有文本', () => {
  const { bytes, view } = independent();
  const image = readNifti(bytes);
  assert.deepEqual(image.shape, [2, 1, 1, 2]);
  assert.deepEqual(image.spacing, [0.5, 0.8, 2.5]);
  assert.equal(image.tr, 1.5);
  assert.deepEqual([...image.data], [6, 4, 2, 0]);
  const report = analyzeImage(image, 'rest');
  assert.deepEqual(report.plot.values, [5, 1]);
  assert.ok(!JSON.stringify([image, report]).includes('PRIVATE'));
  view.setFloat32(112, 0);
  view.setUint8(123, 0);
  const unscaled = readNifti(bytes);
  assert.deepEqual([...unscaled.data], [-1, 0, 1, 2]);
  assert.deepEqual(unscaled.spacing, [null, null, null]);
  assert.equal(unscaled.tr, null);
});

test('按标量类型和位深读取，浮点数据应用缩放后检查 Float32 可表示范围', () => {
  for (const [type, setter, width, v] of [
    [2, 'setUint8', 1, 255],
    [256, 'setInt8', 1, -125],
    [4, 'setInt16', 2, -30000],
    [512, 'setUint16', 2, 54000],
    [8, 'setInt32', 4, -20000000],
    [768, 'setUint32', 4, 3000000000],
    [16, 'setFloat32', 4, -0.125],
    [64, 'setFloat64', 8, 0.125],
  ]) {
    const bytes = new Uint8Array(352 + width);
    bytes.set(encodeNifti([1, 1, 1, 1], [0]).slice(0, 352));
    const view = new DataView(bytes.buffer);
    view.setInt16(70, type, true);
    view.setInt16(72, width * 8, true);
    view.setFloat32(112, 2, true);
    view.setFloat32(116, 3, true);
    view[setter](352, v, true);
    assert.equal(readNifti(bytes).data[0], Math.fround(v * 2 + 3));
    if (type === 64) {
      view.setFloat64(352, Number.MAX_VALUE, true);
      assert.throws(() => readNifti(bytes));
    }
  }
});

test('拒绝错位、截断、非法扩展、异常体量、非标量和非有限数据', () => {
  const bad = [
    (v) => v.setInt32(0, 540),
    (v) => v.setUint8(345, 105),
    (v) => v.setInt16(40, 5),
    (v) => v.setInt16(44, 0),
    (v) => v.setInt16(46, -1),
    (v) => v.setInt16(68, 1002),
    (v) => v.setInt16(70, 32),
    (v) => v.setInt16(72, 32),
    (v) => v.setFloat32(80, 0),
    (v) => v.setFloat32(92, Infinity),
    (v) => v.setFloat32(108, 0),
    (v) => v.setFloat32(108, 384.25),
    (v) => v.setFloat32(112, NaN),
    (v) => v.setFloat32(116, Infinity),
    (v) => v.setUint8(123, 34),
    (v) => v.setInt32(352, -16),
    (v) => v.setInt32(368, 32),
    (v) => v.setInt32(372, -1),
    (v) => {
      v.setInt16(42, 32767);
      v.setInt16(44, 32767);
    },
    (v) => {
      v.setFloat32(112, 3e38);
      v.setInt16(384, 5);
    },
  ];
  for (const corrupt of bad) {
    const { view, bytes } = independent();
    corrupt(view);
    assert.throws(() => readNifti(bytes), Error, String(corrupt));
  }
  assert.throws(() => readNifti(independent().bytes.slice(0, 391)));
  assert.throws(() => readNifti(new Uint8Array(351)));
  assert.throws(() => input([2, 1, 1, 1], [0, NaN]));
});

test('结构影像按存储顺序统计覆盖范围、逐层均值与中央预览，不自动分割', () => {
  const image = input([2, 2, 3, 1], [0, 0, 0, 0, 1, 2, 3, 4, 4, 3, 2, 1]);
  const report = analyzeImage(image, 'structural');
  assert.equal(report.blocked, false);
  assert.equal(valueOf(report, '非空层数'), '2 / 3');
  assert.equal(valueOf(report, '非零体素数'), '8');
  assert.deepEqual(report.plot.values, [0, 2.5, 2.5]);
  assert.deepEqual(report.slice, { width: 2, height: 2, pixels: [0, 85, 170, 255] });
  assert.throws(() => analyzeImage(image, 'rest'));
  assert.equal(analyzeImage(input([2, 1, 1, 1], [0, 0]), 'structural').blocked, true);
});

test('静息和任务影像逐体素计算时间信噪比，零与恒值体素不参与比值', () => {
  const image = input([4, 1, 1, 3], [0, 1, 10, 8, 0, 2, 12, 8, 0, 3, 14, 8]);
  for (const kind of ['rest', 'task']) {
    const r = analyzeImage(image, kind);
    assert.equal(r.blocked, false);
    assert.equal(valueOf(r, '平均时间信噪比'), '4'); // mean(2/1,12/2)
    assert.equal(valueOf(r, '计算 tSNR 的体素'), '2 / 4');
    assert.equal(valueOf(r, '逐帧均值的时间标准差'), '0.75 a.u.');
    assert.equal(valueOf(r, '相邻帧差的最大均方根'), '1.11803 a.u.');
    assert.deepEqual(r.plot.values, [4.75, 5.5, 6.25]);
  }
  assert.throws(() => analyzeImage(image, 'structural'));
  assert.equal(analyzeImage(input([2, 1, 1, 2], [0, 1, 0, 1]), 'rest').blocked, true);
  assert.equal(analyzeImage(input([2, 1, 1, 2], [0, 1, 0, 0]), 'task').blocked, true);
});

test('PET 明确区分零、正负值，全网格含背景，不输出 SUV 数值', () => {
  const r = analyzeImage(input([2, 1, 1, 2], [-1, 0, 3, 7]), 'pet');
  assert.equal(valueOf(r, '正值占比'), '50%');
  assert.equal(valueOf(r, '负值占比'), '25%');
  assert.equal(valueOf(r, '正值均值'), '5 a.u.');
  assert.equal(valueOf(r, '全网格均值'), '2.25 a.u.');
  assert.deepEqual(r.plot.values, [-0.5, 5]);
  assert.ok(!JSON.stringify(r.metrics).includes('SUV'));
  assert.equal(analyzeImage(input([2, 1, 1, 1], [-1, 0]), 'pet').blocked, true);
});

test('预览与分组曲线有界，后半段仍参与计算，四种虚构样例均通过同一文件解析', () => {
  const wide = Float32Array.from({ length: 200 * 480 }, (_, i) => (i % 200) + Math.floor(i / 200));
  const result = analyzeImage(input([200, 1, 1, 480], wide), 'task');
  assert.equal(result.plot.values.length, 160);
  assert.equal(result.plot.values.at(-1), 577.5);
  assert.equal(result.slice.width, 160);
  for (const kind of ['structural', 'rest', 'task', 'pet']) {
    const output = analyzeImage(readNifti(imageExample(kind)), kind);
    assert.equal(output.blocked, false);
    assert.ok(output.metrics.length <= 16);
    assert.ok(output.plot.values.every(Number.isFinite));
    assert.ok(output.slice.pixels.every((p) => Number.isInteger(p) && p >= 0 && p <= 255));
  }
});
