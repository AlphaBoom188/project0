// Offline (liff-app/states.js, board MuekStates): with the phone offline, a
// new entry is kept on the phone ("Waiting to sync", the offline bar counts
// it), Undo drops a waiting entry, and going back online sends what's left
// once ("Synced 1 entry") and nothing twice. Also: History shows skeleton
// rows before its first render.
const { BASE, OUTPUT } = require('../lib');
const { chromium } = require('playwright-core');
const { createClient } = require('@supabase/supabase-js');

require('fs').mkdirSync(OUTPUT, { recursive: true });
const db = createClient(process.env.SUPABASE_URL, process.env.SUPABASE_SERVICE_ROLE_KEY);
const U = `test_off_${Date.now().toString(36)}`;
let failures = 0;
const assert = (c, l) => { console.log(`${c ? 'PASS' : 'FAIL'}: ${l}`); if (!c) failures += 1; };
const del = () => fetch(`${BASE}/api/users/${U}`, { method: 'DELETE', headers: { 'Content-Type': 'application/json' }, body: JSON.stringify({ confirm: 'DELETE' }) }).catch(() => {});
const count = async () => (await db.from('transactions').select('id', { count: 'exact', head: true }).eq('line_user_id', U)).count;

(async () => {
  await fetch(`${BASE}/api/users`, { method: 'POST', headers: { 'Content-Type': 'application/json' }, body: JSON.stringify({ line_user_id: U, display_name: 'Offline Test' }) });
  const browser = await chromium.launch({ channel: 'chrome' });
  const ctx = await browser.newContext({ viewport: { width: 390, height: 844 }, isMobile: true, hasTouch: true });
  const page = await ctx.newPage();
  const errors = [];
  page.on('pageerror', (e) => errors.push(e.message));
  await page.route('https://static.line-scdn.net/**', (route) => route.fulfill({ contentType: 'application/javascript', body: `window.liff = { init: async () => {}, isLoggedIn: () => true, login() {}, openWindow() {}, isApiAvailable: () => false, getIDToken: () => null,
    getProfile: async () => ({ userId: '${U}', displayName: 'Offline Test', pictureUrl: '' }) };` }));
  // Slow History once, to see the skeleton.
  let slowOnce = false; // armed right before History opens (Home's own load must not use it up)
  await page.route(new RegExp(`/api/transactions/${U}\\?`), async (route) => { if (slowOnce) { slowOnce = false; await new Promise((r) => setTimeout(r, 1500)); } await route.continue(); });
  await page.goto(`${BASE}/liff/`);
  await page.waitForSelector('#app:not([hidden])', { timeout: 20000 });
  slowOnce = true;
  await page.evaluate(() => { getCache.clear(); switchTab('transactions'); });
  await page.waitForTimeout(200);
  assert((await page.$$('#txn-full-list .skeleton-row')).length > 0, 'History: skeleton rows while it loads');
  await page.waitForFunction(() => !document.querySelector('#txn-full-list .skeleton-row'), null, { timeout: 10000 }).catch(() => {});
  await page.evaluate(() => switchTab('home'));

  const quickAdd = async (text) => {
    await page.click('#quick-add-open');
    await page.fill('#quick-add-text', text);
    await page.waitForSelector('#quick-add-trace:not([hidden])', { timeout: 10000 });
  };
  // Read the line while online (parsing needs the server), then save offline.
  await quickAdd('coffee 60');
  await ctx.setOffline(true);
  await page.evaluate(() => window.dispatchEvent(new Event('offline')));
  await page.click('#quick-add-save');
  await page.waitForFunction(() => (document.querySelector('#toast .toast-title')?.textContent || '').startsWith('Waiting to sync'), null, { timeout: 10000 }).catch(() => {});
  assert((await page.textContent('#toast .toast-title')).startsWith('Waiting to sync · ฿60'), 'offline save: "Waiting to sync"');
  assert(/1 entry is waiting to sync/.test(await page.textContent('#offline-bar')), `the offline bar counts it (got "${await page.textContent('#offline-bar')}")`);
  assert(await count() === 0, 'nothing reached the server yet');

  // A second one (the Add sheet needs no server to read it), then Undo it, still offline.
  await page.evaluate(() => openAddExpenseModal('expense')); // Home's Expense opens Quick add now (board); the full form is on +
  await page.waitForSelector('#add-expense-modal:not([hidden])');
  await page.fill('#field-amount', '120');
  await page.fill('#field-description', 'grab');
  await page.click('#add-entry-save');
  await page.waitForFunction(() => (document.querySelector('#toast .toast-title')?.textContent || '').startsWith('Waiting to sync · ฿120'), null, { timeout: 10000 }).catch(() => {});
  await page.click('#toast .toast-undo');
  await page.waitForTimeout(300);
  assert((await page.evaluate(() => JSON.parse(localStorage.getItem('pendingSync') || '[]').length)) === 1, 'Undo drops the waiting entry from the queue');

  // Back online: sent once.
  await ctx.setOffline(false);
  await page.evaluate(() => window.dispatchEvent(new Event('online')));
  await page.waitForFunction(() => (document.querySelector('#toast .toast-title')?.textContent || '').startsWith('Synced'), null, { timeout: 15000 }).catch(() => {});
  assert((await page.textContent('#toast .toast-title')) === 'Synced 1 entry', 'back online: "Synced 1 entry"');
  await page.waitForTimeout(800);
  assert(await count() === 1 && (await page.evaluate(() => localStorage.getItem('pendingSync'))) === '[]', 'exactly one entry on the server; the queue is empty');
  await page.evaluate(() => window.dispatchEvent(new Event('online')));
  await page.waitForTimeout(1200);
  assert(await count() === 1, 'a second online event sends nothing twice');

  assert(errors.length === 0, `no page JS errors (got ${JSON.stringify(errors)})`);
  await browser.close();
  await del();
  process.exit(failures ? 1 : 0);
})().catch(async (e) => { console.error(e.message.split('\n')[0]); await del(); process.exit(1); });
