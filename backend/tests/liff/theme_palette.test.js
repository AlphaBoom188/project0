// v6 palettes (data-palette on <html>; style.css token blocks; app.js
// setPalette; the <head> script): Ember tokens in light and dark, the choice
// persists, no flash (attribute set before app.js runs), Clay's colours are
// today's, System + OS dark gives Ember dark, Settings > Appearance radios.
const { BASE } = require('../lib');
const { chromium } = require('playwright-core');

const U = `test_pal_${Date.now().toString(36)}`;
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
    getProfile: async () => ({ userId: '${U}', displayName: 'Palette Test', pictureUrl: '' }) };` }));
  await page.goto(`${BASE}/liff/`);
  await page.waitForSelector('#app:not([hidden])', { timeout: 20000 });
  return { ctx, page, errors };
}
const token = (page, name) => page.evaluate((n) => getComputedStyle(document.documentElement).getPropertyValue(n).trim().toUpperCase(), name);
const css = (page, sel, prop) => page.evaluate(([s, p]) => getComputedStyle(document.querySelector(s))[p], [sel, prop]);

(async () => {
  const browser = await chromium.launch({ channel: 'chrome' });
  const allErrors = [];

  // --- Clay (default): today's colours ---
  let { ctx, page, errors } = await open(browser);
  allErrors.push(...errors);
  assert(await page.evaluate(() => document.documentElement.hasAttribute('data-palette')) === false, 'no palette saved: Clay (no data-palette)');
  assert(await token(page, '--background') === '#FAF9F5' && await css(page, '#home-hero', 'backgroundColor') === 'rgb(255, 255, 255)', 'Clay light: ivory page, white hero (as before)');
  assert(await css(page, '#fab-add', 'backgroundColor') === 'rgb(20, 20, 19)' && await css(page, '.nav-tab.active .nav-pill', 'backgroundColor') === 'rgb(247, 234, 227)', 'Clay light: slate +, clay-subtle nav pill (as before)');

  // --- Settings > Appearance: pick Ember ---
  await page.evaluate(() => switchTab('settings'));
  const radios = await page.$$eval('[role="radiogroup"] [role="radio"]', (n) => n.map((r) => [r.dataset.paletteOption, r.getAttribute('aria-checked')]));
  assert(JSON.stringify(radios) === JSON.stringify([['clay', 'true'], ['ember', 'false'], ['midnight', 'false'], ['aura', 'false']]), `Theme radios: 4 themes, Clay checked (got ${JSON.stringify(radios)})`);
  await page.click('[data-palette-option="ember"]');
  assert(await page.getAttribute('html', 'data-palette') === 'ember' && await page.getAttribute('[data-palette-option="ember"]', 'aria-checked') === 'true', 'tapping Ember applies it at once');
  assert(await token(page, '--background') === '#F5F5F5' && await token(page, '--brand') === '#E65416', 'Ember light: --background #F5F5F5, --brand #E65416');
  assert((await page.getAttribute('meta[name="theme-color"]', 'content')).toUpperCase() === '#F5F5F5', 'status bar colour follows the background');
  assert(!(await page.isVisible('#toast')), 'no toast for a theme change');
  await page.click('#theme-option-dark');
  assert(await token(page, '--background') === '#303236' && await token(page, '--hero-bg') === '#52555A', 'Ember dark: --background #303236, hero #52555A');

  // --- Reload: both choices persist, set before app.js runs ---
  await page.reload();
  await page.waitForSelector('#app:not([hidden])', { timeout: 20000 });
  assert(await page.getAttribute('html', 'data-palette') === 'ember' && await page.getAttribute('html', 'data-theme') === 'dark', 'palette and mode survive a reload');
  assert(await page.evaluate(() => window.__paletteAtAppJs) === 'ember', 'no flash: data-palette is set before app.js runs');
  assert(await css(page, '#fab-add', 'backgroundColor') === 'rgb(230, 84, 22)' && await page.evaluate(() => getComputedStyle(document.getElementById('fab-add')).width) === '60px', 'Ember: the round + is orange, 60px');
  allErrors.push(...errors);
  await ctx.close();

  // --- System + OS dark: Ember dark ---
  ({ ctx, page, errors } = await open(browser, { colorScheme: 'dark', storage: { palette: 'ember' } }));
  assert(await page.evaluate(() => document.documentElement.hasAttribute('data-theme')) === false && await token(page, '--background') === '#303236', 'System + OS dark gives Ember dark');
  assert(await token(page, '--font-serif') !== '' && (await token(page, '--font-serif')).includes('INTER TIGHT'), 'Ember titles use Inter Tight');
  allErrors.push(...errors);
  await ctx.close();

  // --- Midnight and Aura: light, explicit dark, System + OS dark, fonts ---
  for (const [name, light, dark, font] of [['midnight', '#F6F2E8', '#002233', 'SPACE GROTESK'], ['aura', '#FBF9FF', '#1C1B4A', 'PLUS JAKARTA SANS']]) {
    ({ ctx, page, errors } = await open(browser, { storage: { palette: name } }));
    assert(await page.getAttribute('html', 'data-palette') === name && await token(page, '--background') === light, `${name} light: --background ${light}`);
    assert((await token(page, '--font-serif')).includes(font), `${name} titles use ${font}`);
    await page.evaluate(() => switchTab('settings'));
    assert(await page.getAttribute(`[data-palette-option="${name}"]`, 'aria-checked') === 'true', `${name} card is checked`);
    await page.click('#theme-option-dark');
    assert(await token(page, '--background') === dark, `${name} dark: --background ${dark}`);
    allErrors.push(...errors);
    await ctx.close();
    ({ ctx, page, errors } = await open(browser, { colorScheme: 'dark', storage: { palette: name } }));
    assert(await token(page, '--background') === dark, `${name}: System + OS dark gives its dark version`);
    allErrors.push(...errors);
    await ctx.close();
  }

  // --- Clay dark: today's dark colours ---
  ({ ctx, page, errors } = await open(browser, { colorScheme: 'dark' }));
  assert(await token(page, '--background') === '#1F1E1D' && await css(page, '#home-hero', 'backgroundColor') === 'rgb(38, 38, 36)' && await css(page, '#fab-add', 'backgroundColor') === 'rgb(245, 244, 237)', 'Clay dark: as before (page, hero, +)');
  allErrors.push(...errors);
  await ctx.close();

  assert(allErrors.length === 0, `no page JS errors (got ${JSON.stringify(allErrors)})`);
  await browser.close();
  await del();
  process.exit(failures ? 1 : 0);
})().catch(async (e) => { console.error(e.message.split('\n')[0]); await del(); process.exit(1); });
