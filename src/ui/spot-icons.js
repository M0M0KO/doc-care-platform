// Small illustrations for destinations missing from the original sprite sheet.
// Keep the 64-unit artboard and dark outlines legible at navigation size.
const sheet = '<rect x="9" y="10" width="46" height="46" rx="7" fill="#fffdf4"/>';
const clip = '<path d="M23 8h5a4 4 0 0 1 8 0h5v9H23z" fill="#91d9e7"/>';
const badge =
  '<circle cx="48" cy="47" r="12" fill="#ffcd58"/><path d="m42 47 4 4 8-9" fill="none" stroke-width="3"/>';
const illustrations = {
  home: `<path d="M43 21V9h9v20" fill="#ffcd64"/>
    <path d="M10 28 32 10l22 18v25q0 4-4 4H14q-4 0-4-4Z" fill="#fffbee"/>
    <path d="M5 27 29 7q3-3 6 0l24 20c4 4-1 10-6 6L32 15 11 33c-5 4-10-2-6-6Z" fill="#71ceb5"/>
    <path d="M32 38c-2-2-8-5-8-10 0-5 6-7 8-2 3-5 8-3 8 2 0 5-6 8-8 10Z" fill="#ff8976"/>
    <path d="M25 57V46q0-5 7-5t7 5v11Z" fill="#ffd16a"/>
    <path d="M35 50v1" stroke-width="2.5"/>`,
  account: `<g transform="rotate(-6 32 32)">
    <rect x="4" y="12" width="54" height="40" rx="6" fill="#fffbef"/>
    <path d="M4 24v-6q0-6 6-6h42q6 0 6 6v6Z" fill="#78cfbb"/>
    <path d="M25 17h12" stroke-width="3"/>
    <circle cx="20" cy="33" r="5" fill="#ffd3ac"/>
    <path d="M11 45q1-8 9-8t9 8Z" fill="#79c6e8"/>
    <path d="M34 32h16m-16 7h7" fill="none" stroke="#6c9992" stroke-width="3"/></g>${badge}`,
  team: `<path d="M3 46V36q0-10 12-10t13 13v7Z" fill="#ffc664"/>
    <path d="M36 46V36q0-10 12-10t13 13v7Z" fill="#8ccce6"/>
    <circle cx="15" cy="20" r="8" fill="#ffdbb7"/><circle cx="49" cy="20" r="8" fill="#ffdbb7"/>
    <path d="M15 55v-5q0-14 17-14t17 14v5Z" fill="#6bceb1"/>
    <circle cx="32" cy="28" r="11" fill="#ffdbb7"/>
    <path d="M21 28c0-15 22-15 22 0-4-1-7-3-9-6-3 4-7 6-13 6Z" fill="#554640"/>
    <path d="m26 40 6 6 6-6m-15 9v6m18-6v6" fill="none"/>`,
  staff: `<g transform="rotate(5 32 32)">
    <rect x="5" y="17" width="54" height="38" rx="5" fill="#84cdec"/>
    <rect x="10" y="22" width="44" height="28" rx="2" fill="#fffdf4"/>
    <path d="M25 16V5h14v11" fill="#ffce64"/><path d="M21 16h22v9H21z" fill="#a9e9d6"/>
    <path d="M19 31h6v5h5v6h-5v5h-6v-5h-5v-6h5z" fill="#ff8272"/>
    <path d="M35 34h13m-13 8h9" stroke="#76a9a0" stroke-width="3"/></g>`,
  chart: `<g transform="rotate(-4 32 32)">${sheet}
    <path d="M16 48V37h7v11z" fill="#75cdb4"/><path d="M28 48V30h7v18z" fill="#ffcd58"/>
    <path d="M40 48V22h7v26z" fill="#85c6ec"/>
    <path d="m13 31 14-11 7 3L53 7m-9 0h9v9" stroke="#bc513b" stroke-width="3.6" fill="none"/></g>`,
  database: `<path d="M7 15v32c0 13 43 13 43 0V15" fill="#78c9b1"/>
    <ellipse cx="28.5" cy="15" rx="21.5" ry="9" fill="#d2f6e7"/>
    <path d="M7 25c0 13 43 13 43 0M7 36c0 13 43 13 43 0" fill="none"/>
    <path d="M16 27v-1m0 13v-1m0 12v-1" stroke="#fff" stroke-width="3"/>
    <path d="M43 22h12m-10 1v14L35 52q-2 6 4 6h19q6 0 3-6L52 37V23" fill="#f3fcff"/>
    <path d="M41 45q4-3 8 0t7 0l5 8q2 5-3 5H39q-5 0-4-5Z" fill="#87cff6"/>`,
  notes: `<g transform="rotate(5 32 32)">${sheet}${clip}
    <path d="m15 26 3 3 5-6m-8 13 3 3 5-6m-8 13 3 3 5-6" fill="none" stroke="#20826b" stroke-width="3"/>
    <path d="M29 26h17m-17 10h14m-14 10h10" stroke="#85aba2" stroke-width="3"/></g>
    <path d="m38 55 1-10 16-23q2-3 7 4L46 50Z" fill="#ffcb58"/>
    <path d="m38 55 1-10 7 5Z" fill="#ffe1bb"/>`,
  settings: `<g transform="rotate(-5 32 32)">${sheet}
    <path d="M16 22h32M16 33h32M16 44h32" fill="none" stroke-width="3"/>
    <circle cx="25" cy="22" r="5" fill="#ffc657"/>
    <circle cx="39" cy="33" r="5" fill="#74ccac"/>
    <circle cx="29" cy="44" r="5" fill="#88caf0"/></g>`,
  oral: `<path d="M30 11c8-1 11-6 18-3 14 7 1 24 0 31-4 25-11 20-13 11-1-6-1-13-5-13s-5 7-6 13c-2 9-9 14-13-11C10 32-3 15 11 8c7-3 11 2 19 3Z" fill="#fffefa"/>
    <path d="M15 15q-5 3-1 11" fill="none" stroke="#b3dfed" stroke-width="4"/>
    <path d="M51 9q0 9 9 9-9 0-9 9 0-9-9-9 9 0 9-9Z" fill="#ffcf4f"/>`,
  nutrition: `<path d="M16 9h30v31q0 6-6 6H22q-6 0-6-6Z" fill="#fffdf4"/>
    <path d="M16 26q8-4 15 0t15 0v14q0 6-6 6H22q-6 0-6-6Z" fill="#ffd076"/>
    <path d="M14 9h34M26 9a5 5 0 0 1 10 0M31 47v3q0 9 11 9h5q10 0 10-10V34" fill="none"/>
    <path d="M27 46h8v6h-8zM53 26h8v9h-8Z" fill="#79cdba"/>
    <path d="M23 16h6m-6 6h4m-4 6h6m-6 6h4" stroke-width="2"/>`,
  rehab: `<path d="M10 27q3-4 7 1l4 5V15q3-7 7-1v11V8q3-6 7 0v17V12q4-6 7 1v14-8q4-5 7 0v19q0 8-8 13H23L10 34q-2-3 0-7Z" fill="#fed3ac"/>
    <path d="M21 50h22v8H21z" fill="#71c9b5"/>
    <path d="M5 22q0-11 10-15M53 10q6 5 6 13" stroke-width="3" stroke="#27937c" fill="none"/>`,
};
export function spotIcon(name) {
  if (!Object.hasOwn(illustrations, name)) return '';
  return `<span aria-hidden="true" class="v-art art-${name}"><svg viewBox="0 0 64 64" fill="none" stroke="#194941" stroke-width="2.1" stroke-linecap="round" stroke-linejoin="round" width="100%" height="100%">${illustrations[name]}</svg></span>`;
}
