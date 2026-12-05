// LINE Flex cards v2 (board LineAssetsV2 + LineGroup; MUEK_REDESIGN_HANDOFF.md
// 2.12): white bubble, a 40px icon tile (beige #ECEBE5 with an Ember-text
// icon; Ember #E65416 with a white icon when something is complete), a small
// context line on top (dates and times live only there), a semibold title,
// at most three rows on hairlines, at most one dark pill button. Secondary
// actions are quick replies (3 at most). Grey text is #5C5F64 (6.4:1). Three
// weights: bold for the big number, semibold for titles/tags/highlighted
// values, regular for the rest. System font. Every card has an altText.
// Copy comes from services/voice.js; nothing here logs message content.

const C = {
  surface: '#FFFFFF', beige: '#ECEBE5', text: '#303236', muted: '#5C5F64',
  ember: '#E65416', emberText: '#A33A0D', income: '#1F7A4A', incomeBg: '#D9EDE1', down: '#B42318',
};

const BASE = () => String(process.env.PUBLIC_BASE_URL || '').replace(/\/+$/, '');
const iconUrl = (name, tone) => (BASE() ? `${BASE()}/liff/img/icons/${name}-${tone}.png` : null);
const liffUrl = (query = '') => (process.env.LIFF_ID ? `https://liff.line.me/${process.env.LIFF_ID}${query ? `?${query}` : ''}` : null);

// 40px tile; done = Ember with a white icon.
function tile(icon, { done = false } = {}) {
  const url = iconUrl(icon, done ? 'white' : 'ember');
  return {
    type: 'box', layout: 'vertical', width: '40px', height: '40px', cornerRadius: '10px', flex: 0,
    backgroundColor: done ? C.ember : C.beige, justifyContent: 'center', alignItems: 'center',
    contents: url ? [{ type: 'image', url, size: '24px', aspectMode: 'fit', aspectRatio: '1:1' }] : [{ type: 'filler' }],
  };
}

// LINE breaks Thai text mid-word. Put U+200B (a break point, invisible)
// between two adjacent Thai-script words, and only there: never next to a
// digit, ฿ amount, Latin word (names), date or time. Idempotent.
const THAI_WORD = /^[\u0E00-\u0E7F]+$/;
let segmenter = null;
function thaiBreaks(str) {
  const s = String(str == null ? '' : str).replace(/\u200B/g, '');
  if (!/[\u0E00-\u0E7F]/.test(s)) return s;
  try { segmenter = segmenter || new Intl.Segmenter('th', { granularity: 'word' }); } catch { return s; }
  let out = '';
  let prevThai = false;
  for (const seg of segmenter.segment(s)) {
    const thai = !!seg.isWordLike && THAI_WORD.test(seg.segment);
    if (thai && prevThai) out += '\u200B';
    out += seg.segment;
    prevThai = thai;
  }
  return out;
}

// noBreak: true leaves the string whole (names must never get break points).
function text(t, { noBreak = false, ...o } = {}) {
  const raw = String(t || ' ');
  return { type: 'text', text: (noBreak ? raw : thaiBreaks(raw)).slice(0, 2000), wrap: true, color: C.text, size: 'sm', ...o };
}
const muted = (t, o = {}) => text(t, { color: C.muted, size: 'xs', ...o });
const sep = () => ({ type: 'separator', color: C.beige, margin: 'md' });

// Progress bar: pct 0..100, Ember (or red when over).
function bar(pct, { over = false } = {}) {
  const w = Math.max(0, Math.min(100, Math.round(pct)));
  return {
    type: 'box', layout: 'vertical', height: '6px', cornerRadius: '3px', backgroundColor: C.beige, margin: 'sm',
    contents: [{ type: 'box', layout: 'vertical', height: '6px', cornerRadius: '3px', width: `${Math.max(w, 1)}%`, backgroundColor: over ? C.down : C.ember, contents: [{ type: 'filler' }] }],
  };
}

