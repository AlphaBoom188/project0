// Bot language setting (migration 038): users.reply_language is 'en' | 'th' | 'auto',
// users.detected_language holds what the last 1:1 message looked like.
//   - services/userLanguage: 'en' always en, 'th' always th, 'auto' follows remember();
//     before 038 it behaves as before (detected language only) and setSetting says migration_needed;
//   - PATCH /users/:u/preferences { bot_language }: 400 for junk, 503 before 038;
//   - the "language" command answers a card with 3 quick replies; act=lang&v=en saves it.
const { BASE, BACKEND } = require('../lib');
const crypto = require('crypto');
const { createClient } = require('@supabase/supabase-js');

const db = createClient(process.env.SUPABASE_URL, process.env.SUPABASE_SERVICE_ROLE_KEY);
process.env.LIFF_ID = process.env.LIFF_ID || 'test-liff';
process.env.PUBLIC_BASE_URL = 'https://example.test';

function stub(relPath, exports) {
  const p = require.resolve(`${BACKEND}/${relPath}`);
  require.cache[p] = { id: p, filename: p, loaded: true, exports };
}
const sent = [];
stub('services/lineMessagingClient.js', {
  async replyText(t, text) { sent.push({ type: 'text', text }); },
  async replyMessages(t, messages) { sent.push(...messages); },
  async getImageBuffer() { return Buffer.alloc(4); },
  async getProfile() { return { displayName: 'Lang Test', language: 'en' }; },
  async pushText() {}, async pushMessages() {}, async getGroupMemberName() { return null; }, async getGroupName() { return null; },
});

const userLang = require(`${BACKEND}/services/userLanguage.js`);
const controller = require(`${BACKEND}/controllers/lineWebhookController.js`);

let failures = 0;
const assert = (c, l) => { console.log(`${c ? 'PASS' : 'FAIL'}: ${l}`); if (!c) failures += 1; };
const call = (method, p, body) => fetch(`${BASE}/api${p}`, {
  method, headers: { 'Content-Type': 'application/json' }, ...(body ? { body: JSON.stringify(body) } : {}),
}).then(async (r) => ({ status: r.status, body: await r.json().catch(() => ({})) }));

const U = `test_botlang_${Date.now().toString(36)}`; // REST
const W = 'U' + crypto.randomBytes(16).toString('hex'); // in-process webhook
const res = () => ({ status() { return this; }, end() {}, json() {} });
async function fire(ev) {
  const before = sent.length;
  await controller.webhook({ body: { events: [{ source: { type: 'user', userId: W }, replyToken: 'r', timestamp: Date.now(), mode: 'active', ...ev }] } }, res());
  return sent.slice(before);
}
const text = (t) => fire({ type: 'message', message: { id: 'm' + crypto.randomBytes(3).toString('hex'), type: 'text', text: t, quoteToken: 'q' } });
const tap = (data) => fire({ type: 'postback', postback: { data } });
const settle = () => new Promise((r) => setTimeout(r, 400));

