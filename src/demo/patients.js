import { demoWorkspace } from '../data/store.js';

const examples = [
  ['王建国', 'Jianguo Wang', '检查和量表齐全', 'Complete tests and scales'],
  ['李秀兰', 'Xiulan Li', '未提供 PET', 'No PET'],
  ['张志远', 'Zhiyuan Zhang', '有结构 MRI 和 EEG，无 PET 和 fMRI', 'Structural MRI and EEG, no PET or fMRI'],
  ['陈桂芬', 'Guifen Chen', '有 EEG 和量表，无影像检查', 'EEG, scales, history and care notes'],
  ['刘明远', 'Mingyuan Liu', '有 CRS-R 和 SECONDs，无影像和脑电图', 'Both scales, no imaging or EEG'],
  ['赵静', 'Jing Zhao', '5 次 CRS-R，无 SECONDs', '5 CRS-R assessments, no SECONDs'],
  ['吴明华', 'Minghua Wu', '2 次 CRS-R', '2 CRS-R assessments'],
  ['周丽', 'Li Zhou', '仅有病历和照护记录', 'Clinical and care notes only'],
  ['孙平', 'Ping Sun', '仅有家属日常记录', 'Family notes only'],
].map(([cn, en, zh, english], i) => ({
  patient: 'DOC-000' + (i + 1),
  name: [cn, en],
  summary: [zh, english],
}));
const exampleFor = (id) => demoWorkspace && examples.find((e) => e.patient === id);
const otherNames = [
  ['何芳', 'Fang He'],
  ['郑涛', 'Tao Zheng'],
  ['许明', 'Ming Xu'],
  ['黄敏', 'Min Huang'],
  ['朱伟', 'Wei Zhu'],
  ['胡峰', 'Feng Hu'],
  ['沈玲', 'Ling Shen'],
  ['马斌', 'Bin Ma'],
  ['曹俊', 'Jun Cao'],
  ['徐梅', 'Mei Xu'],
  ['林浩', 'Hao Lin'],
  ['蒋诚', 'Cheng Jiang'],
  ['陆燕', 'Yan Lu'],
  ['高强', 'Qiang Gao'],
  ['程宇', 'Yu Cheng'],
];
const demoNames = new Map([
  ...examples.map((e) => [e.patient, e.name]),
  ...otherNames.map((name, i) => ['DOC-00' + (10 + i), name]),
]);

export { examples, demoNames, exampleFor };
