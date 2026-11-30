#!/usr/bin/env node
// Draws the rich menu v2 artwork (board LineAssetsV2) from config/richmenu.js
// into assets/richmenu/<key>.png: 2500x1686 PNG, under 1 MB. Same palette as
// the app: white surface, beige #ECEBE5 icon tiles, Ember-text #A33A0D icons,
// Text #303236 for the main action and the Open Muek block; titles 88 px
// semibold (14 px on a phone), hints 60 px regular #5C5F64, tabs 80 px.
// Run: node scripts/richmenu-art.js   (needs sharp; text is rendered by
// librsvg with the system sans, so check the PNGs after changing copy).
const sharp = require('sharp');
const path = require('path');
const { buildMenus, WIDTH, HEIGHT, STRIP, TAB_W, OPEN_X, COLS, ROWS, TAB_LABEL } = require('../config/richmenu');

const C = { surface: '#FFFFFF', beige: '#ECEBE5', text: '#303236', muted: '#5C5F64', emberText: '#A33A0D', line: '#ECEBE5' };
const ICON = {
  camera: '<path d="M4 8h3l2-3h6l2 3h3v12H4z"/><circle cx="12" cy="13" r="3.5"/>',
  chart: '<path d="M3 3v16a2 2 0 0 0 2 2h16"/><path d="M18 17V9"/><path d="M13 17V5"/><path d="M8 17v-3"/>',
  users: '<circle cx="9" cy="8" r="3"/><path d="M3 20c1-3 3-5 6-5s5 2 6 5"/><path d="M16 5a3 3 0 0 1 0 6"/><path d="M18 14c2 1 3 3 3 6"/>',
  calendar: '<rect x="3" y="4" width="18" height="18" rx="2"/><path d="M16 2v4"/><path d="M8 2v4"/><path d="M3 10h18"/>',
  list: '<path d="M8 6h13"/><path d="M8 12h13"/><path d="M8 18h13"/><path d="M3 6h.01"/><path d="M3 12h.01"/><path d="M3 18h.01"/>',
  plus: '<path d="M12 5v14"/><path d="M5 12h14"/>',
  sun: '<circle cx="12" cy="12" r="4"/><path d="M12 2v2"/><path d="M12 20v2"/><path d="m4.93 4.93 1.41 1.41"/><path d="m17.66 17.66 1.41 1.41"/><path d="M2 12h2"/><path d="M20 12h2"/><path d="m6.34 17.66-1.41 1.41"/><path d="m19.07 4.93-1.41 1.41"/>',
  check: '<path d="M20 6 9 17l-5-5"/>',
  note: '<path d="M15 2H6a2 2 0 0 0-2 2v16a2 2 0 0 0 2 2h12a2 2 0 0 0 2-2V7Z"/><path d="M14 2v4a2 2 0 0 0 2 2h4"/><path d="M10 13H8"/><path d="M16 17H8"/>',
  search: '<circle cx="11" cy="11" r="7"/><path d="m21 21-4.3-4.3"/>',
  bell: '<path d="M6 16v-5a6 6 0 0 1 12 0v5l2 2H4z"/><path d="M10 21h4"/>',
  open: '<path d="M15 3h6v6"/><path d="M10 14 21 3"/><path d="M18 13v6a2 2 0 0 1-2 2H5a2 2 0 0 1-2-2V8a2 2 0 0 1 2-2h6"/>',
};
const FONT = "Helvetica Neue, Helvetica, Arial, sans-serif";
const esc = (s) => s.replace(/&/g, '&amp;').replace(/</g, '&lt;');
const icon = (name, x, y, size, color) => `<g transform="translate(${x} ${y}) scale(${size / 24})" fill="none" stroke="${color}" stroke-width="2" stroke-linecap="round" stroke-linejoin="round">${ICON[name]}</g>`;

function svgFor(menu) {
  const parts = [`<rect width="${WIDTH}" height="${HEIGHT}" fill="${C.surface}"/>`];
  // Tab strip: Tasks · Financial (active underlined in ink) · Open Muek block.
  for (const [key, x] of [['tasks', 0], ['money', TAB_W]]) {
    const active = key === menu.key;
    parts.push(`<text x="${x + TAB_W / 2}" y="${STRIP / 2 + 28}" font-family="${FONT}" font-size="80" font-weight="600" text-anchor="middle" fill="${active ? C.text : C.muted}">${TAB_LABEL[key]}</text>`);
    if (active) parts.push(`<rect x="${x + 150}" y="${STRIP - 14}" width="${TAB_W - 300}" height="14" rx="7" fill="${C.text}"/>`);
  }
  parts.push(`<rect x="${OPEN_X}" y="0" width="${WIDTH - OPEN_X}" height="${STRIP}" fill="${C.text}"/>`);
  parts.push(icon('open', OPEN_X + 240, STRIP / 2 - 48, 96, '#FFFFFF'));
  parts.push(`<text x="${OPEN_X + 380}" y="${STRIP / 2 + 28}" font-family="${FONT}" font-size="80" font-weight="600" fill="#FFFFFF">Open Muek</text>`);
  parts.push(`<rect x="0" y="${STRIP - 4}" width="${OPEN_X}" height="4" fill="${C.line}"/>`);
  // Grid hairlines.
  parts.push(`<rect x="${COLS[1][0] - 2}" y="${STRIP}" width="4" height="${HEIGHT - STRIP}" fill="${C.line}"/>`);
  parts.push(`<rect x="${COLS[2][0] - 2}" y="${STRIP}" width="4" height="${HEIGHT - STRIP}" fill="${C.line}"/>`);
  parts.push(`<rect x="0" y="${ROWS[1][0] - 2}" width="${WIDTH}" height="4" fill="${C.line}"/>`);
  menu.cells.forEach((cell, i) => {
    const [x] = COLS[i % 3];
    const [y] = ROWS[Math.floor(i / 3)];
    const tileX = x + 90;
    const tileY = y + 120;
    parts.push(`<rect x="${tileX}" y="${tileY}" width="190" height="190" rx="48" fill="${cell.main ? C.text : C.beige}"/>`);
    parts.push(icon(cell.icon, tileX + 47, tileY + 47, 96, cell.main ? '#FFFFFF' : C.emberText));
    parts.push(`<text x="${x + 90}" y="${y + 450}" font-family="${FONT}" font-size="88" font-weight="600" fill="${C.text}">${esc(cell.title)}</text>`);
    parts.push(`<text x="${x + 90}" y="${y + 545}" font-family="${FONT}" font-size="60" font-weight="400" fill="${C.muted}">${esc(cell.hint)}</text>`);
  });
  return `<svg xmlns="http://www.w3.org/2000/svg" width="${WIDTH}" height="${HEIGHT}" viewBox="0 0 ${WIDTH} ${HEIGHT}">${parts.join('')}</svg>`;
}

(async () => {
  for (const menu of buildMenus('art', 'art')) {
    const out = await sharp(Buffer.from(svgFor(menu))).png({ compressionLevel: 9, palette: true }).toFile(menu.image);
    console.log(`${path.basename(menu.image)}: ${out.width}x${out.height}, ${out.size} bytes`);
  }
})();
