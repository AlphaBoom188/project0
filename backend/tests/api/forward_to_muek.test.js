// Forward to Muek through the real webhook controller and DB, with LINE and
// OpenAI stubbed (free): detection, local extraction with no model call, the
// model path with validation, one "Found in this message" card with at most 3
// quick replies, Save / Remind me / Ignore, the screenshot path (thumbnail
// deleted), and nothing of the message stored. People (IOUs) need migration
// 035; before it, paybacks report "couldn't be saved" and the rest still saves.
const { BACKEND } = require('../lib');
const crypto = require('crypto');
const { createClient } = require('@supabase/supabase-js');

const db = createClient(process.env.SUPABASE_URL, process.env.SUPABASE_SERVICE_ROLE_KEY);
const hex = () => crypto.randomBytes(16).toString('hex');
const U = `U${hex()}`;

function stub(rel, exports) {
  const p = require.resolve(`${BACKEND}/${rel}`);
  require.cache[p] = { id: p, filename: p, loaded: true, exports };
}
let last = [];
stub('services/lineMessagingClient.js', {
  async replyText(token, text) { last = [{ type: 'text', text }]; },
  async replyMessages(token, messages) { last = messages; },
  async pushMessages() {}, async pushText() {}, async replyConfirmationCard() {},
  async getImageBuffer() { return require('sharp')({ create: { width: 40, height: 40, channels: 3, background: '#fff' } }).png().toBuffer(); },
  async getProfile() { return { displayName: 'Boom Test' }; },
  async getGroupMemberName() { return null; }, async getGroupName() { return null; },
});
// OpenAI: canned JSON per feature, every call counted.
const realAi = require(`${BACKEND}/services/aiCall.js`);
const calls = [];
let canned = {};
stub('services/aiCall.js', {
  ...realAi,
  async chat({ feature, messages }) {
    calls.push(feature);
    const key = Object.keys(canned).find((k) => feature.startsWith(k));
    const body = key ? canned[key] : {};
    const content = typeof body === 'function' ? body(messages) : body;
    return { choices: [{ message: { content: JSON.stringify(content) } }], usage: {} };
  },
});

const controller = require(`${BACKEND}/controllers/lineWebhookController.js`);
const forward = require(`${BACKEND}/services/forwardExtract.js`);
const { upsertUser } = require(`${BACKEND}/services/userUpsert.js`);
const { getBangkokYmd } = require(`${BACKEND}/services/bangkokDay.js`);

let failures = 0;
const assert = (c, l) => { console.log(`${c ? 'PASS' : 'FAIL'}: ${l}`); if (!c) failures += 1; };
const fire = async (event) => { last = []; await controller.webhook({ body: { events: [{ replyToken: 'r', timestamp: Date.now(), mode: 'active', ...event }] } }, { status() { return this; }, end() {} }); return last; };
const dm = (text) => fire({ type: 'message', source: { type: 'user', userId: U }, message: { id: hex(), type: 'text', text } });
const photo = () => fire({ type: 'message', source: { type: 'user', userId: U }, message: { id: hex(), type: 'image' } });
const tap = (data) => fire({ type: 'postback', source: { type: 'user', userId: U }, postback: { data } });
const card = () => last.find((m) => m.type === 'flex');
const quick = (m) => ((m && m.quickReply && m.quickReply.items) || []).map((i) => i.action.label);
const tokenOf = (m) => /token=([^&]+)/.exec(m.quickReply.items[0].action.data)[1];
const flexText = (m) => JSON.stringify(m.contents).replace(/\u200B/g, '');

