// Redesign "Fusion" palette (MUEK_REDESIGN_HANDOFF.md 2.2): one palette, the
// 8 colours in light and dark (Match phone follows the OS, an explicit choice
// wins), no palette cards left, Inter Tight titles, the header band and
// capsule, the 5-tab nav, and the eye that hides every amount.
const { BASE } = require('../lib');
const { chromium } = require('playwright-core');

const U = `test_fus_${Date.now().toString(36)}`;
let failures = 0;
const assert = (c, l) => { console.log(`${c ? 'PASS' : 'FAIL'}: ${l}`); if (!c) failures += 1; };
const del = () => fetch(`${BASE}/api/users/${U}`, { method: 'DELETE', headers: { 'Content-Type': 'application/json' }, body: JSON.stringify({ confirm: 'DELETE' }) }).catch(() => {});

async function open(browser, { colorScheme = 'light', storage = {} } = {}) {
  const ctx = await browser.newContext({ viewport: { width: 390, height: 844 }, colorScheme });
  await ctx.addInitScript((s) => {
    if (sessionStorage.getItem('seeded')) return; // only before the first load, so reloads keep what the app saved
    sessionStorage.setItem('seeded', '1');
    localStorage.clear();
    for (const [k, v] of Object.entries(s)) localStorage.setItem(k, v);
  }, storage);
  // Records the palette attribute at the moment app.js starts executing.
  await ctx.addInitScript(() => {
    const obs = new MutationObserver(() => {
      for (const s of document.scripts) if (/app\.js/.test(s.src) && window.__paletteAtAppJs === undefined) window.__paletteAtAppJs = document.documentElement.getAttribute('data-palette');
    });
    obs.observe(document, { childList: true, subtree: true });
  });
  const page = await ctx.newPage();
  const errors = [];
  page.on('pageerror', (e) => errors.push(e.message));
  await page.route('https://static.line-scdn.net/**', (route) => route.fulfill({ contentType: 'application/javascript', body: `window.liff = { init: async () => {}, isLoggedIn: () => true, login() {}, openWindow() {}, isApiAvailable: () => false, getIDToken: () => null,
    getProfile: async () => ({ userId: '${U}', displayName: 'Fusion Test', pictureUrl: '' }) };` }));
  await page.goto(`${BASE}/liff/`);
  await page.waitForSelector('#app:not([hidden])', { timeout: 20000 });
  return { ctx, page, errors };
}
const token = (page, name) => page.evaluate((n) => getComputedStyle(document.documentElement).getPropertyValue(n).trim().toUpperCase(), name);
const css = (page, sel, prop) => page.evaluate(([s, p]) => getComputedStyle(document.querySelector(s))[p], [sel, prop]);

