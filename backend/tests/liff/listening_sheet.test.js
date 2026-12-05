// v6 Speak: the Listening sheet (liff-app/actions.js). Home Speak tile and the
// + menu's Speak start listening at once; the sheet shows what was heard and
// the parsed line, then Save (one tap, toast with Undo) or Edit details (the
// Add sheet, filled in). Cancel, no amount, a server error and a blocked mic
// all end somewhere useful. The mic is a WebAudio tone (getUserMedia hangs in
// headless Chrome on macOS) and POST /voice/:u/transcribe and /parse-text are stubbed: no OpenAI.
const { BASE, OUTPUT } = require('../lib');
const { chromium } = require('playwright-core');
const { createClient } = require('@supabase/supabase-js');

require('fs').mkdirSync(OUTPUT, { recursive: true });
const db = createClient(process.env.SUPABASE_URL, process.env.SUPABASE_SERVICE_ROLE_KEY);
const U = `test_listen_${Date.now().toString(36)}`;
let failures = 0;
const assert = (c, l) => { console.log(`${c ? 'PASS' : 'FAIL'}: ${l}`); if (!c) failures += 1; };

const FAKE_MIC = () => {
  window.__micTracks = [];
  navigator.mediaDevices.getUserMedia = async () => {
    const ctx = new AudioContext();
    const osc = ctx.createOscillator();
    const dest = ctx.createMediaStreamDestination();
    osc.connect(dest);
    osc.start();
    window.__micTracks.push(...dest.stream.getTracks());
    return dest.stream;
  };
};

async function openApp(browser, { init, voiceReply } = {}) {
  const context = await browser.newContext({ viewport: { width: 390, height: 844 }, isMobile: true, hasTouch: true });
  const page = await context.newPage();
  await page.addInitScript(FAKE_MIC);
  if (init) await page.addInitScript(init);
  const errors = [];
  const voiceRequests = [];
  page.on('pageerror', (e) => errors.push(e.message));
  await page.route('https://static.line-scdn.net/**', (route) =>
    route.fulfill({ contentType: 'application/javascript', body: `window.liff = { init: async () => {}, isLoggedIn: () => true, login() {}, openWindow() {}, isApiAvailable: () => false, getIDToken: () => null,
      getProfile: async () => ({ userId: '${U}', displayName: 'Listening Test', pictureUrl: '' }) };` }));
  // The app asks /transcribe (words first), then /parse-text (fields); both are
  // built from the one canned parse reply.
  let cannedReply = null;
  await page.route(/\/api\/voice\/[^/]+\/(transcribe|parse-text)$/, async (route) => {
    const json = (status, body) => route.fulfill({ status, contentType: 'application/json', body: JSON.stringify(body) });
    if (route.request().url().endsWith('/transcribe')) {
      voiceRequests.push(route.request().postDataJSON());
      cannedReply = typeof voiceReply === 'function' ? await voiceReply() : voiceReply;
      if ((cannedReply.status || 200) !== 200) return json(cannedReply.status, cannedReply.body);
      return json(200, { success: true, transcript: cannedReply.body.transcript, provider: cannedReply.body.provider || 'openai' });
    }
    const e = cannedReply.body.expense;
    return json(200, e && e.is_expense ? { success: true, kind: 'entry', entry: { type: 'expense', amount: e.amount, description: e.description, category_id: e.category_id, category_name: e.category_name, source: 'local' } } : { success: true, kind: 'none' });
  });
  await page.goto(`${BASE}/liff/`);
  await page.waitForSelector('#app:not([hidden])', { timeout: 20000 });
  return { page, errors, voiceRequests };
}
const state = (page) => page.$eval('.listen-sheet', (s) => s.dataset.listen);
const waitState = (page, want, timeout = 15000) => page.waitForFunction((w) => document.querySelector('.listen-sheet').dataset.listen === w, want, { timeout }).catch(() => {});
const liveTracks = (page) => page.evaluate(() => window.__micTracks.filter((t) => t.readyState === 'live').length);
const count = async () => (await db.from('transactions').select('*', { count: 'exact', head: true }).eq('line_user_id', U)).count;

