import { scheduledTime } from './schedule.js';
import { state } from '../../data/store.js';

export function watchRows(devices, ui) {
  const { h, t, tag, btn, action, more, pic, patientOption } = ui;
  function duration(minutes) {
    const hours = Math.floor(minutes / 60);
    const rest = minutes % 60;
    return [
      hours && t(`${hours} 小时`, `${hours} h`),
      (rest || !hours) && t(`${rest} 分钟`, `${rest} min`),
    ]
      .filter(Boolean)
      .join(' ');
  }
  const events = {
    missing: ['无读数', 'Missing readings'],
    removed: ['手表摘下', 'Watch removed'],
    recovered: ['恢复读数', 'Readings restored'],
  };
  return devices
    .map((d) => {
      const { wear } = d;
      const removed = wear.contact === 'removed';
      const missing = wear.skinTemperature == null;
      const value = removed
        ? t(`已摘下 ${duration(wear.removedMinutes)}`, `Removed for ${duration(wear.removedMinutes)}`)
        : missing
          ? t(
              `无读数 ${duration(wear.missingMinutes)}`,
              `No readings for ${duration(wear.missingMinutes)}`,
            )
          : t(`贴肤温度 ${wear.skinTemperature} °C`, `Skin temperature ${wear.skinTemperature} °C`);
      const log = state.careEvents
        .filter((event) => event.deviceId === d.id && event.patientId === d.patientId)
        .reverse();
      return `<article class="v-line v-task">
      ${pic('watch')}<div class="v-task-main">
        <div class="v-row"><strong>${h(patientOption(d.patientId))}</strong>${tag(value, removed || missing ? 'warm' : '')}</div>
        <p class="v-muted">${h(d.id)} · ${t('过去 24 小时佩戴', 'Worn in 24 h')} <span class="wear-duration">${h(duration(wear.wornMinutes))}</span></p>
        ${
          log.length
            ? more(
                t('佩戴记录', 'Wear log') + ' (' + log.length + ')',
                log
                  .map(
                    (e) =>
                      `<p>${h(scheduledTime(e.date) || e.date)} · ${h(Object.hasOwn(events, e.type) ? t(...events[e.type]) : e.type)} · ${h(duration(e.minutes))}</p>`,
                  )
                  .join(''),
                false,
                'time',
              )
            : ''
        }
      </div>
      <div class="v-row watch-actions">
        ${btn('chart', t('看趋势', 'Trends'), action('wearable-view', 'patient:' + d.patientId), 'soft')}
        ${btn('watch', t('记录佩戴', 'Log wear'), action('simulate', d.id), 'soft')}
        ${btn('folder', t('看档案', 'File'), action('patient', d.patientId), 'plain')}
      </div></article>`;
    })
    .join('');
}
