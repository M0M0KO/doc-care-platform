import { collectionKeys } from '../collection/model.js';
import { collectionName } from '../collection/labels.js';
import { centers, criteria, gaps, images, spans, summarize } from './model.js';

export function researchViews(ui) {
  const { h, t, field, opt, btn, action, tag, tick, more, icon } = ui;
  const site = (code) =>
    code === 'none' ? t('未分配', 'Unassigned') : t('示例中心 ', 'Demo site ') + code;
  const modality = (key) => collectionName(key, t);
  const span = (k) =>
    [
      t('同一天', 'Same day'),
      t('1–3 天', '1–3 days'),
      t('4–7 天', '4–7 days'),
      t('超过 7 天', 'Over 7 days'),
      t('无法比较', 'Unknown'),
    ][spans.indexOf(k)];
  const criterion = (k) =>
    [
      t('已核对', 'Checked'),
      t('已登记资料', 'Registered'),
      t('已登记原始数据', 'Raw registered'),
      t('待核对', 'Pending review'),
      t('未通过', 'QC failed'),
      t('已到期缺资料', 'Due and missing'),
    ][criteria.indexOf(k)];
  const all = (label) => (k) => (k === 'all' ? t('全部', 'All') : label(k));
  const select = (name, title, values, label, selected) =>
    field(
      title,
      `<select name="${name}">${values.map((k) => opt(k, label(k), selected)).join('')}</select>`,
    );
  const centerPicker = (selected) =>
    select('site', t('所属中心', 'Site'), ['all', ...centers], all(site), selected);
  const count = (rows) => {
    const x = summarize(rows);
    return t(`${x.patients} 位患者 · ${x.visits} 次访视`, `${x.patients} patients · ${x.visits} visits`);
  };
  const detailAction = (key) =>
    action('research-details', key) + ' aria-haspopup="dialog" aria-controls="dialog"';
  const metric = (key, label, value, note) =>
    `<button type="button" class="rs-metric" ${detailAction(key)}>
      <span>${label}${icon('arrow', 17)}</span><strong>${value}</strong><small>${note}</small></button>`;
  const pct = (x) => (x.completion === null ? t('不适用', 'N/A') : x.completion + '%');
  function details(rows, key, scope) {
    const center = key.startsWith('site:') ? key.slice(5) : scope;
    if (key.startsWith('site:')) {
      if (!centers.includes(center)) return;
      rows = rows.filter((r) => r.center === center);
      key = 'patients';
    }
    const groups = {
      patients: [t('患者与访视', 'Patients and visits'), []],
      due: [t('到期采集', 'Due collections'), ['done', 'missing', 'undated']],
      missing: [t('待补资料与日期', 'Missing records and dates'), ['missing', 'undated']],
      quality: [t('质控结果', 'Quality checks'), ['failed', 'pending', 'ready']],
    };
    if (!Object.hasOwn(groups, key)) return;
    const [title, statuses] = groups[key];
    const labels = {
      done: t('已采集', 'Collected'),
      missing: t('待补资料', 'Missing'),
      undated: t('缺采集日期', 'Missing date'),
      failed: t('未通过', 'Failed'),
      pending: t('待核对', 'Pending'),
      ready: t('质控通过', 'Passed'),
    };
    const matches = [];
    const patients = new Map();
    for (const row of rows) {
      const items = Object.values(row.items).filter((x) => key !== 'due' || x.due);
      const lines = statuses
        .map((status) => {
          const records = items.filter((x) => (status === 'done' ? x.collected : x[status]));
          if (!records.length) return '';
          const tone = ['done', 'ready'].includes(status) ? '' : 'warm';
          return `<div class="rs-detail-item">${tag(labels[status], tone)}<span>${records.map((x) => `<span data-rs-item="${status}">${h(modality(x.key))}</span>`).join(t('、', ', '))}</span></div>`;
        })
        .join('');
      if (statuses.length && !lines) continue;
      matches.push(row);
      const x = summarize([row]);
      const summary = t(
        `登记 ${x.available} 项 · 已核 ${x.ready} 项 · 待补 ${x.missing} 项`,
        `${x.available} records · ${x.ready} checked · ${x.missing} missing`,
      );
      if (!patients.has(row.patientId)) patients.set(row.patientId, []);
      patients
        .get(row.patientId)
        .push(
          `<div><small>${h(row.date)} · ${site(row.center)}</small>${lines || `<p>${summary}</p>`}</div>`,
        );
    }
    const heading = center === 'all' ? title : site(center) + ' · ' + title;
    const list = [...patients]
      .map(([id, visits]) => `<li><strong>${h(id)}</strong><div>${visits.join('')}</div></li>`)
      .join('');
    ui.modal(
      heading,
      `<div class="rs-details">${tag(count(matches))}
      ${list ? `<ul>${list}</ul>` : `<p>${t('当前范围没有相应记录', 'No matching records in this selection')}</p>`}</div>`,
    );
  }
  function grid(labels, cells) {
    return `<div class="rs-grid"><div class="rs-line rs-header">${labels.map((k) => `<b>${k}</b>`).join('')}</div>${cells
      .map(
        ([title, ...values]) =>
          `<article class="rs-line"><strong>${title}</strong>${values.map((value, i) => `<span><small>${labels[i + 1]}</small>${value}</span>`).join('')}</article>`,
      )
      .join('')}</div>`;
  }
  function overview(rows, from, to, scope) {
    const total = summarize(rows);
    const interval = gaps(rows, from, to);
    const keys = ['clinical', 'CRS-R', 'SECONDs', ...images];
    const modal = keys.map((k) => {
      const x = summarize(rows, k);
      return [modality(k), x.available, x.raw, x.ready, x.pending, x.failed, x.missing];
    });
    const sites = centers
      .filter((c) => scope === 'all' || scope === c)
      .map((c) => {
        const x = summarize(rows.filter((r) => r.center === c));
        const label = x.patients
          ? `<button type="button" class="rs-center" ${detailAction('site:' + c)}>${site(c)}${icon('arrow', 16)}</button>`
          : site(c);
        const rate = x.due
          ? `<span class="rs-rate">${pct(x)}<progress value="${x.done}" max="${x.due}" aria-label="${site(c)}"></progress></span>`
          : pct(x);
        return [label, x.patients, x.visits, x.required, x.due, x.done, rate];
      });
    const pick = (id, title, value) => select(id, title, keys, modality, value);
    return `<section class="v-stack" aria-label="${t('采集概览', 'Collection overview')}">
      <div class="v-between"><h2>${t('采集概览', 'Collection overview')}</h2>${centerPicker(scope)}</div>
      <div class="rs-metrics">
        ${metric('patients', t('研究患者', 'Patients'), total.patients, t(`${total.visits} 次访视`, `${total.visits} visits`))}
        ${metric('due', t('到期采集完成率', 'Due collections'), pct(total), t(`已完成 ${total.done} / ${total.due} 项`, `${total.done} / ${total.due} completed`))}
        ${metric('missing', t('待补资料', 'Missing records'), total.missing, t(`另有 ${total.undated} 项缺采集日期`, `${total.undated} more lack dates`))}
        ${metric('quality', t('质控通过', 'QC passed'), total.ready, t(`${total.pending} 项待核 · ${total.failed} 项未通过`, `${total.pending} pending · ${total.failed} failed`))}
      </div>
      ${
        !rows.length
          ? `<div class="v-box">${t('当前范围暂无研究患者。可切换所属中心或在「中心分配」中调整。', 'No patients in this selection. Change the site or update site assignments.')}</div>`
          : `
      <section class="v-box v-stack"><h2>${t('中心采集进度', 'Collection progress by site')}</h2>
      ${grid([t('中心', 'Site'), t('患者', 'Patients'), t('访视', 'Visits'), t('计划', 'Planned'), t('到期', 'Due'), t('有采集日期', 'Dated'), t('完成率', 'Rate')], sites)}
      ${more(t('采集完成率怎么算？', 'How is completion measured?'), `<p>${t('仅统计内置、未归档的演示患者。每次访视的每种资料计一项。到期必采项目有资料且有采集日期才算完成，未预约时按访视日判断是否到期。', 'Built-in, active demo patients only. Each modality counts once per visit. Due required items need both a record and a collection date. If no appointment exists, the visit day determines when the item is due.')}</p>`, false, 'info')}</section>
      <section class="v-box v-stack"><h2>${t('同次访视的采集间隔', 'Collection gaps within visits')}</h2>
      <div class="rs-controls">${pick('from', t('资料一', 'First modality'), from)}${pick('to', t('资料二', 'Second modality'), to)}</div>
      <p>${t('间隔中位数', 'Median gap')} · <b>${interval.median === null ? t('无法比较', 'Unknown') : interval.median + t(' 天', ' days')}</b>　${t('可比较访视', 'Comparable visits')} · ${interval.known} / ${rows.length}</p>
      <div class="rs-bars">${spans.map((k) => `<label>${span(k)}<progress max="${rows.length || 1}" value="${interval.counts[k]}"></progress><b>${interval.counts[k]}</b></label>`).join('')}</div>
      <small>${t('仅比较已核对的两项采集日期，取相隔的自然日数。多次量表取末次有效日期。缺项不计入中位数，同日无法判断时段重叠。', 'Absolute calendar days between two checked collection dates. Repeated scales use the latest valid day. Missing pairs are excluded from the median. Same day does not imply overlap.')}</small></section>
      <section class="v-box v-stack"><h2>${t('各类资料与质控', 'Records and quality checks')}</h2>
      ${grid([t('项目', 'Modality'), t('资料', 'Records'), t('原始登记', 'Raw'), t('已核', 'Checked'), t('待核', 'Pending'), t('未通过', 'Failed'), t('到期缺项', 'Missing')], modal)}
      <small>${t('包含选采项目。仅登记文件名不计为已收到资料。原始登记仅表示登记了原件，未读取文件。待核与缺项可能重叠。', 'Includes optional items. File names alone do not count as records. Raw denotes registration only. Pending and missing may overlap.')}</small></section>`
      }
    </section>`;
  }
  function allocation(rows, center) {
    const patients = [...new Map(rows.map((row) => [row.patientId, row.center]))];
    return `<section class="v-box v-stack"><h2>${t('分配所属中心', 'Assign a site')}</h2>
      <p>${t('预置转诊来源 A、B 对应同名中心。可批量调整，变更适用于患者的全部访视，保留原始来源。', 'Referrals A and B initially map to their respective sites. Changes apply to all visits of each selected patient and preserve the original source.')}</p>
      <div class="rs-controls">${centerPicker(center)}
      ${select('destination', t('分配至', 'Move to'), centers, site, center === 'A' ? 'B' : 'A')}
      ${btn('check', t('确认分配', 'Assign'), action('research-assign') + ' disabled', 'solid')}</div>
      <div class="v-between">${tick('all', t('选择当前列表', 'Select visible'), patients.length ? '' : 'disabled')}${tag(count(rows))}</div>
      <div class="rs-people">${patients.map(([id, c]) => tick('member', `<b>${h(ui.patientOption(id))}</b><small>${site(c)}</small>`, `value="${h(id)}"`)).join('') || t('本中心尚未分配患者。', 'No patients assigned to this site yet.')}</div>
    </section>`;
  }
  const rules = (f) =>
    [
      all(site)(f.center),
      ...(f.keys.length ? [f.keys.map(modality).join(' + '), criterion(f.criterion)] : []),
      ...(f.span !== 'all' ? [span(f.span)] : []),
    ].join(' · ');
  function screening(rows, filter, saved, approved) {
    const result = rows.map((row) => {
      const x = summarize([row]);
      return [
        `${h(row.patientId)}<small>${h(row.date)}</small>`,
        site(row.center),
        x.available,
        x.ready,
        x.pending,
        x.missing,
        span(row.span),
      ];
    });
    const disabled = rows.length ? '' : ' disabled';
    return `<section class="v-box v-stack"><div class="v-between"><h2>${t('筛选访视', 'Select visits')}</h2>
      ${btn('', t('重置筛选', 'Reset'), action('research-reset'), 'plain')}</div>
      <div class="rs-controls">${centerPicker(filter.center)}
      ${select('criterion', t('所选资料均须', 'Each selected item'), criteria, criterion, filter.criterion)}
      ${select('span', t('检查采集跨度', 'Exam span'), ['all', ...spans], all(span), filter.span)}</div>
      <fieldset class="rs-items"><legend>${t('选择资料类型（可多选）', 'Choose modalities (any number)')}</legend>
      ${collectionKeys.map((k) => tick('modality', modality(k), `value="${k}" ${filter.keys.includes(k) ? 'checked' : ''}`)).join('')}</fieldset>
      <small>${t('同一次访视须满足所有勾选条件。不勾选时不限资料。跨度按已核对的 EEG、MRI 各序列及 PET 最早与最晚的采集日期计算，至少需要两项。', 'All selected items must match in one visit. Empty selection allows any record. Span uses the first and last dated, checked EEG, MRI sequences or PET entries. Two or more are required.')}</small>
      <div class="v-between">${tag(count(rows))}${btn('plus', t('保存为动态队列', 'Save dynamic cohort'), action('research-save') + disabled, 'soft')}</div>
      ${saved.length ? `<div class="v-stack">${saved.map((f, i) => `<div class="v-between v-line">${btn('folder', t('队列 ', 'Cohort ') + (i + 1) + ' · ' + rules(f), action('research-load', i), 'soft')}${btn('', t('移除', 'Remove'), action('research-delete', i), 'plain')}</div>`).join('')}</div>` : ''}
    </section>
    <section class="v-box v-stack"><h2>${t('去标识化清单', 'De-identified manifest')}</h2>
      <p>${t('每次访视一行，仅含示例中心代号、资料状态、计数和跨度分组。排除姓名、编号、日期、原始测量和文字内容。仅适用于虚构样例。', 'One row per visit with a demo site code, status codes, counts and a span band. No names, IDs, dates, measurements or text. Synthetic data only.')}</p>
      ${tick('consent', t('已核对本次筛选范围，同意仅在本机导出演示清单', 'I reviewed this selection and authorize a local demo export'), approved ? 'checked disabled' : disabled)}
      <div class="v-row">${btn('check', t('授权本次导出', 'Authorize once'), action('research-authorize') + ' disabled', 'soft')}
      ${btn('save', t('下载清单 CSV', 'Download CSV'), action('research-download') + (approved ? '' : ' disabled'), 'solid')}</div>
      ${more(t('清单字段说明', 'Manifest fields'), `<p>${t('planned 为必采项，due 为已到期，dated_due 为到期且记录了采集日期，raw 为原始数据登记，checked 为已核对。span 指全部已核对检查的采集跨度。', 'planned counts required items, due counts due items, dated_due counts due items with a collection date, raw counts original registrations, checked counts verified records. span groups the interval across checked exams.')}</p>`)}
    </section>
    <section class="v-box v-stack"><h2>${t('匹配访视（仅页面可见）', 'Matching visits (on screen only)')}</h2>
      ${rows.length ? grid([t('患者与访视', 'Patient / visit'), t('中心', 'Site'), t('登记', 'Records'), t('已核', 'Checked'), t('待核', 'Pending'), t('缺项', 'Missing'), t('跨度', 'Span')], result) : tag(t('没有符合条件的访视', 'No matching visits'))}
    </section>`;
  }
  return { overview, details, allocation, screening, site, rules };
}
