import AnalysisWorker from './worker.js?worker&inline';
import { currentRoute } from '../../core/navigation.js';
import { state, demoWorkspace } from '../../data/store.js';
import { demoNames } from '../../demo/patients.js';
import { CareCloud } from '../../services/demo-cloud.js';
import { onLeave } from '../coordination/admin-ops.js';
import { workTime } from '../staff/schedule.js';
import { methods, methodVersion, sourceLabel } from './methods.js';
import { acceptReview, reviewsFor } from './reviews.js';
import { drawPreview } from './preview.js';

function operator(ui, p, v) {
  const staff = ui.signedInStaff();
  if (
    !demoWorkspace ||
    CareCloud.active ||
    sessionStorage.getItem('care.access.v2') !== 'demo-staff' ||
    currentRoute() !== 'work-integrations' ||
    ui.role() !== 'staff' ||
    !staff ||
    onLeave(state, staff.ref) ||
    !demoNames.has(p.id) ||
    p.archivedAt ||
    v.patientId !== p.id ||
    state.staffWorkspace.patientId !== p.id ||
    state.staffWorkspace.visitId !== v.id ||
    state.patients.find((x) => x.id === p.id) !== p ||
    state.imaging.visits.find((x) => x.id === v.id && x.patientId === p.id) !== v
  )
    return;
  return staff.ref;
}

const specs = {
  eeg: [
    '连续 EDF / EDF+C，最大 64 MiB。EEG 通道同一采样率，80–4096 Hz，至少 2 秒。',
    'Continuous EDF / EDF+C up to 64 MiB. EEG channels at a common rate of 80–4096 Hz, at least two seconds.',
  ],
  structural: ['单体积三维结构像。', 'One 3D structural volume.'],
  rest: ['至少两帧的静息态时间序列。', 'A resting time series with at least two frames.'],
  task: ['至少两帧的任务态时间序列。', 'A task time series with at least two frames.'],
  diffusion: [
    '4D DWI 和同一序列的单行 bval、三行 bvec，需含 b=0。',
    '4D DWI with matching one-row bval and three-row bvec, including b=0.',
  ],
  pet: ['静态或多帧 PET 重建图像。', 'Static or multi-frame reconstructed PET image.'],
};

