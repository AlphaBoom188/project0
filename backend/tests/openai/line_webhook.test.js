// Paid (about a cent): the 1:1 LINE bot end to end with the real AI routes
// (services/aiRoutes.js: receipt photos on the vision route), the LINE client
// stubbed. Bot v2 (2026-12-01): entries are saved at once and answered with a
// Saved card (reply token); a resent receipt is caught as a duplicate.
const { BACKEND, FIXTURES } = require('../lib');
const fs = require('fs');
const crypto = require('crypto');
const { createClient } = require('@supabase/supabase-js');

const RECEIPT_PATH = require('path').join(FIXTURES, 'receipt.jpg');
const db = createClient(process.env.SUPABASE_URL, process.env.SUPABASE_SERVICE_ROLE_KEY);

const sent = [];
const clientPath = require.resolve(`${BACKEND}/services/lineMessagingClient.js`);
require.cache[clientPath] = {
  id: clientPath, filename: clientPath, loaded: true,
  exports: {
    async replyMessages(replyToken, messages) { sent.push({ kind: 'reply', replyToken, messages }); },
    async pushMessages(to, messages) { sent.push({ kind: 'push', to, messages }); },
    async replyText(replyToken, text) { sent.push({ kind: 'reply', replyToken, messages: [{ type: 'text', text }] }); },
    async pushText(to, text) { sent.push({ kind: 'push', to, messages: [{ type: 'text', text }] }); },
    async replyConfirmationCard(replyToken, options) { sent.push({ kind: 'reply', replyToken, messages: [{ type: 'confirm', options }] }); },
    async getImageBuffer() { return fs.readFileSync(RECEIPT_PATH); },
    async getProfile() { return null; },
    async getGroupMemberName() { return null; },
    async getGroupMemberProfile() { return null; },
    async getGroupName() { return null; },
  },
};
const controller = require(`${BACKEND}/controllers/lineWebhookController.js`);

let failures = 0;
const assert = (c, l) => { console.log(`${c ? 'PASS' : 'FAIL'}: ${l}`); if (!c) failures += 1; };
const res = () => ({ status() { return this; }, end() {}, json() {} });
const text = (m) => JSON.stringify(m.messages || []);
async function fire(userId, message, extra = {}) {
  const before = sent.length;
  await controller.webhook({ body: { events: [{ type: 'message', source: { type: 'user', userId }, replyToken: `r-${crypto.randomBytes(3).toString('hex')}`, timestamp: Date.now(), mode: 'active', message, ...extra }] } }, res());
  return sent.slice(before);
}

const U = `U${crypto.randomBytes(16).toString('hex')}`;
(async () => {
  try {
    // A user who never sent follow is provisioned on their first message, and the entry is saved at once.
    let out = await fire(U, { id: 'm1', type: 'text', text: 'coffee 120', quoteToken: 'q1' });
    const { data: user } = await db.from('users').select('line_user_id').eq('line_user_id', U).maybeSingle();
    let { data: rows } = await db.from('transactions').select('amount, description, slip_hash, thumbnail_url').eq('line_user_id', U);
    assert(Boolean(user) && rows.some((t) => Number(t.amount) === 120), 'first message: user provisioned, coffee 120 saved at once');
    assert(out.length === 1 && out[0].kind === 'reply' && /120/.test(text(out[0])), 'answered with one reply (the Saved card) showing 120');

    // A receipt photo is read on the vision route. The synthetic receipt is dated
    // 15 Jan 2026 (7+ days away), so the bot asks first; Confirm saves it.
    out = await fire(U, { id: 'm2', type: 'image', contentProvider: { type: 'line' }, quoteToken: 'q2' });
    const token = (/action=confirm&token=([A-Za-z0-9_-]+)/.exec(text(out[0] || {})) || [])[1];
    assert(Boolean(token) && /320/.test(text(out[0] || {})), 'far-dated receipt: a confirm card with the amount read (320)');
    const before = sent.length;
    await controller.webhook({ body: { events: [{ type: 'postback', source: { type: 'user', userId: U }, replyToken: 'r-confirm', timestamp: Date.now(), mode: 'active', postback: { data: `action=confirm&token=${token}` } }] } }, res());
    out = sent.slice(before);
    ({ data: rows } = await db.from('transactions').select('amount, description, slip_hash, thumbnail_url').eq('line_user_id', U));
    const receipt = rows.find((t) => t.slip_hash);
    assert(receipt && Number(receipt.amount) === 320, `receipt read: 320 saved (got ${JSON.stringify(rows.map((t) => t.amount))})`);
    assert(receipt && /greenleaf/i.test(`${receipt.description} ${text(out[0] || {})}`), 'the merchant is read');
    assert(receipt && receipt.thumbnail_url && receipt.thumbnail_url.startsWith(`${U}/`), 'a private thumbnail path is stored');

    // The same photo again is a duplicate: nothing new saved.
    out = await fire(U, { id: 'm3', type: 'image', contentProvider: { type: 'line' }, quoteToken: 'q3' });
    const { count } = await db.from('transactions').select('id', { count: 'exact', head: true }).eq('line_user_id', U).not('slip_hash', 'is', null);
    assert(count === 1 && out.length === 1, `a resent receipt is caught as a duplicate (receipts saved: ${count})`);

    // "summary" answers with this cycle's total (the receipt is dated outside the cycle).
    out = await fire(U, { id: 'm4', type: 'text', text: 'summary', quoteToken: 'q4' });
    assert(out.length === 1 && /120/.test(text(out[0])), 'summary replies with the cycle total');
    assert(sent.every((m) => m.kind === 'reply'), 'everything was answered with the reply token (no pushes)');
  } catch (e) {
    assert(false, `crashed: ${e.message}`);
  } finally {
    const { data: thumbs } = await db.from('transactions').select('thumbnail_url').eq('line_user_id', U).not('thumbnail_url', 'is', null);
    if (thumbs && thumbs.length) await db.storage.from(require(`${BACKEND}/services/receiptThumbnail.js`).BUCKET || 'receipt-thumbnails').remove(thumbs.map((t) => t.thumbnail_url)).catch(() => {});
    await db.from('transactions').delete().eq('line_user_id', U);
    await db.from('categories').delete().eq('line_user_id', U);
    await db.from('users').delete().eq('line_user_id', U);
  }
  process.exit(failures ? 1 : 0);
})();
