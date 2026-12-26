// Staff timeline only. The family inbox uses a narrower, explicit projection.
export function appendConnections(p, data, visits, add, t, collectionName) {
  for (const r of p.reportReleases || [])
    if (r.patientId === p.id && visits.has(r.visitId)) {
      add(
        'records',
        r.at,
        t('签发综合报告', 'Report signed') + ' · V' + r.version,
        [r.physician, r.date],
        r.brief,
        { action: 'timeline-sign', id: JSON.stringify([r.visitId, r.version]) },
      );
    }
  for (const [id, v] of Object.entries(p.collection || {})) {
    if (!visits.has(id)) continue;
    for (const [k, r] of Object.entries(v.rows || {}))
      for (const x of r.history || []) {
        const action =
          x.event === 'opened'
            ? t('发起补采', 'Collection requested')
            : x.event === 'closed'
              ? t('结束补采', 'Collection closed')
              : t('更新补采', 'Collection updated');
        add(
          'records',
          x.at,
          action + ' · ' + collectionName(k, t),
          [visits.get(id).date, x.actor, x.due],
          [x.reason, x.note].filter(Boolean).join(' · '),
          { action: 'timeline-source', id: JSON.stringify([id, k]) },
        );
      }
  }
  const reviews = [
    ...(data.dailyCareRecords || []).filter((r) => r.patientId === p.id),
    ...(p.records || []).filter((r) => r.volunteerRef && r.patientId === p.id),
  ];
  for (const r of reviews)
    for (const e of r.behaviorReview?.history || []) {
      const done = e.status === 'reviewed';
      add(
        'care',
        e.at,
        done ? t('已复核行为观察', 'Observation reviewed') : t('接手行为复评', 'Observation accepted'),
        [e.by, r.volunteerRef ? t('志愿者', 'Volunteer') : t('家属', 'Family')],
        e.note || '',
        e.assessmentId ? { action: 'scale-detail', id: e.assessmentId } : null,
      );
    }
  for (const x of p.careDecisions || [])
    add(
      'care',
      x.at,
      t('照护决定', 'Care decision') +
        ' · ' +
        (x.decision === 'keep'
          ? t('维持', 'Keep')
          : x.decision === 'defer'
            ? t('暂缓', 'Defer')
            : t('调整', 'Adjust')),
      [x.by, t('复核日期 ', 'Review date ') + x.nextReview],
      x.note,
    );
  if (p.phasePlan)
    add('calls', p.phasePlan.at, t('阶段随访计划', 'Milestone schedule'), [
      p.phasePlan.by,
      p.phasePlan.base,
    ]);
  for (const r of p.insightReviews || [])
    if (r.patientId === p.id)
      add(
        'care',
        r.at,
        t('跨模块变化复核', 'Care summary reviewed'),
        [r.by],
        [r.note, r.brief && t('家属说明 ', 'Shared with family ') + r.brief].filter(Boolean).join(' · '),
      );
  const eq = p.wearable;
  if (!eq) return;
  const ops = {
    bind: ['绑定手环', 'Device linked'],
    issue: ['发放手环', 'Device issued'],
    cancel: ['取消绑定', 'Link cancelled'],
    replace: ['更换手环', 'Device replaced'],
    return: ['回收手环', 'Device returned'],
  };
  for (const r of eq.history || [])
    add(
      'watch',
      r.at,
      t(...(ops[r.operation] || ['设备变更', 'Device change'])),
      [r.by, r.before, r.after],
      r.note,
    );
  const gapTypes = {
    charging: ['充电', 'Charging'],
    missing: ['缺测', 'Missing'],
    optical: ['光学信号中断', 'Optical gap'],
    removed: ['摘下', 'Removed'],
    offline: ['离线', 'Offline'],
  };
  for (const r of eq.gaps || [])
    add(
      'watch',
      r.start,
      t('登记手环中断', 'Wristband gap') + ' · ' + t(...(gapTypes[r.kind] || ['其他', 'Other'])),
      [r.by, r.end],
    );
  for (const r of eq.receipts || []) {
    const g = eq.gaps?.find((g) => g.id === r.gapId);
    add('watch', r.at, t('手环数据已补传', 'Offline samples restored'), [r.by, g?.start, g?.end]);
  }
  for (const r of eq.checks || []) {
    if (r.patientId !== p.id) continue;
    add(
      'watch',
      r.askedAt,
      t('发起时段核实', 'Gap review requested'),
      [r.askedBy, r.start, r.end],
      r.reason,
    );
    for (const reply of r.replies || [])
      add('watch', reply.at, t('收到随访反馈', 'Call feedback received'), [r.start, r.end]);
    if (r.status === 'done')
      add('watch', r.closedAt, t('手环时段已核实', 'Gap reviewed'), [r.by, r.start, r.end], r.result);
  }
}
