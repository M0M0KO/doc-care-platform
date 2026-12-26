// NIfTI-1, single-file scalar volumes in storage order. See the NIfTI DFWG header:
// https://github.com/NIFTI-Imaging/nifti_clib/blob/master/niftilib/nifti1.h
const start = 352;
const byteLimit = 128 * 1024 * 1024;
const sampleLimit = 32 * 1024 * 1024;
const magic = [110, 43, 49, 0]; // n+1 followed by NUL
const scalars = {
  2: [1, 'getUint8'],
  4: [2, 'getInt16'],
  8: [4, 'getInt32'],
  16: [4, 'getFloat32'],
  64: [8, 'getFloat64'],
  256: [1, 'getInt8'],
  512: [2, 'getUint16'],
  768: [4, 'getUint32'],
};

function checkedCount(shape) {
  if (
    !Array.isArray(shape) ||
    shape.length !== 4 ||
    shape.some((n) => !Number.isInteger(n) || n <= 0 || n > 32767)
  )
    throw Error('影像维度无效 / Invalid image dimensions');
  const n = shape.reduce((a, b) => a * b, 1);
  if (n > sampleLimit) throw Error('影像超过 32 Mi 个采样值 / More than 32 Mi samples');
  return n;
}

// Only inspect section sizes. Do not decode text, identifiers or DICOM extensions.
function checkExtensions(view, little, offset) {
  if (!view.getUint8(348)) return;
  let pos = start;
  do {
    if (offset - pos < 16) throw Error('扩展头不完整 / Incomplete extension');
    const size = view.getInt32(pos, little);
    if (size < 16 || size % 16 || size > offset - pos || view.getInt32(pos + 4, little) < 0)
      throw Error('扩展头格式无效 / Invalid extension');
    pos += size;
  } while (pos < offset);
}

export function readNifti(bytes) {
  if (!(bytes instanceof Uint8Array) || bytes.length < start || bytes.length > byteLimit)
    throw Error(
      '需要完整的 NIfTI-1 文件，最大 128 MiB / Expected a complete NIfTI-1 file up to 128 MiB',
    );
  const view = new DataView(bytes.buffer, bytes.byteOffset, bytes.byteLength);
  const little = view.getInt32(0, true) === 348;
  if (view.getInt32(0, little) !== 348 || !magic.every((v, i) => bytes[344 + i] === v))
    throw Error('仅支持 NIfTI-1 单文件 / Expected a single NIfTI-1 file');
  const short = (at) => view.getInt16(at, little);
  const float = (at) => view.getFloat32(at, little);
  const rank = short(40);
  if (![3, 4].includes(rank) || ![0, 2001].includes(short(68)))
    throw Error('仅支持三维或四维标量序列 / Expected a 3D or 4D scalar image series');
  const shape = [short(42), short(44), short(46), rank === 4 ? short(48) : 1];
  const count = checkedCount(shape);
  const type = scalars[short(70)];
  if (!type || short(72) !== 8 * type[0])
    throw Error('不支持的数据类型或位深不匹配 / Unsupported type or inconsistent bit depth');
  const [width, method] = type;
  const offset = float(108);
  if (!Number.isInteger(offset) || offset < start || offset + count * width !== bytes.length)
    throw Error('数据偏移或文件长度不符 / Invalid voxel offset or file size');
  checkExtensions(view, little, offset);

  const units = bytes[123];
  const scale = [null, 1000, 1, 0.001][units & 7];
  const seconds = [null, 1, 0.001, 0.000001][units >> 3];
  if (scale === undefined || seconds === undefined)
    throw Error('单位无效或第四维不表示时间 / Invalid units or unsupported fourth axis');
  const spacing = [float(80), float(84), float(88)].map((value) => {
    if (!Number.isFinite(value) || value <= 0) throw Error('体素间距无效 / Invalid voxel spacing');
    return scale ? value * scale : null;
  });
  const interval = float(92);
  if (shape[3] > 1 && (!Number.isFinite(interval) || interval < 0 || (seconds && !interval)))
    throw Error('采样间隔无效 / Invalid sampling interval');
  const tr = shape[3] > 1 && seconds ? interval * seconds : null;
  const slope = float(112),
    intercept = slope === 0 ? 0 : float(116);
  if (!Number.isFinite(slope) || !Number.isFinite(intercept))
    throw Error('强度缩放参数无效 / Invalid intensity scaling');

  const data = new Float32Array(count);
  const read = view[method].bind(view);
  for (let i = 0; i < count; i++) {
    data[i] = read(offset + i * width, little) * (slope || 1) + intercept;
    if (!Number.isFinite(data[i]))
      throw Error('影像含非有限值或超出浮点范围 / Non-finite or out-of-range voxel');
  }
  return { shape, spacing, tr, data };
}

// Synthetic fixtures go through the same binary reader as a selected file.
export function encodeNifti(shape, data) {
  const count = checkedCount(shape);
  if (count !== data.length || start + count * 4 > byteLimit)
    throw Error('样例长度无效 / Invalid sample length');
  const bytes = new Uint8Array(start + count * 4);
  const view = new DataView(bytes.buffer);
  view.setInt32(0, 348, true);
  [shape[3] > 1 ? 4 : 3, ...shape, 1, 1, 1].forEach((n, i) => view.setInt16(40 + i * 2, n, true));
  view.setInt16(70, 16, true);
  view.setInt16(72, 32, true);
  [1, 2, 2, 2, 2, 1, 1, 1].forEach((n, i) => view.setFloat32(76 + i * 4, n, true));
  view.setFloat32(108, start, true);
  view.setFloat32(112, 1, true);
  view.setUint8(123, 10); // millimeters and seconds
  bytes.set(magic, 344);
  for (let i = 0; i < count; i++) view.setFloat32(start + i * 4, data[i], true);
  return bytes;
}
