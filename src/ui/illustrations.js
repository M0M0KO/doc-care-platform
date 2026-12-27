import { spotIcon } from './spot-icons.js';

const paths = {
  pin: 'm15 3 6 6-2 1-3 3-1 5-9-9 5-1 3-3zM10.5 13.5 4 20',
  panel: 'M5 4h14a2 2 0 0 1 2 2v12a2 2 0 0 1-2 2H5a2 2 0 0 1-2-2V6a2 2 0 0 1 2-2Zm4 0v16m7-11-3 3 3 3',
  tasks:
    'M9 5H6a2 2 0 0 0-2 2v12a2 2 0 0 0 2 2h12a2 2 0 0 0 2-2V7a2 2 0 0 0-2-2h-3M10 3h4a1 1 0 0 1 1 1v3H9V4a1 1 0 0 1 1-1Zm-2 11 2.5 2.5L16 11',
  desktop:
    'M5 4h14a2 2 0 0 1 2 2v9a2 2 0 0 1-2 2H5a2 2 0 0 1-2-2V6a2 2 0 0 1 2-2Zm7 13v4m-4 0h8M8 9h3m-3 4h8',
  archive: 'M3 4h18v5H3zM5 9v9a2 2 0 0 0 2 2h10a2 2 0 0 0 2-2V9m-9 4h4',
  history: 'M3 5v5h5m-5 0a9 9 0 1 1 .7 6M12 7v5l3 2',
  bot: 'M12 3v4m-2-4h4M7 7h10a3 3 0 0 1 3 3v7a3 3 0 0 1-3 3H7a3 3 0 0 1-3-3v-7a3 3 0 0 1 3-3Zm-5 5v3m20-3v3M9 12v1m6-1v1m-5 3h4',
  team: 'M3 20v-1a5 5 0 0 1 5-5h2a5 5 0 0 1 5 5v1M13 7a4 4 0 1 1-8 0 4 4 0 0 1 8 0M16 4a3.5 3.5 0 0 1 0 7m1 4a5 5 0 0 1 4 5',
  arrow: 'M4 12h15m-6-6 6 6-6 6',
  home: 'M3 10l9-7 9 7v10a1 1 0 0 1-1 1h-5v-7H9v7H4a1 1 0 0 1-1-1z',
  family:
    'M14 21v-2a5 5 0 0 0-5-5H7a5 5 0 0 0-5 5v2M12 7a4 4 0 1 1-8 0 4 4 0 0 1 8 0M16 4a3.5 3.5 0 0 1 0 7m1 4a5 5 0 0 1 5 5v1',
  staff:
    'M5 5h4M15 5h4a2 2 0 0 1 2 2v13H3V7a2 2 0 0 1 2-2M9 3h6v5H9zM10 12a2 2 0 1 1-4 0 2 2 0 0 1 4 0M5 17q3-4 6 0m3-5h4m-4 4h3',
  globe: 'M22 12a10 10 0 1 1-20 0 10 10 0 1 1 20 0M2 12h20M12 2c5 5 5 15 0 20-5-5-5-15 0-20Z',
  speaker: 'M11 3 5 8H2v8h3l6 5zM15 8a6 6 0 0 1 0 8m3-11a10 10 0 0 1 0 14',
  stop: 'M5 5h14v14H5z',
  plus: 'M12 5v14M5 12h14',
  check: 'M4 13l5 5L20 6',
  ok: 'M7 12l3 3 6-7M22 12a10 10 0 1 1-20 0 10 10 0 1 1 20 0Z',
  info: 'M22 12a10 10 0 1 1-20 0 10 10 0 1 1 20 0ZM12 16v-5m0-4v.3',
  mark: 'M12 22s8-8 8-13a8 8 0 0 0-16 0c0 5 8 13 8 13ZM15 9a3 3 0 1 1-6 0 3 3 0 0 1 6 0Z',
  edit: 'M15 5l4 4M3 21l5-1L21 7a2 2 0 0 0 0-3l-1-1a2 2 0 0 0-3 0L4 16z',
  notes: 'M5 4h4m6 0h4a1 1 0 0 1 1 1v16H4V5a1 1 0 0 1 1-1ZM9 2h6v5H9zM8 12h8m-8 4h5',
  file: 'M5 2h9l5 5v15H5zM14 2v6h5M8 12h8m-8 4h6',
  folder: 'M3 5h7l2 2h9v13H3zm0 6h18',
  watch: 'M8 2h8l1 4M7 18l1 4h8l1-4M8 6h8q3 0 3 3v6q0 3-3 3H8q-3 0-3-3V9q0-3 3-3zM9 12h2l1-2 1 4 1-2h2',
  camera: 'M3 7h4l2-3h6l2 3h4a1 1 0 0 1 1 1v11H2V8a1 1 0 0 1 1-1ZM16 13a4 4 0 1 1-8 0 4 4 0 1 1 8 0Z',
  chat: 'M5 4h14a3 3 0 0 1 3 3v8a3 3 0 0 1-3 3h-9l-6 4v-4a3 3 0 0 1-2-3V7a3 3 0 0 1 3-3ZM7 10h10M7 14h6',
  heart: 'M12 21 4 13C-2 7 6-1 12 6c6-7 14 1 8 7z',
  phone: 'M4 3l4-.5 2.5 6L8 11a16 16 0 0 0 5 5l2.5-2.5 6 2.5-.5 4C13 25 0 11 4 3Z',
  search: 'M17 10a7 7 0 1 1-14 0 7 7 0 1 1 14 0ZM15 15l6 6',
  time: 'M22 12a10 10 0 1 1-20 0 10 10 0 1 1 20 0ZM12 6v6l4 2',
  calendar: 'M3 5h18v16H3zM7 3v4m10-4v4M3 10h18m-12 5 2 2 4-4',
  menu: 'M3 3h7v7H3zM14 3h7v7h-7zM3 14h7v7H3zM14 14h7v7h-7z',
  alert: 'M12 3 1.5 21h21ZM12 10v4m0 3v.1',
  battery: 'M2 7h17v10H2zM22 11v2M5 10v4m4-4v4m4-4v4',
  charge: 'M13 2 4 14h7l-1 8 10-13h-8z',
  closed: 'M4 4l16 16M4 20 20 4',
  pause: 'M8 4v16m8-16v16',
  book: 'M12 6Q7 3 2 5v15q5-2 10 1 5-3 10-1V5q-5-2-10 1Zm0 0v15',
  hand: 'M4 13a1.5 1.5 0 0 1 2-2l2 2V5a1.5 1.5 0 0 1 3 0v5-7a1.5 1.5 0 0 1 3 0v7-5a1.5 1.5 0 0 1 3 0v6-3a1.5 1.5 0 0 1 3 0v7a7 7 0 0 1-13 4Z',
  database: 'M20 6c0 4-16 4-16 0s16-4 16 0ZM4 6v12c0 4 16 4 16 0V6M4 12c0 4 16 4 16 0',
  close: 'M6 6l12 12M6 18 18 6',
  save: 'M3 3h15l3 3v15H3zM8 3v6h8V3M7 20v-7h10v7',
  person: 'M16 7a4 4 0 1 1-8 0 4 4 0 0 1 8 0ZM4 21a8 7 0 0 1 16 0',
  question: 'M22 12a10 10 0 1 1-20 0 10 10 0 1 1 20 0ZM9 9a3 3 0 1 1 4 3c-1 .5-1 1-1 2m0 3v.15',
  bell: 'M5 10a7 7 0 1 1 14 0v4l2 3H3l2-3ZM9 20q3 4 6 0',
  down: 'M5 9l7 7 7-7',
  settings:
    'M3 6h5m4 0h9M3 12h10m4 0h4M3 18h3m4 0h11M8 6a2 2 0 1 0 4 0 2 2 0 1 0-4 0m5 6a2 2 0 1 0 4 0 2 2 0 1 0-4 0m-7 6a2 2 0 1 0 4 0 2 2 0 1 0-4 0',
  chart: 'M3 4v16h18M8 15v-4m5 4V5m5 10V8',
};
const icon = (name, size = 22) =>
  `<svg width="${size}" height="${size}" aria-hidden="true" class="v-icon" viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="1.85" stroke-linejoin="round" stroke-linecap="round"><path d="${paths[name] || paths.info}"/></svg>`;
