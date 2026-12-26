import { imagingAgents } from '../config/imaging.js';
import { BASE_DATE } from '../core/constants.js';

function seedWorkspace() {
  const patients = Array.from({ length: 24 }, (_, index) => ({
    id: `DOC-${String(index + 1).padStart(4, '0')}`,
    age: 32 + ((index * 7) % 43),
    sex: index % 3 === 0 ? '女' : '男',
    source: ['合作医院 A', '合作医院 B', '家属登记'][index % 3],
    setting: ['机构照护', '居家照护', '机构照护'][index % 3],
    enrolled: `2026-11-${String(8 + (index % 20)).padStart(2, '0')}`,
    lastFollowup: `2026-12-${String(1 + (index % 8)).padStart(2, '0')}`,
    due: index < 2 ? '2026-12-07' : BASE_DATE,
    status: index < 2 ? 'overdue' : index < 6 ? 'pending' : 'done',
    notes: '',
    device: index < 12 ? `S-${String(index + 1).padStart(3, '0')}` : '',
    records: [
      {
        date: `2026-11-${String(8 + (index % 20)).padStart(2, '0')}`,
        text: '完成演示档案登记与资料授权记录',
      },
    ],
  }));
  const devices = patients.slice(0, 12).map((patient, index) => ({
    id: patient.device,
    patientId: patient.id,
    online: index < 10,
    battery: 96 - index * 6,
    temperature: (24.2 + index * 0.3).toFixed(1),
    humidity: 42 + index,
    lastSeen: index < 10 ? '今天 09:42' : '12月07日 18:20',
    type: '温湿度传感器',
  }));
  const budget = [
    {
      id: 'software',
      title: '平台软件开发',
      detail: '家属端、管理端、接口联调',
      qty: 1,
      unit: '项',
      price: '',
      recurring: false,
    },
    {
      id: 'cloud',
      title: '应用与数据库服务',
      detail: '初始数量供方案讨论',
      qty: 12,
      unit: '月',
      price: '',
      recurring: true,
    },
    {
      id: 'storage',
      title: '文件存储与备份',
      detail: '按实际容量核价',
      qty: 12,
      unit: '月',
      price: '',
      recurring: true,
    },
    {
      id: 'model',
      title: '模型服务',
      detail: '按调用量或私有部署核价',
      qty: 12,
      unit: '月',
      price: '',
      recurring: true,
    },
    {
      id: 'prototype',
      title: '硬件样机开发',
      detail: '传感、通信、外壳及测试',
      qty: 1,
      unit: '项',
      price: '',
      recurring: false,
    },
    {
      id: 'sensor',
      title: '试用传感设备',
      detail: '试用数量可修改',
      qty: 10,
      unit: '台',
      price: '',
      recurring: false,
    },
    {
      id: 'ops',
      title: '运维与技术支持',
      detail: '含设备维护支持',
      qty: 12,
      unit: '月',
      price: '',
      recurring: true,
    },
  ];
  return { version: 1, patients, devices, budget };
}
// The original browser records remain intact when the design gains new workflows.
function enrichCareState(data) {
  data.careRules ||= {
    missingMinutes: 15,
    removedMinutes: 30,
    callMinutes: 60,
    careIntervalMinutes: 120,
  };
  data.careAlerts ||= [];
  data.assessments ||= [];
  data.outcomeRecords ||= [];
  data.serviceRequests ||= [];
  data.careEvents ||= [];
  for (const row of [
    {
      id: 'messages',
      title: '提醒与消息送达',
      detail: '订阅消息、短信或电话通道核价',
      qty: 12,
      unit: '月',
      price: '',
      recurring: true,
    },
    {
      id: 'followup-team',
      title: '电话随访与专业核对',
      detail: '按实际人工工时与服务覆盖核价',
      qty: 12,
      unit: '月',
      price: '',
      recurring: true,
    },
    {
      id: 'replacement',
      title: '设备备用与寄回更换',
      detail: '备用终端、耗材及物流',
      qty: 1,
      unit: '批',
      price: '',
      recurring: false,
    },
  ])
    if (!data.budget.some((existing) => existing.id === row.id)) data.budget.push(row);
  data.patients.forEach((patient) => {
    patient.vitalStatus ||= 'unknown';
  });
  data.devices.forEach((device, index) => {
    if (device.wear) return;
    device.wear = {
      episode: 1,
      contact: index === 11 ? 'removed' : 'on',
      skinTemperature: index >= 10 ? null : Number((33.1 + index * 0.17).toFixed(1)),
      missingMinutes: index === 10 ? 45 : index === 11 ? 95 : 0,
      removedMinutes: index === 11 ? 95 : 0,
      wornMinutes: index === 10 ? 1335 : index === 11 ? 1250 : 1390 + index * 4,
      responded: false,
    };
  });
  return data;
}

function enrichImagingState(data) {
  data.imaging ||= { visits: [], assets: [], jobs: [], connectors: [] };
  for (const patient of data.patients) {
    if (!data.imaging.visits.some((visit) => visit.patientId === patient.id))
      data.imaging.visits.push({
        id: `VIS-${patient.id}-01`,
        patientId: patient.id,
        label: '初次登记 / 评估',
        date: patient.enrolled || BASE_DATE,
      });
  }
  for (const agent of imagingAgents) {
    if (!data.imaging.connectors.some((connector) => connector.agentId === agent.id))
      data.imaging.connectors.push({
        agentId: agent.id,
        endpoint: '',
        model: '',
        version: '',
        status: 'unconnected',
      });
  }
  return data;
}
function enrichReportState(data) {
  data.informationReports ||= [];
  data.informationDrafts ||= [];
  data.informationReportAccess ||= [];
  return data;
}
function enrichPortalState(data) {
  data.portal ||= {
    mode: 'family',
    patientId: data.patients.find((patient) => patient.id === 'DOC-0001')?.id || data.patients[0].id,
    visitId: '',
  };
  return data;
}

function enrichStaffState(data) {
  data.staffWorkspace ||= { patientId: data.patients[0].id, visitId: '', tab: 'overview' };
  return data;
}

function enrichCompanionState(data) {
  data.companion ||= { messages: [], answers: [], handoffs: [] };
  data.dailyCareRecords ||= [];
  data.personalCarePlans ||= [];
  return data;
}
// Shared information reports, with a dedicated professional input workspace.
function enrichProfessionalState(data) {
  data.databaseImports ||= [];
  data.reportUpdates ||= [];
  data.professionalDrafts ||= [];
  return data;
}
function enrichUploadState(data) {
  data.fileSubmissions ||= [];
  return data;
}
function enrichUsabilityState(data) {
  data.careJourneys ||= {};
  data.taskAssignments ||= {};
  if (!Array.isArray(data.staffLeaves)) data.staffLeaves = [];
  return data;
}

// All upgrades are additive. Never recreate an existing array or replace an edited record.
function applyDefaults(data) {
  for (const upgrade of [
    enrichCareState,
    enrichImagingState,
    enrichReportState,
    enrichPortalState,
    enrichStaffState,
    enrichCompanionState,
    enrichProfessionalState,
    enrichUploadState,
    enrichUsabilityState,
  ]) {
    upgrade(data);
  }
  return data;
}
function initialState() {
  return applyDefaults(seedWorkspace());
}

export { initialState, applyDefaults, enrichPortalState, enrichUsabilityState };
