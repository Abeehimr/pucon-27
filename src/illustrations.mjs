// Original competition pictograms on a shared 96-unit grid.
const symbols = [
  '<path d="m34 28-20 20 20 20m28-40 20 20-20 20M55 20 41 76"/>',
  '<rect x="18" y="25" width="60" height="46" rx="3"/><path d="m29 39 12 9-12 9m20 3h17M38 80h20"/>',
  '<rect x="12" y="20" width="72" height="56" rx="3"/><path d="M12 34h72M22 27h1m8 0h1m8 0h1m-2 17-10 10 10 10m18-20 10 10-10 10"/>',
  '<path d="M48 19 22 35v29l26 15 26-15V35L48 19m0 0v60M22 35l52 29M74 35 22 64"/><circle cx="48" cy="48" r="9"/>',
  '<path d="M17 17v62h66M30 66V49h12v17m9 0V35h12v31m9 0V23h12v43M24 38l20-12 18 4 17-14"/>',
  '<path d="M48 12 76 24v29c0 15-13 25-28 31-15-6-28-16-28-31V24z"/><path d="m36 48 9 9 17-20"/>',
  '<path d="M31 34a17 17 0 1 1 24 15c-6 4-7 8-7 13m0 12h.1"/><circle cx="48" cy="48" r="38"/>',
  '<path d="M15 80c0-30 66-9 66-48 0-13-13-17-25-17"/><rect x="29" y="29" width="34" height="24" rx="4"/><circle cx="36" cy="41" r="4"/><circle cx="56" cy="41" r="4"/><path d="M46 29V19"/>',
  '<circle cx="48" cy="48" r="34"/><path d="M22 40h22v19H22zm30 0h22v19H52zM44 48h8M28 35v-6m10 6v-6m20 6v-6m10 6v-6M28 64v5m10-5v5m20-5v5m10-5v5"/>',
  '<path d="M17 57v-9l12-8 10-15h22l12 15 10 8v9H17Z"/><circle cx="31" cy="60" r="10"/><circle cx="65" cy="60" r="10"/><path d="M42 40h19m10-24 7-7m-11 0 4 7"/>',
  '<rect x="12" y="20" width="72" height="56" rx="2"/><path d="M48 20v56M12 36h12v24H12m72-24H72v24h12"/><circle cx="48" cy="48" r="10"/><circle cx="66" cy="31" r="4"/>',
  '<rect x="15" y="15" width="66" height="66" rx="3"/><path d="M15 32h66M35 32v49M43 42h29v17H43zm0 26h14m5 0h10M23 23h4"/>',
  '<path d="M24 28h48c13 0 21 31 14 41-6 8-16-6-22-9H32c-6 3-16 17-22 9-7-10 1-41 14-41Z"/><path d="M28 39v18m-9-9h18m28-6h.1m11 11h.1"/>',
  '<rect x="18" y="30" width="60" height="46" rx="2"/><path d="m18 30 58-12 3 12m-42-8 7 8m16-13 7 9M42 44l16 10-16 10z"/>',
  '<circle cx="48" cy="48" r="35"/><path d="m48 33 14 10-5 16H39l-5-16zM48 33V13m14 30 20-6M57 59l13 16M39 59 26 75m8-32-20-6"/>',
  '<path d="M22 51c-5-4-5-14 1-20l14-12 12 9 9-3 15 14v14L58 69H36L22 51Zm15-32v18m12-9v16m9-19v19m-22 25v10h22V69"/>',
  '<path d="M20 66V30l28-15 28 15v36L48 81 20 66Zm0-36 28 16 28-16M48 46v35"/><path d="m31 24 28 16v14"/>'
];
const colors = ['#D0EA6B','#22E6F2','#6263E2','#B63CE8','#F4D348','#22E6F2','#D0EA6B','#22E6F2','#F4D348','#B63CE8','#D0EA6B','#6263E2','#22E6F2','#B63CE8','#D0EA6B','#F4D348','#6263E2'];

export function illustration(index) {
  const color = colors[index];
  return `<svg xmlns="http://www.w3.org/2000/svg" viewBox="0 0 96 96"><rect width="96" height="96" fill="#0F161C"/><path d="M0 16h96M0 32h96M0 48h96M0 64h96M0 80h96M16 0v96M32 0v96M48 0v96M64 0v96M80 0v96" stroke="${color}" opacity=".12" stroke-width=".5"/><path d="M3 20V3h17m56 90h17V76" fill="none" stroke="${color}" stroke-width="2"/><g stroke="${color}" fill="none" stroke-width="3" stroke-linecap="round" stroke-linejoin="round">${symbols[index]}</g></svg>`;
}
