import { methods, limitBytes } from './methods.js';
import { eegExample, analyzeEeg } from './eeg.js';
import { readNifti, encodeNifti, imageExample, analyzeImage } from './nifti.js';
import { analyzeDiffusion, diffusionExample } from './diffusion.js';

async function inputBytes(kind, file) {
  const limit = limitBytes(kind);
  const pattern = kind === 'eeg' ? /\.edf$/i : /\.nii(?:\.gz)?$/i;
  if (!file || !pattern.test(file.name) || !file.size || file.size > limit)
    throw Error('请检查文件格式和大小 / Check file type and size');
  if (!/\.gz$/i.test(file.name)) return new Uint8Array(await file.arrayBuffer());
  if (typeof DecompressionStream === 'undefined')
    throw Error('浏览器无法解压，请选择 .nii / Select an uncompressed .nii file');
  const reader = file.stream().pipeThrough(new DecompressionStream('gzip')).getReader();
  let length = 0;
  const chunks = [];
  try {
    while (true) {
      const { done, value } = await reader.read();
      if (done) break;
      length += value.length;
      if (length > limit) throw Error('Too large');
      chunks.push(value);
    }
  } catch {
    await reader.cancel().catch(() => {});
    throw Error('压缩文件损坏或解压后超过 128 MiB / Invalid gzip or expanded file exceeds 128 MiB');
  }
  const bytes = new Uint8Array(length);
  let pos = 0;
  for (const chunk of chunks) {
    bytes.set(chunk, pos);
    pos += chunk.length;
  }
  return bytes;
}
async function gradients(file, ext) {
  if (!file?.name?.toLowerCase().endsWith(ext) || !file.size || file.size > 256 * 1024)
    throw Error(
      '需配套的 .bval 和 .bvec，每项不超过 256 KiB / Add matching .bval and .bvec files up to 256 KiB each',
    );
  return file.text();
}

export async function compute({ kind, sample, file, bval, bvec }) {
  if (!Object.hasOwn(methods, kind) || typeof sample !== 'boolean')
    throw Error('请选择检查类型 / Choose a modality');
  let bytes, values, directions;
  if (kind === 'diffusion') {
    if (sample) {
      const phantom = diffusionExample();
      bytes = encodeNifti(phantom.shape, phantom.data);
      values = phantom.bval;
      directions = phantom.bvec;
    } else {
      values = await gradients(bval, '.bval');
      directions = await gradients(bvec, '.bvec');
    }
  }
  bytes ??= sample ? (kind === 'eeg' ? eegExample() : imageExample(kind)) : await inputBytes(kind, file);
  if (kind === 'eeg') return analyzeEeg(bytes);
  const image = readNifti(bytes);
  return kind === 'diffusion' ? analyzeDiffusion(image, values, directions) : analyzeImage(image, kind);
}