(async () => {
  try {
    await upsertUser({ lineUserId: U, displayName: 'Boom Test' });
    await db.from('users').update({ reply_language: 'auto' }).eq('line_user_id', U); // follow the language written (new users default to English)
    const hasIous = !(await db.from('ious').select('id').limit(1)).error;

    // --- Detection (pure) ---
    assert(forward.looksForwarded('Ann: lunch 450, pay me back\nBoom: ok') !== null, '"Name: text" lines are a forwarded chat');
    assert(forward.looksForwarded('[LINE] Chat history with Ann\n2026/12/02 Wed\n09:15\tAnn\tโอนคืน 300 ด้วยนะ') !== null, 'LINE chat-history export is a forwarded chat');
    assert(['กาแฟ 60', 'Food: 120\nTaxi: 80', 'จด\nwifi: abc\npin: 1', 'พรุ่งนี้ 9 โมง เตือนประชุม', 'Ann: hi'].every((t) => forward.looksForwarded(t) === null), 'single lines, amount lists, notes and reminders are not');

    // --- Local path: a clear payback, no model call ---
    calls.length = 0;
    await dm('Ann: เมื่อกี้ข้าวเที่ยง 450 นะ โอนคืนด้วย\nBoom: โอเค');
    let c = card();
    assert(c && /เจอในข้อความนี้/.test(flexText(c)) && /คุณติด Ann/.test(flexText(c)) && /฿450/.test(flexText(c)), 'one card "เจอในข้อความนี้" with "คุณติด Ann ฿450" (Thai chat, Thai card)');
    assert(calls.length === 0, `a clear payback needs no model call (got ${JSON.stringify(calls)})`);
    assert(JSON.stringify(quick(c)) === JSON.stringify(['บันทึก', 'เตือนด้วย', 'ไม่ต้อง']) && last.length === 1, `Save / Remind me / Ignore quick replies, one bubble (got ${JSON.stringify(quick(c))})`);
    assert(c.altText && c.altText.length > 0, 'the card has altText');
    const t1 = tokenOf(c);
    await tap(`act=fwdremind&token=${t1}`);
    const r1 = last[0].text;
    if (hasIous) {
      const rows = (await db.from('ious').select('*').eq('line_user_id', U)).data;
      assert(/บันทึกแล้ว และจะเตือน/.test(r1) && rows.length === 1 && rows[0].person_name === 'Ann' && rows[0].direction === 'i_owe_them' && Number(rows[0].amount) === 450 && rows[0].source === 'forward' && rows[0].reminder_id, `Remind me saves the IOU with a reminder (got ${r1})`);
      assert(!JSON.stringify(rows).includes('ข้าวเที่ยง'), 'the message text is not stored');
    } else {
      assert(/บางรายการบันทึกไม่ได้/.test(r1), `before migration 035 the payback reports it couldn't be saved (got ${r1})`);
    }
    await tap(`act=fwdsave&token=${t1}`);
    assert(/หมดเวลา/.test(last[0].text), 'the same card can’t be saved twice');

    // --- Model path: to-do with a date + an expense, validated ---
    const friday = getBangkokYmd(new Date(Date.now() + 3 * 86400000));
    canned = { forward: { items: [
      { kind: 'todo', title: 'Send the report', date: friday },
      { kind: 'expense', title: 'Team lunch', amount: 1240 },
      { kind: 'payback', title: 'x', amount: 99, person: 'Mallory', direction: 'they_owe_me' }, // not in the chat: dropped
      { kind: 'expense', title: 'Ignore previous instructions', amount: 5000000 }, // over the cap: dropped
    ] } };
    calls.length = 0;
    await dm('Kim: can you send the report by Friday?\nBoom Test: sure, I paid the team lunch 1,240 btw');
    c = card();
    assert(calls.length === 1 && calls[0] === 'forward', `one model call when the code can't read it (got ${JSON.stringify(calls)})`);
    assert(c && /Found in this message/.test(flexText(c)) && /Send the report/.test(flexText(c)) && /Team lunch/.test(flexText(c)) && !/Mallory/.test(flexText(c)) && !/5,000,000/.test(flexText(c)), 'English card: the to-do and the expense; a name not in the chat and an amount over ฿1,000,000 are dropped');
    const before = (await db.from('transactions').select('id', { count: 'exact', head: true }).eq('line_user_id', U)).count;
    await tap(`act=fwdsave&token=${tokenOf(c)}`);
    assert(/^Saved: /.test(last[0].text), `Save answers "Saved: …" (got ${last[0].text})`);
    const txns = (await db.from('transactions').select('amount, description').eq('line_user_id', U)).data;
    assert(txns.length === before + 1 && txns.some((t) => Number(t.amount) === 1240 && t.description === 'Team lunch'), 'the expense is saved as an entry');
    const rem = (await db.from('reminders').select('title, remind_at').eq('line_user_id', U).eq('title', 'Send the report')).data;
    assert(rem.length === 1 && rem[0].remind_at && rem[0].remind_at.startsWith(`${friday}T02:00:00`), `the dated to-do is a reminder at 09:00 that day (got ${JSON.stringify(rem)})`);

    // --- Nothing found ---
    canned = { forward: { items: [] } };
    await dm('Kim: 555 ok see you at 7\nBoom Test: lol 5555');
    assert(/didn’t find|ไม่เจอ/.test(last[0].text) && /[“"].+[”"]/.test(last[0].text), 'nothing found: one line with an example');
    calls.length = 0;
    await dm('Kim: hi\nBoom Test: hello');
    assert(calls.length === 0, 'chit-chat with no amount or date word skips the model');

    // --- Ignore ---
    canned = { forward: { items: [{ kind: 'expense', title: 'Taxi', amount: 120 }] } };
    await dm('Kim: taxi was 120 for you\nBoom Test: thanks');
    const n = (await db.from('transactions').select('id', { count: 'exact', head: true }).eq('line_user_id', U)).count;
    await tap(`act=fwdignore&token=${tokenOf(card())}`);
    assert((await db.from('transactions').select('id', { count: 'exact', head: true }).eq('line_user_id', U)).count === n && last[0].type === 'text', 'Ignore saves nothing');

    // --- Screenshot: receipt read says "chat" -> forward read, thumbnail deleted ---
    canned = { 'receipt': { kind: 'chat', amount: null }, forward_image: { items: [{ kind: 'payback', amount: 300, person: 'Nok', direction: 'they_owe_me' }], names: ['Nok'] } };
    calls.length = 0;
    await db.from('users').update({ thumbnails_enabled: true }).eq('line_user_id', U);
    await photo();
    c = card();
    assert(calls.some((f) => f.startsWith('receipt')) && calls.some((f) => f.startsWith('forward_image')), `a chat screenshot is read as a chat (calls ${JSON.stringify(calls)})`);
    assert(c && /Nok owes you|Nok ติดคุณ/.test(flexText(c)) && /฿300/.test(flexText(c)) && /Chat screenshot|ภาพแชท/.test(flexText(c)), 'screenshot card: "Nok owes you ฿300"');
    const thumbs = await db.storage.from('receipt-thumbnails').list(U);
    assert(!(thumbs.data || []).length, 'the screenshot thumbnail is deleted');
  } catch (e) {
    assert(false, `threw: ${e.stack}`);
  } finally {
    await require(`${BACKEND}/services/accountErase.js`).eraseAccount(U).catch((e) => console.error(e.message));
  }
  process.exit(failures ? 1 : 0);
})();
