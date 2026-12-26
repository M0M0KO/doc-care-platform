import { demoWorkspace, state } from '../../data/store.js';

function createSeconds(ui) {
  const { h, t, staff, field, opt, more, hint, input, tag, assessmentLabel } = ui;
  // Transcribe the source sheet. No diagnosis or item results inferred from a total.
  // https://www.coma.uliege.be/wp-content/uploads/2022/12/seconds-scoringsheet.pdf
  const items = [
    ['自发行为观察', 'Observation', '观察记录', 'Observation only'],
    ['遵嘱运动', 'Command following', '同一指令至少回应 2 次', 'At least two responses to one command'],
    ['交流', 'Communication', '回应至少 3 题或答对全部 5 题', 'At least 3 responses or all 5 correct'],
    ['视觉追踪', 'Visual pursuit', '至少 2 次，每次至少 2 秒', 'At least twice for 2 s or more'],
    ['视觉固定', 'Visual fixation', '至少 2 次，每次至少 2 秒', 'At least twice for 2 s or more'],
    [
      '疼痛定位',
      'Pain localization',
      '定位至少 1 次，另记预期反应',
      'At least one localization. Record anticipation separately',
    ],
    ['定向行为', 'Oriented behavior', '至少 1 次', 'At least once'],
    ['觉醒', 'Arousal', '至少睁眼 1 次', 'Eyes open at least once'],
  ];
  const itemName = (i) => String.fromCharCode(65 + i) + ' · ' + t(...items[i].slice(0, 2));
  const flags = [
    ['未记录', 'Not recorded'],
    ['达到', 'Met'],
    ['未达到', 'Not met'],
    ['按流程跳过', 'Skipped per protocol'],
    ['观察记录', 'Observed'],
  ];
  const codes = ['', 'Coma', 'UWS', 'MCS−', 'MCS+', 'EMCS'];
  const names = [
    ['', ''],
    ['昏迷', 'Coma'],
    ['无反应觉醒综合征', 'Unresponsive wakefulness syndrome'],
    ['微小意识状态减型', 'Minimally conscious state minus'],
    ['微小意识状态加型', 'Minimally conscious state plus'],
    ['脱离微小意识状态', 'Emergence from the minimally conscious state'],
  ];
  const stateName = (code) => {
    const i = codes.indexOf(code);
    return i > 0
      ? [code, t(...names[i])].filter((v, k, a) => a.indexOf(v) === k).join(' · ')
      : t('原表未注明意识状态', 'No state recorded on source form');
  };
  function secondsFields() {
    return (
      field(
        t('原表意识状态（选填）', 'State on the form (optional)'),
        `<select name="secState">${codes.map((c) => opt(c, c ? stateName(c) : t('未注明', 'Not recorded'))).join('')}</select>`,
      ) +
      more(
        t('录入原表八项行为记录（选填）', 'Copy eight observations (optional)'),
        hint(
          t(
            '仅转录专业评估表。原表没有次数时留空，请勿自行施测。',
            'Transcribe a professional form only. Leave unknown counts blank. Do not perform the tests.',
          ),
        ) +
          items
            .map(
              (_, i) => `<div class="v-stack v-line"><b>${itemName(i)}</b>
        ${field(t('观察到的反应', 'Observed response'), input('obs' + i, '', 'maxlength="240"'))}
        <div class="v-two">${field(t('达标次数 / 测试次数', 'Successes / trials'), input('count' + i, '', 'maxlength="60" placeholder="2 / 4"'))}
        ${field(t('原表结果', 'Recorded result'), `<select name="flag${i}">${(i === 0 ? [0, 4] : [0, 1, 2, 3]).map((j) => opt(j, t(...flags[j]))).join('')}</select>`)}</div></div>`,
            )
            .join(''),
        false,
        'notes',
      )
    );
  }
  const phrase = (v) => (Array.isArray(v) ? t(...v) : v);
  function secondsTrend(records) {
    const rows = records.filter((a) => a.type === 'SECONDs').sort((a, b) => a.date.localeCompare(b.date));
    if (!rows.length) return '';
    const values = rows.map((a) =>
      Number.isInteger(a.score) && a.score >= 0 && a.score <= 8 ? a.score : null,
    );
    const name = (i) => t(...items[i].slice(0, 2));
    const read = (a, i) => {
      const x = a.seconds?.items?.[i] || {};
      const flag = Number(x.flag) || 0;
      return { flag, text: String(phrase(x.text) || '').trim(), count: String(x.count ?? '').trim() };
    };
    const describe = (x) =>
      [
        !x.flag && (x.text || x.count)
          ? t('结果未标注', 'Result unspecified')
          : t(...(flags[x.flag] || flags[0])),
        x.count,
        x.text,
      ]
        .filter(Boolean)
        .join(' · ');
    const visits = rows.map((a, k) => {
      const before = rows[k - 1],
        changes = [],
        unknown = [],
        same = [],
        baseline = [];
      items.forEach((_, i) => {
        const b = read(a, i);
        if (!before) {
          if (b.flag === 1 || b.flag === 4 || (b.text && b.flag === 0))
            baseline.push(name(i) + (b.text ? ' · ' + b.text : ''));
          return;
        }
        const p = read(before, i);
        const comparable = (x) =>
          x.flag === 0 ? !!(x.text || x.count) : i === 0 ? x.flag === 4 : x.flag === 1 || x.flag === 2;
        if (!comparable(p) || !comparable(b)) {
          unknown.push(
            name(i) +
              '（' +
              (p.flag === b.flag ? t(...(flags[b.flag] || flags[0])) : describe(p) + ' → ' + describe(b)) +
              '）',
          );
        } else if (p.flag !== b.flag || p.count !== b.count || p.text !== b.text) {
          changes.push(`<div class="sec-change"><strong>${name(i)}</strong>
            <div><small>${t('上次', 'Previous')}</small> ${h(describe(p))}</div>
            <div><small>${t('本次', 'Current')}</small> ${h(describe(b))}</div></div>`);
        } else same.push(name(i));
      });
      const score = (v) => (v == null ? t('未记录', 'Missing') : v + t(' 分', ' pts'));
      const note = !before
        ? baseline.join(' / ') ||
          t('未记录达标行为或观察描述。', 'No positive items or observations recorded.')
        : changes.length
          ? ''
          : same.length
            ? t('可对照的行为记录与上次一致。', 'Comparable observations were unchanged.')
            : t('两次没有可直接对照的行为记录。', 'No comparable observations for these visits.');
      return `<article class="sec-visit">
        <div class="v-between"><b>${h(a.date)}${a.reviewed ? '' : '*'}</b><strong>${before ? score(values[k - 1]) + ' → ' : t('首次记录 · ', 'First record · ')}${score(values[k])}</strong></div>
        ${before ? `<small>${t('对比上次', 'Compared with')} ${h(before.date)}${before.reviewed ? '' : '*'}</small>` : ''}
        ${note ? `<p>${h(note)}</p>` : changes.join('')}
        ${same.length ? `<small>${t('记录相同', 'Unchanged')} · ${same.join('、')}</small>` : ''}
        ${unknown.length ? `<small>${t('无法比较', 'Not comparable')} · ${h(unknown.join(' / '))}</small>` : ''}
      </article>`;
    });
    const long = rows.length > 5 || rows[0].date.slice(0, 4) !== rows.at(-1).date.slice(0, 4);
    return `<section class="crs-trend sec-trend">
      <h3>${t('SECONDs 评分与行为变化', 'SECONDs scores and observations')}</h3>
      <small>${t('每个点代表一次评估，按先后顺序排列。', 'Each point is one assessment, in order.')}${long ? t(' 左右滑动查看更多日期。', ' Scroll for more dates.') : ''}${rows.some((a) => !a.reviewed) ? t(' * 待核对', ' * Pending review') : ''}</small>
      <div ${long ? 'class="crs-long" tabindex="0"' : ''} style="--plot-min:${rows.length * 108 + 24}px"><div class="crs-graphs">${ui.scorePlot(rows, values, 'seconds', t('评分', 'Score'), 8)}</div></div>
      <h3>${t('每次有哪些变化？', 'What changed at each visit?')}</h3>
      ${visits.reverse().join('')}
      <small>${t('这里只比较原表记录。跳过或未记录的项目不计为未达到，评分变化请结合医生评估。', 'Skipped or missing items are not failed items. Discuss score changes with the care team.')}</small>
    </section>`;
  }
  ui.secondsTrend = secondsTrend;
  // Normalize only bundled fixtures at display time, including old report snapshots.
  ui.examinerLabel = (a) => {
    if (!demoWorkspace) return a.examiner;
    const patient = Number(a.patientId?.slice(4));
    const ordinal = Number(a.id?.slice(7)) - (patient - 1) * 6;
    const seededCrs =
      a.type === 'CRS-R' &&
      /^DOC-000[1-7]$/.test(a.patientId) &&
      /^ASSESS-\d{4}$/.test(a.id) &&
      ordinal >= 1 &&
      ordinal <= (patient === 7 ? 2 : 5) &&
      a.evidence === a.type &&
      !a.notes &&
      ['专业评估表', 'Assessment form'].includes(a.source) &&
      ['康复科', 'Rehabilitation team'].includes(a.examiner);
    const seededSeconds =
      a.type === 'SECONDs' &&
      a.seconds?.sample &&
      ['康复科 · 林医生（模拟）', 'Rehabilitation · Dr Lin (demo)'].includes(a.examiner);
    return seededCrs || seededSeconds ? t('康复科 · 林医生', 'Rehabilitation · Dr Lin') : a.examiner;
  };
  function secondsDetail(r) {
    const s = r.seconds || {},
      rows = s.items || [],
      professional = staff();
    const records = state.assessments.filter((a) => a.patientId === r.patientId && a.date <= r.date);
    const end = records.indexOf(r);
    const history = records.filter((a, i) => a.date < r.date || i <= end);
    const crs = records
      .filter((a) => a.type === 'CRS-R' && (Date.parse(r.date) - Date.parse(a.date)) / 86400000 < 7)
      .sort((a, b) => b.date.localeCompare(a.date));
    const summary =
      phrase(s.summary) ||
      rows
        .filter((x) => x.flag === 1 && x.text)
        .map((x) => phrase(x.text))
        .join(' · ');
    return `<section class="v-stack sec-sheet">
      <header>
      <h3>${h(stateName(s.state))}</h3><p>${h(summary || t('请结合原始评估表了解具体反应。', 'See the original assessment for details.'))}</p></header>
      ${secondsTrend(history)}
      <h3>${t('八项行为记录', 'Eight observations')}</h3>
      <div class="sec-items">${items
        .map((item, i) => {
          const x = rows[i] || {},
            status = Number(x.flag) || 0;
          return `<article><div class="v-between"><b>${itemName(i)}</b>${tag(t(...(flags[status] || flags[0])), status === 1 ? '' : 'plain')}</div>
        ${x.text ? `<p>${h(phrase(x.text))}</p>` : ''}
        ${x.count ? `<small>${i === 6 ? t('观察次数', 'Occurrences') : t('达标次数 / 测试次数', 'Successes / trials')}　${h(x.count)}</small>` : ''}
        ${professional ? `<small>${h(t(item[2], item[3]))}</small>` : ''}</article>`;
        })
        .join('')}</div>
      ${more(t('同期 CRS-R · 截至当天 7 日内', 'CRS-R · seven days ending on this date'), crs.map((a) => `<p class="v-line">${h(a.date)}　<b>${h(assessmentLabel(a))}</b> ${a.reviewed ? '' : tag(t('待核对', 'Pending'), 'warm')}</p>`).join('') || t('暂无同期记录', 'No records in this period'), true, 'file')}
      ${hint(t('两种量表的分数不能直接换算。请与评估人员核对行为变化和评估条件。', 'The scores are not interchangeable. Discuss observations and testing conditions with the examiner.'))}
    </section>`;
  }
  return { secondsFields, secondsDetail };
}
export { createSeconds };
