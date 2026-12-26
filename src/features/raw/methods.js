export const methods = {
  eeg: { name: ['脑电 EEG', 'EEG'], scope: 'eeg', limit: 64, accept: '.edf' },
  structural: { name: ['结构 MRI', 'Structural MRI'], scope: 'structural' },
  rest: { name: ['静息态 fMRI', 'Resting fMRI'], scope: 'functional' },
  task: { name: ['任务态 fMRI', 'Task fMRI'], scope: 'functional' },
  diffusion: { name: ['弥散 MRI', 'Diffusion MRI'], scope: 'diffusion' },
  pet: { name: ['PET 影像', 'PET image'], scope: 'pet' },
};
// Lead with a few interpretable measurements. Always leave the full set available for review.
export function orderedMetrics(kind, metrics) {
  const priority =
    kind === 'eeg'
      ? ['Peak', 'Sample rate', 'Duration', 'Usable windows']
      : kind === 'diffusion'
        ? ['Mean FA', 'Mean MD', 'Mean directional ADC', 'Positive definite']
        : [];
  const rank = ([, key]) => {
    const index = priority.findIndex((prefix) => key.startsWith(prefix));
    return index < 0 ? priority.length : index;
  };
  return [...metrics].sort((a, b) => rank(a) - rank(b));
}
export const methodVersion = 'Local QC 1.0';
export const limitBytes = (kind) => (methods[kind].limit || 128) * 1024 * 1024;
export const sourceLabel = (sample, t) =>
  sample ? t('内置虚构样例', 'Built-in synthetic sample') : t('本机虚构文件', 'Local synthetic file');
export const caution = (kind, t) => {
  if (kind === 'eeg')
    return t(
      '频谱反映所选信号功率，未识别发作或意识状态。',
      'Signal power only. No seizure detection or inference of consciousness.',
    );
  if (kind === 'diffusion')
    return t(
      '按提供的梯度表计算，未进行运动、畸变校正或纤维追踪。',
      'Uses supplied gradients. No motion or distortion correction or tractography.',
    );
  if (kind === 'structural')
    return t(
      '全图指标，未进行组织分割、病变定位或脑容量测量。',
      'Image properties only. No segmentation, lesion detection or brain volume measurement.',
    );
  if (kind === 'pet')
    return t('按文件内强度统计，未计算 SUV。', 'File intensities only. No SUV calculation.');
  return t(
    '仅核对时间序列质量，未进行头动校正、功能连接或任务激活分析。',
    'Time series quality only. No motion correction, connectivity or task activation inference.',
  );
};