export function rawPanel(ui, { patient, visit }) {
  const reviewer = operator(ui, patient, visit);
  if (!reviewer) return '';
  const { h, t, field, btn, icon, opt, tag } = ui;
  const checked = reviewsFor(patient, visit);
  const date = visit.date;
  const select = (name, options) => '<select id="raw-' + name + '">' + options + '</select>';
  const input = (id, accept) => '<input id="raw-' + id + '" type="file" accept="' + accept + '">';
  function mount() {
    const root = document.querySelector('#raw-panel');
    if (!root) return;
    const find = (id) => root.querySelector('#raw-' + id);
    const active = () =>
      root.isConnected && operator(ui, patient, visit) === reviewer && date === visit.date;
    const kind = find('kind'),
      source = find('source'),
      run = find('run'),
      stop = find('stop'),
      status = find('status'),
      output = find('output');
    let worker, timer, observer;
    const info = (msg, alert = false) => {
      status.textContent = msg;
      status.classList.toggle('v-error', alert);
    };
    function end() {
      clearTimeout(timer);
      observer?.disconnect();
      worker?.terminate();
      worker = null;
      run.disabled = false;
      stop.hidden = true;
      root.removeAttribute('aria-busy');
    }
    function clear() {
      end();
      output.replaceChildren();
      info('');
    }
    function setup() {
      clear();
      const id = kind.value;
      const sample = source.value === 'example';
      const existing = checked.find((r) => r.kind === id);
      find('remove').hidden = !existing;
      find('remove').onclick = () => {
        if (!active() || !existing || !reviewsFor(patient, visit).includes(existing) || !root.open)
          return;
        if (
          !confirm(
            t(
              '从本次访视的草稿移除' + t(...methods[id].name) + '计算结果？已签发版本会保留。',
              'Remove ' +
                t(...methods[id].name) +
                ' measurements from this visit’s draft? Released reports will remain.',
            ),
          )
        )
          return;
        clear();
        patient.signalReviews = patient.signalReviews.filter(
          (r) => r?.kind !== id || r.visitId !== visit.id,
        );
        ui.commitWork(t('已从草稿移除本项计算结果。', 'Measurements removed from the draft.'));
      };
      find('existing').textContent = existing
        ? t(
            '已有核对结果，确认新结果后将替换草稿中的同类项目。已签发版本保留。',
            'Reviewing a new result replaces this draft item. Released versions are unchanged.',
          )
        : '';
      find('files').hidden = sample;
      find('files').innerHTML = sample
        ? ''
        : `
      <p class="v-muted">${id !== 'eeg' ? t('NIfTI-1 单文件 .nii 或 .nii.gz，解压前后均不超过 128 MiB。', 'Single-file NIfTI-1 .nii or .nii.gz, up to 128 MiB before and after decompression. ') : ''}${t(...specs[id])}</p>
      ${field(t('虚构数据文件', 'Synthetic data file'), input('file', methods[id].accept || '.nii,.nii.gz'))}
      ${id === 'diffusion' ? '<div class="v-two">' + field('b-values', input('bval', '.bval')) + field(t('梯度方向', 'Gradient directions'), input('bvec', '.bvec')) + '</div>' : ''}
      <label class="v-tick"><input type="checkbox" id="raw-consent"><span>${t('仅含虚构数据，已核对检查类型与本次访视。', 'Synthetic data only. I checked the protocol and visit.')}</span></label>`;
      run.querySelector('span').textContent = sample
        ? t('运行样例', 'Run sample')
        : t('开始计算', 'Analyze file');
    }
    root.addEventListener('change', (e) => {
      if (e.target === kind || e.target === source) setup();
      else if (find('files').contains(e.target)) {
        clear();
        if (e.target.type === 'file') find('consent').checked = false;
      }
    });
    root.ontoggle = () => {
      if (!root.open) setup();
    };
    stop.onclick = clear;
    run.onclick = () => {
      if (!active() || worker || !root.open) return;
      clear();
      const id = kind.value,
        sample = source.value === 'example';
      if (!sample && !find('consent')?.checked)
        return info(
          t('请先核对文件、类型与访视。', 'Confirm the file, modality and visit first.'),
          true,
        );
      const files = {};
      for (const k of ['file', 'bval', 'bvec']) {
        const field = find(k);
        if (!field) continue;
        if (!field.files[0])
          return info(t('请选择所需的全部文件。', 'Choose all required files.'), true);
        files[k] = field.files[0];
      }
      const fail = () => {
        end();
        info(
          t(
            '本机计算未完成，请检查文件大小、格式或浏览器支持。',
            'Analysis stopped. Check the format, file size and browser support.',
          ),
          true,
        );
      };
      try {
        const job = new AnalysisWorker();
        worker = job;
        observer = new MutationObserver(() => {
          if (!root.isConnected) end();
        });
        observer.observe(document.querySelector('#main'), { childList: true, subtree: true });
        run.disabled = true;
        stop.hidden = false;
        root.setAttribute('aria-busy', 'true');
        info(t('正在本机解析数据并计算…', 'Processing on this device…'));
        timer = setTimeout(fail, 60000);
        job.onerror = () => {
          if (worker === job) fail();
        };
        job.onmessage = ({ data }) => {
          if (job !== worker) return;
          end();
          if (!active() || !root.open || id !== kind.value) return;
          if (data.error) {
            const parts = data.error.split(' / ');
            return info(t(parts[0], parts.slice(1).join(' / ') || parts[0]), true);
          }
          const result = data.result;
          info(
            result.blocked
              ? t('质控未通过，无法纳入报告。', 'QC failed. Cannot include in reports.')
              : t(
                  '计算完成，请核对后再纳入报告。',
                  'Computed. Check these results before including them.',
                ),
            result.blocked,
          );
          drawPreview(output, ui, id, sample, result);
          if (result.blocked) return;
          const confirm = find('confirm'),
            approve = find('approve');
          confirm.onchange = () => {
            approve.disabled = !confirm.checked;
          };
          approve.onclick = () => {
            if (!active() || !root.open || !approve.isConnected || kind.value !== id || !confirm.checked)
              return;
            if (
              !acceptReview(patient, visit, {
                kind: id,
                sample,
                result,
                reviewer,
                at: workTime(),
                confirmed: true,
              })
            )
              return;
            ui.commitWork(
              t(
                '已纳入单项和综合报告草稿，尚未签发。',
                'Included in the draft reports. Not yet released.',
              ),
            );
            const box = document.querySelector('#raw-panel');
            if (box) box.open = false;
            document.querySelector('#agent-workspace')?.scrollIntoView({ block: 'start' });
          };
        };
        job.postMessage({ kind: id, sample, ...files });
      } catch {
        fail();
      }
    };
    setup();
  }
  queueMicrotask(mount);
  return `<details class="v-more" id="raw-panel" open>
    <summary>${icon('chart')}${t('原始数据分析', 'Raw data analysis')} ${tag(t('仅本机', 'Local only'))}</summary>
    <div class="v-stack">
     <div class="v-between"><b>${h(patient.id)} · ${h(date)}</b><small>${methodVersion} · ${t('已核对 ', 'Reviewed ')}${checked.length}</small></div>
     <p class="v-muted">${t('只用虚构数据。原始文件不上传，计算不调用模型，核对前不写入报告。', 'Use synthetic data only. Files stay here. Computation uses no model calls. Review before adding results.')}</p>
     <div class="raw-toolbar">
       ${field(
         t('检查类型', 'Modality'),
         select(
           'kind',
           Object.entries(methods)
             .map(([k, m]) => opt(k, t(...m.name)))
             .join(''),
         ),
       )}
       ${field(t('数据来源', 'Input'), select('source', opt('example', sourceLabel(true, t)) + opt('file', sourceLabel(false, t))))}
     </div>
     <div class="v-stack" id="raw-files" hidden></div>
     <div class="v-row"><p id="raw-existing" class="v-muted"></p>${btn('', t('从草稿移除', 'Remove from draft'), 'id="raw-remove" hidden', 'plain')}</div>
     <div class="v-row">${btn('chart', t('运行样例', 'Run sample'), 'id="raw-run"', 'solid')}${btn('', t('停止', 'Stop'), 'id="raw-stop" hidden', 'soft')}<span id="raw-status" role="status"></span></div>
     <div class="v-stack" id="raw-output"></div>
    </div>
  </details>`;
}