(async () => {
  try {
    await call('POST', '/users', { line_user_id: U, display_name: 'Lang Test' });
    const probe = await db.from('users').select('detected_language').eq('line_user_id', U).maybeSingle();
    const migrated = !probe.error;
    console.log(`INFO: migration 038 ${migrated ? 'applied' : 'not applied (checking the documented fallback)'}`);

    // --- REST ---
    let r = await call('PATCH', `/users/${U}/preferences`, { bot_language: 'fr' });
    assert(r.status === 400, `bot_language 'fr' is refused (got ${r.status})`);
    r = await call('PATCH', `/users/${U}/preferences`, { bot_language: 'th' });
    if (migrated) {
      assert(r.status === 200 && r.body.user && r.body.user.reply_language === 'th', `bot_language 'th' saves (got ${r.status})`);
      r = await call('GET', `/users/${U}`);
      assert(r.body.user && r.body.user.reply_language === 'th', 'GET /users/:u shows the setting in reply_language');
    } else {
      assert(r.status === 503 && r.body.code === 'migration_needed', `before 038: 503 migration_needed (got ${r.status})`);
    }

    // --- userLanguage modes ---
    const lang = (await call('POST', '/users', { line_user_id: U + 'x', display_name: 'x' })) && U + 'x';
    userLang.remember(lang, 'en');
    await settle();
    if (migrated) {
      assert((await userLang.setSetting(lang, 'en')).ok, 'setSetting en');
      userLang.remember(lang, 'th');
      assert((await userLang.get(lang)) === 'en', "'en' answers English even after a Thai message");
      assert((await userLang.setSetting(lang, 'th')).ok && (await userLang.get(lang)) === 'th', "'th' always Thai");
      userLang.remember(lang, 'en');
      assert((await userLang.get(lang)) === 'th', "'th' ignores the detected language");
      assert((await userLang.setSetting(lang, 'auto')).ok && (await userLang.get(lang)) === 'en', "'auto' follows the last message (en)");
      userLang.remember(lang, 'th');
      assert((await userLang.get(lang)) === 'th' && (await userLang.getSetting(lang)) === 'auto', "'auto' follows the last message (th); setting stays auto");
      assert((await userLang.getMany([lang, 'test_nobody_x'])).get(lang) === 'th', 'getMany resolves the same way');
      assert((await userLang.setSetting(lang, 'xx')).error === 'invalid', 'setSetting rejects junk');
    } else {
      assert((await userLang.setSetting(lang, 'en')).error === 'migration_needed', 'before 038: setSetting says migration_needed');
      userLang.remember(lang, 'en');
      assert((await userLang.get(lang)) === 'en', 'before 038: the detected language is used (en)');
      userLang.remember(lang, 'th');
      assert((await userLang.get(lang)) === 'th', 'before 038: the detected language is used (th)');
    }
    await db.from('users').delete().eq('line_user_id', lang);

    await require(`${BACKEND}/services/userUpsert`).upsertUser({ lineUserId: W, displayName: 'Lang Test' });
    // --- webhook: the "language" command and act=lang ---
    let out = await text('language');
    const card = out[0];
    const qr = card && card.quickReply ? card.quickReply.items.map((i) => i.action) : [];
    assert(card && card.type === 'flex' && qr.length === 3, `"language" answers a card with 3 quick replies (got ${qr.length})`);
    assert(JSON.stringify(qr.map((a) => a.data)) === JSON.stringify(['act=lang&v=en', 'act=lang&v=th', 'act=lang&v=auto']), 'the buttons post act=lang&v=en | th | auto');
    assert(qr.map((a) => a.label).join('|') === 'English|ไทย|Match my messages', `labels in English (${qr.map((a) => a.label)})`);
    out = await text('ภาษา');
    assert(out[0] && out[0].type === 'flex' && out[0].quickReply.items.length === 3, '"ภาษา" opens the same card');
    out = await tap('act=lang&v=en');
    if (migrated) {
      assert(/English/.test(JSON.stringify(out)), `act=lang&v=en confirms in English (${JSON.stringify(out).slice(0, 80)})`);
      const row = (await db.from('users').select('reply_language').eq('line_user_id', W).single()).data;
      assert(row && row.reply_language === 'en', 'the setting is stored');
      out = await tap('act=lang&v=th');
      assert(/ภาษาไทย/.test(JSON.stringify(out)), 'act=lang&v=th confirms in Thai');
    } else {
      assert(out.length === 1 && /isn.t available yet/.test(JSON.stringify(out)), 'before 038: act=lang says it is not available yet');
    }
  } catch (e) {
    console.log(`FAIL: crashed: ${e.stack}`);
    failures += 1;
  } finally {
    await db.from('users').delete().eq('line_user_id', U);
    await db.from('users').delete().eq('line_user_id', W);
  }
  process.exit(failures ? 1 : 0);
})();
