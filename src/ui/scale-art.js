export function scaleArt(type) {
  const art =
    type === 'SECONDs'
      ? '<rect x="15" y="12" width="70" height="82" rx="8" fill="#ffb88a"/><rect x="22" y="19" width="56" height="68" rx="4" fill="white" stroke="none"/><rect x="34" y="6" width="32" height="18" rx="5" fill="#ffe39b"/><path d="M29 38h19m-19 17h19m-19 17h19"/>' +
        [32, 49, 66]
          .map(
            (y) =>
              `<rect x="57" y="${y}" width="13" height="12" rx="2" fill="#ffe0ad" stroke-width="2.7"/>`,
          )
          .join('')
      : '<rect x="15" y="12" width="70" height="82" rx="8" fill="#9bdfce"/><rect x="22" y="19" width="56" height="68" rx="4" fill="white" stroke="none"/><rect x="34" y="6" width="32" height="18" rx="5" fill="#ffe39b"/>' +
        [37, 54, 71]
          .map(
            (y) =>
              `<path transform="translate(29 ${y})" d="M0 0l4 5 9-10" stroke="#268c70"/><path d="M50 ${y}h18"/>`,
          )
          .join('');
  return `<svg class="scale-art" viewBox="0 0 100 100" stroke="#194d50" stroke-width="3.7" fill="none" stroke-linecap="round" stroke-linejoin="round" aria-hidden="true">${art}</svg>`;
}
