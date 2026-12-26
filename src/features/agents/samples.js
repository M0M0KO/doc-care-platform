// Match the *whole* bundled report before showing a translated excerpt. An edited
// draft must never inherit the findings of a similarly named sample or sequence.
const excerpts = {
  clinical: [
    '脑外伤后第六周，正在住院康复。白天有自发睁眼，持续时间不一。',
    'Week six of inpatient rehabilitation after brain injury. Spontaneous eye opening varies in duration during the day.',
  ],
  eeg: [
    '脑电图以慢波为主。声音刺激后，部分时段可见短暂的背景节律变化。',
    'EEG shows predominantly slow activity. Brief changes in background rhythm follow sound stimulation in some trials.',
  ],
  pet: [
    'FDG-PET 报告记录双侧额顶叶葡萄糖代谢减低，右侧较明显。',
    'The FDG-PET report describes reduced glucose metabolism in both frontoparietal regions, more marked on the right.',
  ],
  mri: [
    '结构 MRI 可见双侧额叶损伤后改变。',
    'Structural MRI shows post-injury changes in both frontal lobes.',
  ],
  rest: [
    '静息态 fMRI 显示前后脑区信号同步性降低，部分片段受头动影响。',
    'Resting-state fMRI shows reduced synchrony between anterior and posterior regions, with motion in some segments.',
  ],
  task: [
    '任务态 fMRI 在听故事时记录到双侧听觉区信号变化。',
    'Task fMRI shows bilateral auditory region signal changes during a spoken story.',
  ],
};
const combined = [0, 1].map((i) =>
  [excerpts.mri[i], excerpts.rest[i], excerpts.task[i]].join(i ? ' ' : ''),
);

export function sampleExcerpt(row, source) {
  const key = row.key;
  if (!row.sample || !source.verified || source.level !== 'report') return null;
  if (
    ['mri', 'rest', 'task'].includes(key) &&
    source.id === 'draft-mri' &&
    combined.includes(source.summary)
  )
    return excerpts[key];
  if (source.id === 'draft-' + key && excerpts[key]?.includes(source.summary)) return excerpts[key];
  return null;
}

const translations = new Map([
  ['外伤性脑损伤', 'Traumatic brain injury'],
  ['交通事故', 'Traffic accident'],
  ['跌倒', 'Fall'],
  ['高处跌落', 'Fall from height'],
  ['碰撞伤', 'Collision'],
  ['机构照护', 'Facility care'],
  ['居家照护', 'Home care'],
  [
    '伤后第六周，白天间歇睁眼，已转入康复科。',
    'Week six after injury. Intermittent daytime eye opening. Transferred to rehabilitation.',
  ],
  ['本次用药清单见转科记录。', 'See the transfer record for the medication list.'],
  ['评估时未记录持续镇静。', 'No continuous sedation documented at assessment.'],
  ['已登记床旁康复训练时段。', 'Bedside rehabilitation times were recorded.'],
]);
export function clinicalValue(value, t) {
  return t(value, translations.get(value) ?? value);
}

export const simulatedScan = {
  t1: [
    '预置分割掩膜覆盖 160 层，2 层边缘已标记供复核。',
    'Preset segmentation spans 160 slices. Two edge slices are flagged for review.',
  ],
  t2: [
    '已在示例中将 32 层 T2 图像与 T1 对齐，保留叠加图供复核。',
    'The example aligns 32 T2 slices to T1 and includes an overlay for review.',
  ],
  diffusion: [
    '预置弥散序列含 64 个方向，2 个方向标为运动伪影，其余 62 个用于示例张量拟合。',
    'The preset includes 64 diffusion directions. Two are flagged for motion and 62 remain in the example fit.',
  ],
  rest: [
    '预置静息态序列 300 帧，去除标记的 18 帧后，示例使用 282 帧生成连接矩阵。',
    'The simulated resting run has 300 frames. The example matrix uses 282 after excluding 18 flagged frames.',
  ],
  asl: [
    '预置灌注序列含 30 对标记和对照图像，示例保留 29 对用于差值图。',
    'The perfusion example retains 29 of 30 label and control pairs for the difference map.',
  ],
};