const sprites = [
  'note',
  'camera',
  'assistant',
  'watch',
  'report',
  'family',
  'call',
  'folder',
  'calendar',
  'eeg',
  'mri',
  'pet',
  'inpatient',
  'discharge',
  'homecare',
  'thermo',
  'ear',
  'eye',
];
function pic(name) {
  const i = sprites.indexOf(name);
  if (i < 0)
    return spotIcon(name) || `<span class="v-graphic" aria-hidden="true">${icon(name, 38)}</span>`;
  return `<span aria-hidden="true" class="v-art ${i < 9 ? 'v-art-a' : 'v-art-b'} art-${name}" style="--col:${[1.2, 49.1, 97.8][i % 3]}%;--row:${[1.9, 50, 99][Math.floor((i % 9) / 3)]}%"></span>`;
}
const logo = `<svg width="44" height="44" aria-hidden="true" viewBox="0 0 46 46"><rect width="46" height="46" rx="15" fill="#116b5c"/><path d="M31 14a12 12 0 1 0 0 18" fill="none" stroke="white" stroke-width="4.7" stroke-linecap="round"/><path fill="#ffdc85" d="M30 28c-1-1-6-4-6-7 0-4 4-5 6-2 2-3 6-2 6 2 0 3-5 6-6 7"/></svg>`;

export { pic, icon, logo };
