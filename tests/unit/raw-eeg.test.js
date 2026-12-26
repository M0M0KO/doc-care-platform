import test from 'node:test';
import assert from 'node:assert/strict';
import { analyzeEeg, eegExample } from '../../src/features/raw/eeg.js';

function set(file, offset, value, width = 8) {
  file.set(new TextEncoder().encode(String(value).padEnd(width)), offset);
  return file;
}
const value = (result, label) => result.metrics.find(([, name]) => name.startsWith(label))[2];
const near = (s, expected, epsilon = 0.02) => assert.ok(Math.abs(parseFloat(s) - expected) < epsilon, s);

test('EDF 混合电压单位的两路正弦波经校准和 Hann 频谱积分，功率与振幅平方相符', () => {
  const bytes = eegExample();
  // Exercise nonzero byte offsets, as when decoding one file in a larger buffer.
  const buffer = new Uint8Array(bytes.length + 15);
  buffer.set(bytes, 8);
  const view = buffer.subarray(8, -7);
  const r = analyzeEeg(view);
  assert.deepEqual(view, bytes);
  assert.equal(r.blocked, false);
  assert.deepEqual(r.warnings, []);
  assert.equal(value(r, 'Used'), '2 / 2');
  assert.equal(value(r, 'Mean usable'), '12 s');
  assert.equal(value(r, 'Usable windows'), '22');
  assert.equal(value(r, 'Peak'), '10 Hz');
  near(value(r, '[4, 8)'), 6 ** 2 / 2);
  near(value(r, '[8, 13)'), (20 ** 2 + 12 ** 2) / 4);
  assert.equal(r.plot.unit, 'µV²/Hz');
  assert.equal(r.plot.values.length, 79);
  assert.equal(r.plot.labels.at(-1), '39.5');
  near(r.plot.values.reduce((a, b) => a + b, 0) * 0.5, 154);
  assert.ok(r.plot.values.every((v) => Number.isFinite(v) && v >= 0));
});

test('非 2 的幂采样率、跨记录窗口与直流偏移仍保留频率和信号功率', () => {
  // 24 half-second EDF records, 250 Hz. The transform pads 500 samples to 512.
  const file = new Uint8Array(768 + 24 * 2 * 125 * 2);
  file.set(eegExample().subarray(0, 768));
  set(file, 236, 24);
  set(file, 244, '0.5');
  set(file, 688, 125);
  set(file, 696, 125);
  const data = new DataView(file.buffer);
  let meanSquare = 0;
  for (let r = 0; r < 24; r++)
    for (let channel = 0; channel < 2; channel++)
      for (let i = 0; i < 125; i++) {
        const v = 4200 + 1600 * Math.sin((2 * Math.PI * 20 * (r * 125 + i)) / 250);
        meanSquare += ((Math.round(v) - 4200) / 100) ** 2 / (24 * 2 * 125);
        data.setInt16(768 + 2 * ((r * 2 + channel) * 125 + i), Math.round(v), true);
      }
  const result = analyzeEeg(file);
  assert.equal(result.blocked, false);
  near(value(result, 'Peak'), 20, 0.25);
  near(value(result, '[13, 30)'), meanSquare, 0.001);
  assert.equal(value(result, 'Mean usable'), '12 s');
  assert.equal(value(result, 'Usable windows'), '22');
  assert.ok(result.plot.values.length <= 160);
});

test('EDF+C 只读取首个计时标记并跳过注释，不带出原始标签、姓名、注释或单位外自由文本', () => {
  const data = eegExample();
  set(data, 8, 'NAME_PRIVATE', 80);
  set(data, 88, 'RECORD_PRIVATE', 80);
  set(data, 192, 'EDF+C', 44);
  set(data, 256, 'EEG XYZ_PRIVATE', 16);
  set(data, 272, 'EDF Annotations', 16);
  for (let i = 0; i < 12; i++) {
    const offset = 768 + 512 * i + 256;
    data.fill(0, offset, offset + 256);
    const tal = '+' + i + '.125\x14\x14\x00+' + i + '.25\x14NOTE_PRIVATE\x14\x00';
    data.set(new TextEncoder().encode(tal), offset);
  }
  const result = analyzeEeg(data);
  assert.equal(value(result, 'Used'), '1 / 1');
  near(value(result, '[8, 13)'), 20 ** 2 / 2);
  assert.doesNotMatch(JSON.stringify(result), /PRIVATE|Annotations|XYZ/);
  assert.ok(result.warnings.length);
  data[768 + 512 + 256 + 1] = 51;
  assert.throws(() => analyzeEeg(data), /Non-contiguous/);
  assert.throws(() => analyzeEeg(set(data, 192, 'EDF+D', 44)), /Continuous/);
});

test('平直秒、限幅秒和重叠窗口按通道统计，所有窗口不合格时不生成主峰', () => {
  const data = eegExample();
  // One bad second in channel 1 eliminates two overlapping frames, not four seconds of coverage.
  data.fill(0, 768 + 4 * 512, 768 + 4 * 512 + 256);
  new DataView(data.buffer).setInt16(768 + 8 * 512 + 256, 32767, true);
  const r = analyzeEeg(data);
  assert.equal(value(r, 'Flat'), '1 / 1');
  assert.equal(value(r, 'Usable windows'), '18');
  assert.equal(value(r, 'Mean usable'), '11 s');
  near(value(r, '[8, 13)'), 136);
  for (let i = 0; i < 12; i++) data.fill(0, 768 + i * 512, 768 + i * 512 + 256);
  const one = analyzeEeg(data);
  assert.equal(value(one, 'Used'), '1 / 2');
  near(value(one, '[8, 13)'), 72);
  const none = analyzeEeg(data.fill(0, 768));
  assert.equal(none.blocked, true);
  assert.deepEqual(none.plot.values, []);
  assert.ok(none.warnings.length > 0);
  assert.ok(!JSON.stringify(none).includes('Peak'));
});

test('纯带外信号不会将浮点舍入噪声标作主峰', () => {
  const file = eegExample();
  const view = new DataView(file.buffer);
  // Alternating samples place all the energy at 64 Hz, well above the display band.
  for (let i = 768; i < file.length; i += 2) view.setInt16(i, i % 4 ? 1000 : -1000, true);
  const result = analyzeEeg(file);
  assert.equal(result.blocked, true);
  assert.equal(value(result, 'Usable windows'), '22');
  assert.ok(!JSON.stringify(result).includes('Peak'));
});

test('拒绝截断、非法采样率、伪造长度、无 EEG、无效电压、数字越界和未知记录数', () => {
  const data = eegExample();
  for (const damaged of [
    null,
    data.subarray(1),
    data.subarray(0, -1),
    set(data.slice(), 184, 512),
    set(data.slice(), 236, -1),
    set(data.slice(), 244, 0),
    set(data.slice(), 252, 129, 4),
    set(data.slice(), 688, '1e8'),
    set(data.slice(), 448, 'mg'),
    set(data.slice(), 464, 327.67),
    set(data.slice(), 496, 0),
    set(data.slice(), 512, 99999),
    set(data.slice(), 192, 'EDF+C', 44),
    set(set(data.slice(), 256, 'ECG 1', 16), 272, 'EOG 1', 16),
    set(data.slice(0, 768 + 512), 236, 1),
    set(set(data.slice(), 688, 127), 696, 129),
  ])
    assert.throws(() => analyzeEeg(damaged));
});
