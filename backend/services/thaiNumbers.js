// Thai number words -> integer, for speech transcripts ("หนึ่งร้อยยี่สิบ" = 120).
// Pure, no DB. Covers digits หนึ่ง..เก้า, เอ็ด, ยี่, สิบ, ร้อย, พัน, หมื่น, แสน and the
// colloquial "ร้อยนึง" (= 100). ล้าน is not read (above the ฿1,000,000 cap).
const DIGITS = { ศูนย์: 0, หนึ่ง: 1, นึง: 1, สอง: 2, สาม: 3, สี่: 4, ห้า: 5, หก: 6, เจ็ด: 7, แปด: 8, เก้า: 9 };
const UNITS = { สิบ: 10, ร้อย: 100, พัน: 1000, หมื่น: 10000, แสน: 100000 };
const TOKEN = /^(ศูนย์|หนึ่ง|นึง|เอ็ด|สอง|สาม|สี่|ห้า|หก|เจ็ด|แปด|เก้า|ยี่|สิบ|ร้อย|พัน|หมื่น|แสน)/;

// "หนึ่งร้อยยี่สิบ" -> 120; anything that isn't a whole number phrase -> null.
function parseThaiNumber(input) {
  let s = String(input || '').replace(/\s+/g, '');
  if (!s) return null;
  let total = 0;
  let digit = null; // a digit word waiting for its unit
  let yi = false; // ยี่ seen, needs สิบ
  let last = Infinity; // magnitude of the last unit (must fall)
  let lastWasBigUnit = false;
  let any = false;
  while (s) {
    const m = TOKEN.exec(s);
    if (!m) return null;
    const w = m[1];
    s = s.slice(w.length);
    any = true;
    if (w === 'ยี่') {
      if (digit !== null || yi) return null;
      yi = true;
      lastWasBigUnit = false;
    } else if (w === 'เอ็ด') {
      if (digit !== null || yi || total === 0 || last === 1 || last === Infinity) return null;
      total += 1;
      last = 1;
      lastWasBigUnit = false;
    } else if (w in DIGITS) {
      if (yi) return null;
      if (w === 'นึง' && lastWasBigUnit && !s && digit === null) { lastWasBigUnit = false; continue; } // "ร้อยนึง"
      if (digit !== null || last === 1) return null;
      digit = DIGITS[w];
      lastWasBigUnit = false;
    } else {
      const u = UNITS[w];
      if (u >= last) return null;
      let d = digit;
      if (yi) d = 2;
      else if (d === null) d = 1; // "สิบ", "ร้อย", "พัน" alone
      if (d === 0) return null;
      total += d * u;
      digit = null;
      yi = false;
      last = u;
      lastWasBigUnit = u >= 100;
    }
  }
  if (!any || yi) return null;
  if (digit !== null) {
    if (last === 1) return null;
    if (last === 100) return null; // "ร้อยห้า": 105 or 150, let the model decide
    if (last >= 1000) total += (digit * last) / 10; // "สองพันห้า" = 2500
    else total += digit;
  }
  return total > 0 ? total : null;
}

function countTokens(str) {
  let n = 0;
  let r = str.replace(/\s+/g, '');
  let m;
  while (r && (m = TOKEN.exec(r))) { n++; r = r.slice(m[1].length); }
  return n;
}

// Splits "กาแฟ หนึ่งร้อยยี่สิบบาท" into { words, amount }: the longest trailing
// run of number words (after an optional บาท), preferring a start after a space.
function splitTrailingThaiNumber(text) {
  const raw = String(text || '').replace(/\s+/g, ' ').trim();
  const t = raw.replace(/\s*(?:บาท|บ\.|baht|thb|฿)(?:\s*ถ้วน)?$/i, '').trim();
  const baht = t !== raw;
  if (!t) return null;
  const starts = [0];
  for (let i = 0; i < t.length; i++) if (t[i] === ' ') starts.push(i + 1);
  const all = [...starts];
  for (let i = 1; i < t.length; i++) if (!starts.includes(i)) all.push(i);
  for (const [pass, list] of [[0, starts], [1, all]]) {
    for (const i of list) {
      const part = t.slice(i);
      const amount = parseThaiNumber(part);
      if (amount === null) continue;
      const tokens = countTokens(part);
      const hasUnit = /(สิบ|ร้อย|พัน|หมื่น|แสน)/.test(part);
      // a lone digit word ("หก") needs a space before it and บาท after it
      if (tokens === 1 && !hasUnit && !(pass === 0 && baht && i > 0 && t[i - 1] === ' ') && !(pass === 1 && baht)) continue;
      // glued to the previous word: needs บาท, or a unit with a digit ("น้องแสน" is a name)
      if (pass === 1 && !(baht || (hasUnit && tokens >= 2))) continue;
      return { words: t.slice(0, i).trim(), amount };
    }
  }
  return null;
}

module.exports = { parseThaiNumber, splitTrailingThaiNumber };