// A row: label left, value right (regular unless highlighted).
// noBreakLabel/noBreakValue: a side that is a name stays whole.
// nowrap: one line each (ellipsis on the label); valueSize shrinks the value.
function row(label, value, { color = C.text, weight = 'regular', nowrap = false, valueSize, margin = 'md', noBreakLabel = false, noBreakValue = false, labelFlex, valueFlex, labelWrap } = {}) {
  const l = nowrap ? { flex: 2, wrap: false, color: C.muted } : { flex: 3, color: C.muted };
  if (labelFlex) l.flex = labelFlex;
  if (labelWrap) l.wrap = true;
  const v = { flex: valueFlex || (nowrap ? 3 : 2), align: 'end', color, weight, ...(nowrap ? { wrap: false } : {}), ...(valueSize ? { size: valueSize } : {}) };
  return { type: 'box', layout: 'horizontal', margin, contents: [text(label, { ...l, noBreak: noBreakLabel }), text(value, { ...v, noBreak: noBreakValue })] };
}

// Header: tile + context line + title (and an optional amount on the right).
// noBreakContext / noBreakTitle / noBreakSub: that string holds a person's name.
function head({ icon, done, context, title, amount, noBreakContext = false, noBreakTitle = false }) {
  const titleBox = { type: 'box', layout: 'vertical', flex: 1, spacing: 'xs', contents: [muted(context, { wrap: false, noBreak: noBreakContext }), text(title, { weight: 'bold', size: 'md', noBreak: noBreakTitle })] };
  const contents = [tile(icon, { done }), titleBox];
  if (amount) contents.push(text(amount, { weight: 'bold', size: 'lg', align: 'end', flex: 0, gravity: 'bottom' }));
  return { type: 'box', layout: 'horizontal', spacing: 'md', alignItems: 'center', contents };
}

function pill(label, action) {
  return { type: 'button', style: 'primary', color: C.text, height: 'sm', action: { ...action, label: String(label).slice(0, 40) } };
}

// bubble({ icon, done, context, title, amount, sub, body: [...], button, heroUrl, alt })
function bubble({ icon = 'check', done = false, context, title, amount, sub, body = [], button, heroUrl, alt, hero, noBreakContext = false, noBreakTitle = false, noBreakSub = false }) {
  const contents = [head({ icon, done, context, title, amount, noBreakContext, noBreakTitle })];
  if (sub) contents.push(muted(sub, { size: 'sm', margin: 'md', noBreak: noBreakSub }));
  contents.push(...body);
  const b = {
    type: 'bubble', size: 'kilo',
    body: { type: 'box', layout: 'vertical', paddingAll: '16px', backgroundColor: C.surface, contents },
    styles: { body: { backgroundColor: C.surface } },
  };
  if (hero) b.hero = hero;
  else if (heroUrl) b.hero = { type: 'image', url: heroUrl, size: 'full', aspectRatio: '20:9', aspectMode: 'cover' };
  if (button) b.footer = { type: 'box', layout: 'vertical', paddingAll: '12px', paddingTop: '0px', contents: [button] };
  return { type: 'flex', altText: String(alt || title).slice(0, 400), contents: b };
}

// Quick replies: [{ label, data, display } | { label, text } | { label, uri }], 3 at most.
function quickReplies(items) {
  const list = items.filter(Boolean).slice(0, 3).map((q) => {
    let action;
    if (q.uri) action = { type: 'uri', label: q.label.slice(0, 20), uri: q.uri };
    else if (q.data) action = { type: 'postback', label: q.label.slice(0, 20), data: q.data, displayText: q.display || q.label };
    else if (q.camera) action = { type: 'camera', label: q.label.slice(0, 20) };
    else action = { type: 'message', label: q.label.slice(0, 20), text: (q.text || q.label).slice(0, 300) };
    return { type: 'action', action };
  });
  return list.length ? { items: list } : undefined;
}

function withQuick(message, items) {
  const qr = quickReplies(items);
  return qr ? { ...message, quickReply: qr } : message;
}

// Budget line on the Saved card: "฿1,240 of ฿4,500" with a bar; near or over
// the limit only this line changes (Ember bar, "฿31 left" in Ember text, "93% of
// ฿450 this cycle"; red only when over).
function budgetLine({ line, pct, near = false, over = false, highlight = '' }) {
  if (over) return [text(highlight, { color: C.down, weight: 'bold', margin: 'lg' }), muted(line), bar(100, { over: true })];
  if (near) return [text(highlight, { color: C.emberText, weight: 'bold', margin: 'lg' }), muted(line), bar(pct)];
  return [muted(line, { size: 'sm', margin: 'lg' }), bar(pct)];
}

module.exports = { C, thaiBreaks, tile, text, muted, sep, bar, row, head, pill, bubble, quickReplies, withQuick, budgetLine, iconUrl, liffUrl };