(async () => {
  await fetch(`${BASE}/api/users`, { method: 'POST', headers: { 'Content-Type': 'application/json' }, body: JSON.stringify({ line_user_id: U, display_name: 'Listening Test' }) });
  const { categories } = await fetch(`${BASE}/api/categories/${U}?type=expense`).then((r) => r.json());
  const food = categories.find((c) => c.name === 'Food');
  const ok = { body: { success: true, transcript: 'กาแฟ หกสิบบาท', provider: 'openai', expense: { is_expense: true, amount: 60, description: 'Coffee', category_id: food.id, category_name: 'Food' } } };
  const browser = await chromium.launch({ channel: 'chrome', args: ['--autoplay-policy=no-user-gesture-required'] });

  // --- Home Speak tile: listen, Done, result, Save ---
  const { page, errors, voiceRequests } = await openApp(browser, { voiceReply: ok });
  await page.click('#home-speak');
  await waitState(page, 'listening', 5000);
  assert(await page.isVisible('#listen-modal') && await state(page) === 'listening', 'Speak tile opens the Listening sheet and starts listening');
  assert((await page.textContent('#listen-title')) === 'Listening' && (await page.getAttribute('#listen-mic', 'aria-pressed')) === 'true' && (await page.textContent('#listen-primary')) === 'Done', 'listening: title, pressed mic, Done');
  assert(await page.isHidden('#add-expense-modal'), 'the Add sheet does not open underneath');
  await page.waitForTimeout(2300);
  assert(/^0:0[12]$/.test(await page.textContent('#listen-timer')), `the timer counts up (got ${await page.textContent('#listen-timer')})`);
  await page.screenshot({ path: `${OUTPUT}/listening_recording.png` });
  await page.click('#listen-primary');
  await waitState(page, 'result');
  assert(voiceRequests.length === 1 && voiceRequests[0].audio_base64.length > 1000, 'Done sends one recording');
  assert((await page.textContent('#listen-heard')) === '"กาแฟ หกสิบบาท"', 'shows what was heard');
  const line = await page.evaluate(() => ['listen-desc', 'listen-amount', 'listen-cat'].map((id) => document.getElementById(id).textContent));
  assert(line[0] === 'Coffee' && /฿60/.test(line[1]) && line[2] === 'Food', `shows the parsed line (got ${JSON.stringify(line)})`);
  assert((await page.textContent('#listen-primary')) === 'Save' && await page.isHidden('#listen-mic') && await liveTracks(page) === 0, 'result: Save, mic hidden and released');
  await page.screenshot({ path: `${OUTPUT}/listening_result.png` });
  assert(await count() === 0, 'nothing is saved before Save');
  await page.click('#listen-primary');
  await page.waitForSelector('#listen-modal', { state: 'hidden', timeout: 15000 }).catch(() => {});
  await page.waitForSelector('.toast', { timeout: 5000 }).catch(() => {});
  const { data: saved } = await db.from('transactions').select('amount, description, category_id, type').eq('line_user_id', U);
  assert(saved.length === 1 && Number(saved[0].amount) === 60 && saved[0].description === 'Coffee' && saved[0].category_id === food.id && saved[0].type === 'expense', 'Save stores the expense');
  assert(/Saved/.test(await page.textContent('.toast').catch(() => '')), 'a Saved toast');

  // --- + menu Speak, then Edit details opens the Add sheet filled in ---
  await page.click('#fab-add');
  await page.click('[data-add="speak"]');
  await waitState(page, 'listening', 5000);
  assert(await state(page) === 'listening', '+ menu Speak starts listening');
  await page.waitForTimeout(1200);
  await page.click('#listen-mic'); // the mic itself also stops
  await waitState(page, 'result');
  await page.click('#listen-edit');
  await page.waitForFunction(() => el.fieldAmount.value === '60', null, { timeout: 8000 }).catch(() => {}); // filled once the sheet's accounts load
  assert(await page.isHidden('#listen-modal') && (await page.inputValue('#field-amount')) === '60' && (await page.inputValue('#field-description')) === 'Coffee' && (await page.inputValue('#field-category')) === food.id, 'Edit details: the Add sheet with the fields filled');
  assert((await page.textContent('#scan-status')).startsWith('Heard: "กาแฟ หกสิบบาท"'), 'and the Heard line');
  await page.click('#cancel-add-expense');

  // --- Cancel while listening: discarded, mic released ---
  await page.click('#home-speak');
  await waitState(page, 'listening', 5000);
  await page.waitForTimeout(1000);
  await page.click('#listen-cancel');
  await page.waitForTimeout(800);
  assert(await page.isHidden('#listen-modal') && voiceRequests.length === 2 && await liveTracks(page) === 0, 'Cancel while listening: no upload, mic released');
  // Escape works the same.
  await page.click('#home-speak');
  await waitState(page, 'listening', 5000);
  await page.keyboard.press('Escape');
  await page.waitForTimeout(800);
  assert(await page.isHidden('#listen-modal') && voiceRequests.length === 2 && await liveTracks(page) === 0, 'Escape while listening: same');
  assert(await count() === 1, 'still one saved entry');
  assert(errors.length === 0, `no page JS errors (got ${JSON.stringify(errors)})`);
  await page.context().close();

  // --- Cancel while working: the late answer is ignored ---
  let release;
  const slow = await openApp(browser, { voiceReply: () => new Promise((r) => { release = () => r(ok); }) });
  await slow.page.click('#home-speak');
  await waitState(slow.page, 'listening', 5000);
  await slow.page.waitForTimeout(1200);
  await slow.page.click('#listen-primary');
  await waitState(slow.page, 'working', 5000);
  assert((await slow.page.$eval('#listen-primary', (b) => b.disabled)) && (await slow.page.getAttribute('#listen-status', 'data-state')) === 'working', 'working: spinner status, button disabled');
  await slow.page.click('#listen-cancel');
  release();
  await slow.page.waitForTimeout(800);
  assert(await slow.page.isHidden('#listen-modal'), 'a parse that returns after Cancel does not reopen anything');
  await slow.page.context().close();

  // --- No amount: retry, Type it instead ---
  const none = await openApp(browser, { voiceReply: { body: { success: true, transcript: 'สวัสดีครับ', expense: { is_expense: false, amount: null } } } });
  await none.page.click('#home-speak');
  await waitState(none.page, 'listening', 5000);
  await none.page.waitForTimeout(1200);
  await none.page.click('#listen-primary');
  await waitState(none.page, 'retry');
  assert((await none.page.textContent('#listen-status')).includes('No amount found') && (await none.page.textContent('#listen-primary')) === 'Try again' && await none.page.isVisible('#listen-type'), 'no amount: the transcript, Try again and Type it instead');
  await none.page.screenshot({ path: `${OUTPUT}/listening_retry.png` });
  await none.page.click('#listen-primary');
  await waitState(none.page, 'listening', 5000);
  assert(await state(none.page) === 'listening', 'Try again listens again');
  await none.page.click('#listen-cancel');
  await none.page.click('#home-speak');
  await waitState(none.page, 'listening', 5000);
  await none.page.waitForTimeout(1200);
  await none.page.click('#listen-primary');
  await waitState(none.page, 'retry');
  await none.page.click('#listen-type');
  assert(await none.page.isVisible('#add-expense-modal') && await none.page.isHidden('#listen-modal'), 'Type it instead opens the Add sheet');
  await none.page.context().close();

  // --- Server error, too short, blocked mic ---
  const fail = await openApp(browser, { voiceReply: { status: 422, body: { error: "I didn't catch anything." } } });
  await fail.page.click('#home-speak');
  await waitState(fail.page, 'listening', 5000);
  await fail.page.waitForTimeout(1200);
  await fail.page.click('#listen-primary');
  await waitState(fail.page, 'retry');
  assert((await fail.page.textContent('#listen-status')) === "I didn't catch anything.", 'a server error shows without the [status] prefix');
  await fail.page.click('#listen-primary');
  await waitState(fail.page, 'listening', 5000);
  await fail.page.waitForTimeout(100);
  await fail.page.click('#listen-primary');
  await waitState(fail.page, 'retry', 5000);
  assert((await fail.page.textContent('#listen-status')).startsWith('That was too short') && fail.voiceRequests.length === 1, 'too short: rejected locally, no request');
  await fail.page.context().close();

  const blocked = await openApp(browser, { voiceReply: ok, init: () => { navigator.mediaDevices.getUserMedia = () => Promise.reject(Object.assign(new Error('denied'), { name: 'NotAllowedError' })); } });
  await blocked.page.click('#home-speak');
  await waitState(blocked.page, 'retry', 5000);
  assert((await blocked.page.textContent('#listen-status')).startsWith('Microphone access is blocked') && blocked.errors.length === 0, 'blocked mic: a clear hint, no crash');
  await blocked.page.context().close();

  // --- No MediaRecorder: Speak falls back to typing ---
  const old = await openApp(browser, { voiceReply: ok, init: () => { delete window.MediaRecorder; } });
  await old.page.click('#home-speak');
  await old.page.waitForTimeout(800);
  assert(await old.page.isVisible('#add-expense-modal') && await old.page.isHidden('#listen-modal'), 'no MediaRecorder: Speak opens the Add sheet instead');
  await old.page.context().close();

  await browser.close();
  for (const t of ['transactions', 'categories', 'users']) await db.from(t).delete().eq('line_user_id', U);
  process.exit(failures ? 1 : 0);
})().catch(async (e) => { console.error(e.message.split('\n')[0]); for (const t of ['transactions', 'categories', 'users']) await db.from(t).delete().eq('line_user_id', U); process.exit(1); });