(async () => {
  const browser = await chromium.launch({ channel: 'chrome' });
  const LIGHT = { '--background': '#F5F5F5', '--card': '#FFFFFF', '--muted': '#ECEBE5', '--foreground': '#303236', '--muted-foreground': '#5C5F64', '--brand': '#E65416', '--income': '#1F7A4A', '--destructive': '#B42318', '--head': '#ECEBE5' };
  const DARK = { '--background': '#303236', '--card': '#3A3C41', '--muted': '#52555A', '--foreground': '#F5F5F5', '--muted-foreground': '#C9C7BB', '--brand': '#E65416', '--income': '#7FD1A3', '--destructive': '#FF8A80', '--head': '#3A3C41' };
  const check = async (page, want) => { const bad = []; for (const [k, v] of Object.entries(want)) { const got = await token(page, k); if (got !== v) bad.push(`${k}=${got}`); } return bad; };
  const digits = (page, sel = '#app') => page.evaluate((s) => /฿\d/.test(document.querySelector(s).innerText), sel);

  // Light (no saved mode, OS light); an old saved palette is ignored.
  let { ctx, page, errors } = await open(browser, { storage: { palette: 'aura' } });
  let bad = await check(page, LIGHT);
  assert(bad.length === 0, `light: the 8 Fusion colours (${bad.join(', ') || 'all match'})`);
  assert(!(await page.evaluate(() => document.documentElement.hasAttribute('data-palette'))) && (await page.$$('[data-palette-option]')).length === 0, 'an old saved palette is ignored and no theme cards are left');
  assert(/Inter Tight/.test(await css(page, '#tab-home .page-title', 'fontFamily')), 'titles use Inter Tight');
  await page.evaluate(() => switchTab('transactions'));
  await page.waitForTimeout(800);
  const head = await page.evaluate(() => { const h = document.querySelector('#tab-transactions .page-head'); const cs = getComputedStyle(h); return { pos: cs.position, h: Math.round(h.getBoundingClientRect().height), bg: cs.backgroundColor, kicker: h.querySelector('.page-kicker').textContent, cap: !!h.querySelector('.head-capsule') }; });
  assert(head.pos === 'sticky' && head.h >= 72 && head.bg === 'rgb(236, 235, 229)' && head.kicker === 'Financial' && head.cap, `History header: sticky beige band, overline Financial, capsule (${JSON.stringify(head)})`);
  const navs = await page.$$eval('.bottom-nav .nav-tab', (b) => b.map((x) => `${x.dataset.tab}:${x.textContent.trim()}`));
  assert(JSON.stringify(navs) === JSON.stringify(['home:Home', 'tasks:Tasks', 'financial:Financial', 'wealth:Wealth', 'account:Account']), `nav is Home Tasks Financial Wealth Account (${navs})`);
  await page.evaluate(() => switchTab('settings'));
  const modes = await page.$$eval('[data-theme-option]', (b) => b.map((x) => x.textContent.trim()));
  assert(JSON.stringify(modes) === JSON.stringify(['Match phone', 'Light', 'Dark']), `Appearance: Match phone, Light, Dark (${modes})`);
  await page.click('#theme-option-dark');
  bad = await check(page, DARK);
  assert(bad.length === 0 && (await page.evaluate(() => localStorage.getItem('theme'))) === 'dark', `Dark: the dark values, saved (${bad.join(', ') || 'all match'})`);
  await page.reload();
  await page.waitForSelector('#app:not([hidden])', { timeout: 20000 });
  assert((await check(page, DARK)).length === 0, 'Dark persists across reloads');
  assert(errors.length === 0, `no page JS errors (${JSON.stringify(errors)})`);
  await ctx.close();

  // Match phone + OS dark; explicit Light wins over OS dark.
  ({ ctx, page, errors } = await open(browser, { colorScheme: 'dark' }));
  bad = await check(page, DARK);
  assert(bad.length === 0, `Match phone with OS dark gives the dark values (${bad.join(', ') || 'all match'})`);
  await ctx.close();
  ({ ctx, page, errors } = await open(browser, { colorScheme: 'dark', storage: { theme: 'light' } }));
  assert((await check(page, LIGHT)).length === 0, 'Light wins over OS dark');

  // The eye: every amount masked on every tab until turned off; remembered.
  await fetch(`${BASE}/api/transactions/${U}`, { method: 'POST', headers: { 'Content-Type': 'application/json' }, body: JSON.stringify({ amount: 123, type: 'expense', description: 'Fusion eye test', transaction_date: new Date().toISOString() }) });
  await page.evaluate(() => { getCache.clear(); switchTab('transactions'); });
  await page.waitForFunction(() => document.querySelector('#tab-transactions').textContent.includes('Fusion eye test'), null, { timeout: 15000 }).catch(() => {});
  assert(await digits(page, '#tab-transactions'), 'amounts show before the eye');
  await page.click('#tab-transactions [data-hide-amounts]');
  await page.waitForTimeout(300);
  assert(!(await digits(page)) && (await page.evaluate(() => document.getElementById('app').innerText.includes('฿••••'))), 'eye on: no ฿ digits left on the page');
  await page.evaluate(() => switchTab('home'));
  await page.waitForTimeout(2500);
  assert(!(await digits(page)), 'eye on: Home renders masked too');
  assert((await page.getAttribute('#tab-transactions [data-hide-amounts]', 'aria-pressed')) === 'true', 'every eye shows pressed');
  await page.reload();
  await page.waitForSelector('#app:not([hidden])', { timeout: 20000 });
  await page.waitForTimeout(2500);
  assert(!(await digits(page)), 'remembered after a reload');
  await page.evaluate(() => switchTab('transactions'));
  await page.click('#tab-transactions [data-hide-amounts]');
  await page.waitForFunction(() => /฿\d/.test(document.getElementById('tab-transactions').innerText), null, { timeout: 15000 }).catch(() => {});
  assert(await digits(page, '#tab-transactions'), 'eye off: amounts come back');
  assert(errors.length === 0, `no page JS errors (${JSON.stringify(errors)})`);
  await ctx.close();
  await browser.close();
  await del();
  process.exit(failures ? 1 : 0);
})().catch(async (e) => { console.error(e.message.split('\n')[0]); await del(); process.exit(1); });
