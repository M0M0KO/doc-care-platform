const imagingKinds = {
  clinical: {
    title: '临床信息',
    group: 'clinical',
    agent: 'clinical',
    fields: [
      ['etiology', '病因 / 损伤机制'],
      ['onsetDate', '发病 / 受伤日期'],
      ['medication', '用药与镇静情况'],
      ['report', '临床病程 / 检查报告摘要'],
    ],
  },
  pet: {
    title: 'PET',
    group: 'pet',
    agent: 'pet',
    fields: [
      ['tracer', '示踪剂'],
      ['uptake', '注射至采集时间（分钟）'],
      ['units', '图像单位 / 定量方式'],
      ['reconstruction', '重建信息'],
    ],
  },
  eeg: {
    title: 'EEG',
    group: 'eeg',
    agent: 'eeg',
    fields: [
      ['sampling', '采样率（Hz）'],
      ['channels', '通道数 / 导联'],
      ['reference', '参考方式'],
      ['duration', '记录时长（秒）'],
      ['state', '采集状态 / 用药'],
      ['events', '事件标记情况'],
    ],
  },
  t1: {
    title: 'MRI · T1结构像',
    group: 'anat',
    agent: 'mri-anat',
    fields: [
      ['sequence', '序列 / 采集协议'],
      ['resolution', '空间分辨率（mm）'],
      ['orientation', '方向与覆盖范围'],
    ],
  },
  t2: {
    title: 'MRI · T2 / FLAIR',
    group: 'anat',
    agent: 'mri-anat',
    fields: [
      ['sequence', 'T2或FLAIR具体序列'],
      ['resolution', '空间分辨率（mm）'],
      ['orientation', '方向与覆盖范围'],
    ],
  },
  rest: {
    title: 'MRI · 静息态fMRI',
    group: 'func',
    agent: 'mri-func',
    fields: [
      ['tr', 'TR（秒）'],
      ['volumes', '时间点数量'],
      ['condition', '睁眼 / 闭眼等静息条件'],
      ['phase', '相位编码 / 畸变校正资料'],
    ],
  },
  task: {
    title: 'MRI · 任务态fMRI',
    group: 'func',
    agent: 'mri-func',
    fields: [
      ['tr', 'TR（秒）'],
      ['volumes', '时间点数量'],
      ['task', '任务协议 / 刺激条件'],
      ['events', '事件文件与扫描同步'],
      ['phase', '相位编码 / 畸变校正资料'],
    ],
  },
  diffusion: {
    title: 'MRI · DWI / DTI',
    group: 'dwi',
    agent: 'mri-dwi',
    fields: [
      ['bval', 'bval及b值信息'],
      ['bvec', 'bvec及梯度方向信息'],
      ['resolution', '空间分辨率（mm）'],
      ['phase', '相位编码 / 畸变校正资料'],
    ],
  },
  asl: {
    title: 'MRI · ASL灌注像',
    group: 'perf',
    agent: 'mri-perf',
    fields: [
      ['labeling', '标记类型'],
      ['pld', '标记后延迟（秒）'],
      ['m0', 'M0 / 标定图像情况'],
      ['units', '原始数据或灌注图及单位'],
    ],
  },
  other: {
    title: 'MRI · SWI / MRS / 其他',
    group: 'other',
    agent: 'mri-other',
    fields: [
      ['sequence', '具体序列或谱学类型'],
      ['protocol', '协议与测量参数'],
      ['units', '数据单位或相关说明'],
    ],
  },
};

const imagingAgents = [
  {
    id: 'clinical',
    name: '临床资料 Agent',
    modality: '临床信息',
    purpose: '整理病因、病程、用药、量表与随访来源',
    outputs: '结构化临床摘要与缺项清单',
  },
  {
    id: 'pet',
    name: 'PET Agent',
    modality: 'PET',
    purpose: '接入示踪剂、采集参数及图像质控与定量流程',
    outputs: '质控记录、区域代谢等派生结果与来源',
  },
  {
    id: 'eeg',
    name: 'EEG Agent',
    modality: 'EEG',
    purpose: '接入导联与事件核对、预处理和特征提取流程',
    outputs: '信号质控、预处理版本、特征及图表',
  },
  {
    id: 'mri-anat',
    name: '结构像 Agent',
    modality: 'T1 / T2 / FLAIR',
    purpose: '接入结构像质控、配准、分割及相关分析',
    outputs: '图像质控、空间变换及结构派生结果',
  },
  {
    id: 'mri-func',
    name: '功能像 Agent',
    modality: '静息态 / 任务态 BOLD',
    purpose: '接入头动与时序质控、静息或任务分析',
    outputs: '质控、连接性或任务效应结果及协议',
  },
  {
    id: 'mri-dwi',
    name: '弥散像 Agent',
    modality: 'DWI / DTI',
    purpose: '核对梯度信息并接入弥散预处理与建模',
    outputs: '质控、张量或纤维相关派生结果',
  },
  {
    id: 'mri-perf',
    name: '灌注像 Agent',
    modality: 'ASL',
    purpose: '核对标记与标定信息并接入灌注分析',
    outputs: '质控、灌注图及相关测量单位',
  },
  {
    id: 'mri-other',
    name: '其他MRI适配器',
    modality: 'SWI / MRS等',
    purpose: '按序列登记数据并选择已验证的专用流程',
    outputs: '序列专用输出，分析能力待逐项确认',
  },
  {
    id: 'fusion',
    name: '多模态汇总 Agent',
    modality: '可用模态与时间点',
    purpose: '汇集已审核分析，记录缺失模态与时间差',
    outputs: '证据索引、跨模态一致性与待审报告',
  },
];

export { imagingAgents, imagingKinds };
