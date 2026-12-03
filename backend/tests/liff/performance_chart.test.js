// Net Worth performance card in the LIFF app: the card renders with a
// Chart.js canvas, range pills refetch and redraw, Value | Return switches the
// datasets, benchmark cards are filled, the theme change redraws with the dark
// tokens, the Home "Investments" card opens Net Worth, and with the Chart.js
// CDN blocked everything but the chart still renders ("Chart unavailable").
const { BASE, OUTPUT, openTab } = require('../lib');
const { chromium } = require('playwright-core');
const { createClient } = require('@supabase/supabase-js');

require('fs').mkdirSync(OUTPUT, { recursive: true });
const db = createClient(process.env.SUPABASE_URL, process.env.SUPABASE_SERVICE_ROLE_KEY);
const U = 'test_perf_chart';
let failures = 0;
const assert = (c, l) => { console.log(`${c ? 'PASS' : 'FAIL'}: ${l}`); if (!c) failures++; };
const api = (p, o = {}) =>
  fetch(`${BASE}/api${p}`, { headers: { 'Content-Type': 'application/json' }, ...o }).then(async (r) => ({ status: r.status, body: await r.json().catch(() => ({})) }));
const daysAgo = (n) => new Date(Date.now() + 7 * 3600 * 1000 - n * 86400000).toISOString().slice(0, 10);

async function cleanup() {
  for (const t of ['asset_lots', 'asset_holdings', 'users']) await db.from(t).delete().eq('line_user_id', U);
}

async function openApp(browser, { blockChart = false } = {}) {
  const page = await (await browser.newContext({ viewport: { width: 390, height: 844 }, isMobile: true, hasTouch: true })).newPage();
  const errors = [];
  page.on('pageerror', (e) => errors.push(e.message));
  await page.route('https://static.line-scdn.net/**', (route) =>
    route.fulfill({ contentType: 'application/javascript', body: `window.liff = { init: async () => {}, isLoggedIn: () => true, login() {}, openWindow() {}, isApiAvailable: () => false,
      getProfile: async () => ({ userId: '${U}', displayName: 'Perf Chart Test', pictureUrl: '' }) };` }));
  if (blockChart) await page.route('https://cdnjs.cloudflare.com/**', (route) => route.abort());
  await page.goto(`${BASE}/liff/`);
  await page.waitForSelector('#app:not([hidden])', { timeout: 15000 });
  return { page, errors };
}

const chartState = (page) => page.evaluate(() => {
  const chart = window.Chart && window.Chart.getChart(document.getElementById('perf-chart'));
  return chart ? { labels: chart.data.labels, datasets: chart.data.datasets.map((d) => ({ label: d.label, color: d.borderColor, dash: d.borderDash || null })), id: chart.id } : null;
});

(async () => {
  await cleanup();
  await api('/users', { method: 'POST', body: JSON.stringify({ line_user_id: U, display_name: 'Perf Chart Test' }) });
  const gold = await api(`/portfolio/${U}`, { method: 'POST', body: JSON.stringify({ asset_type: 'gold', symbol: 'GOLD-BAHT', quantity: 1, average_cost: 40000, current_price: 42000, trade_date: daysAgo(200) }) });
  await api(`/portfolio/${U}/${gold.body.holding.id}/lots`, { method: 'POST', body: JSON.stringify({ side: 'buy', quantity: 1, price: 41000, trade_date: daysAgo(15) }) });
  const ptt = await api(`/portfolio/${U}`, { method: 'POST', body: JSON.stringify({ asset_type: 'stock', symbol: 'PTT.BK', quantity: 100, average_cost: 32, trade_date: daysAgo(150) }) });
  // Fixed fresh prices so opening Net Worth doesn't auto-refresh from Yahoo.
  await db.from('asset_holdings').update({ current_price: 35, previous_close: 34, priced_at: new Date().toISOString() }).eq('id', ptt.body.holding.id);
  const expected = (await api(`/portfolio/${U}/performance?range=1y`)).body;

  const browser = await chromium.launch({ channel: 'chrome', headless: true });
  const { page, errors } = await openApp(browser);

  // --- Home investments card -> Net Worth ---
  await page.waitForSelector('#home-investments-card:not([hidden])', { timeout: 15000 });
  const homeText = (await page.textContent('#home-investments-card')).replace(/\s+/g, ' ');
  assert(homeText.includes('Net worth') && /฿[\d,]+/.test(homeText) && homeText.includes('+฿100 today'), `Home Net worth tile: total + today's gain (got "${homeText.trim()}")`);
  await page.click('#home-investments-card');
  await page.waitForSelector('#tab-networth:not([hidden])');
  assert(await page.isVisible('#tab-networth:not([hidden])') && await page.isVisible('.nav-tab[data-tab="wealth"].active'), 'tapping it switches to Invest (Wealth lit)');

  // --- Card + chart ---
  await page.waitForSelector('#perf-card:not([hidden])', { timeout: 20000 });
  await page.waitForFunction(() => window.Chart && window.Chart.getChart(document.getElementById('perf-chart')), null, { timeout: 15000 });
  assert(await page.isVisible('#perf-chart'), 'performance card renders a canvas');
  // Board InvestC: hero on the page ("Investments · 2 holdings", value, today, the range), Ember area chart, 6M default.
  assert((await page.textContent('#portfolio-total-value')) === '฿87,500' && (await page.textContent('#inv-count')) === ' · 2 holdings', `hero: value and holdings count (got "${await page.textContent('#portfolio-total-value')}${await page.textContent('#inv-count')}")`);
  assert((await page.textContent('#inv-day')) === '+฿100 (+0.11%)', `hero: today's gain (got "${await page.textContent('#inv-day')}")`);
  assert(/^[+−]฿[\d,]+ \([+−][\d.]+%\)$/.test(await page.textContent('#inv-period')) && (await page.textContent('#inv-period-label')) === 'past 6 months', `hero: gain over the range (got "${await page.textContent('#inv-period')} ${await page.textContent('#inv-period-label')}")`);
  let chart = await chartState(page);
  const expected6m = (await api(`/portfolio/${U}/performance?range=6m`)).body;
  assert(chart.datasets.map((d) => d.label).join() === 'Portfolio' && !chart.datasets[0].dash, `one Portfolio line, no Invested line (got ${JSON.stringify(chart.datasets)})`);
  assert(chart.labels.length === expected6m.points.length && chart.labels[0] === expected6m.start_date, `6M chart has the endpoint's points (got ${chart.labels.length})`);
  const accentLight = await page.evaluate(() => getComputedStyle(document.documentElement).getPropertyValue('--brand').trim());
  assert(chart.datasets[0].color === accentLight, 'portfolio line uses --brand (Ember)');
  assert(expected.points.length > 0, 'performance endpoint answers for 1Y too');

  // --- Range pill refetches + redraws ---
  const [rangeResponse] = await Promise.all([
    page.waitForResponse((r) => r.url().includes('/performance?range=1m'), { timeout: 20000 }),
    page.click('[data-perf-range="1m"]'),
  ]);
  assert(rangeResponse.status() === 200, '1M pill fetches range=1m');
  await page.waitForFunction(() => window.Chart.getChart(document.getElementById('perf-chart')).data.labels.length <= 32, null, { timeout: 10000 });
  chart = await chartState(page);
  assert(chart.labels.length >= 28 && chart.labels.length <= 32 && chart.labels[0] === daysAgo(chart.labels.length - 1), `chart redrawn with ~31 daily points (got ${chart.labels.length})`);
  assert(await page.isVisible('[data-perf-range="1m"].active') && !(await page.isVisible('[data-perf-range="6m"].active')), 'active pill follows the range');
  assert((await page.textContent('#inv-period-label')) === 'past month', 'hero range label follows the pill');
  const pillBox = await page.$eval('[data-perf-range="ytd"]', (b) => b.getBoundingClientRect().height);
  assert(pillBox >= 44, `range pills are >= 44px tall (got ${pillBox})`);
  // The 5 range pills fit with no sideways scroll, down to a 360px phone.
  for (const width of [390, 360]) {
    await page.setViewportSize({ width, height: 844 });
    const fit = await page.$eval('.perf-range-pills', (row) => {
      const pills = [...row.querySelectorAll('.range-pill')];
      return { overflow: row.scrollWidth - row.clientWidth, clipped: pills.filter((p) => p.scrollWidth > p.clientWidth).map((p) => p.textContent), n: pills.length };
    });
    assert(fit.n === 5 && fit.overflow <= 0 && fit.clipped.length === 0, `at ${width}px the 5 range pills fit, no scroll, no clipped label (got ${JSON.stringify(fit)})`);
  }
  await page.setViewportSize({ width: 390, height: 844 });
  // The Performance pills share the .range-pill class with the Transactions range row;
  // tapping them must not touch the Transactions range (it used to reset it to undefined).
  const txnActive = await page.$$eval('.range-pill[data-range].active', (ps) => ps.map((p) => p.dataset.range));
  assert(txnActive.length === 1 && txnActive[0] === 'cycle', `Transactions range untouched by Performance pills (got ${JSON.stringify(txnActive)})`);
  await page.$eval('#perf-card', (c) => c.scrollIntoView());
  await page.screenshot({ path: `${OUTPUT}/performance_light.png` });

  // --- Theme change redraws with the dark tokens ---
  const lightText = await page.evaluate(() => getComputedStyle(document.documentElement).getPropertyValue('--muted-foreground').trim());
  await page.evaluate(() => setTheme('dark'));
  const darkChart = await chartState(page);
  const darkText = await page.evaluate(() => getComputedStyle(document.documentElement).getPropertyValue('--muted-foreground').trim());
  const darkBrand = await page.evaluate(() => getComputedStyle(document.documentElement).getPropertyValue('--brand').trim());
  assert(darkChart.id !== chart.id && darkChart.datasets[0].color === darkBrand && darkText !== lightText, `theme change re-creates the chart with dark token colors (line ${darkChart.datasets[0].color})`);
  await page.$eval('#perf-card', (c) => c.scrollIntoView());
  await page.screenshot({ path: `${OUTPUT}/performance_dark.png` });
  await page.evaluate(() => setTheme('system'));

  assert(errors.length === 0, `no page JS errors (got ${JSON.stringify(errors)})`);
  await page.context().close();

  // --- Chart.js blocked: everything but the chart ---
  const blocked = await openApp(browser, { blockChart: true });
  await openTab(blocked.page, 'networth');
  await blocked.page.waitForSelector('#perf-card:not([hidden])', { timeout: 20000 });
  await blocked.page.waitForFunction(() => document.getElementById('perf-note').textContent === 'Chart unavailable', null, { timeout: 10000 }).catch(() => {});
  assert((await blocked.page.textContent('#perf-note')) === 'Chart unavailable' && (await blocked.page.isHidden('#perf-chart-wrap')), 'CDN blocked -> "Chart unavailable", no canvas');
  assert((await blocked.page.textContent('#portfolio-total-value')) === '฿87,500' && (await blocked.page.textContent('#inv-day')).startsWith('+฿100'), 'hero still renders without Chart.js');
  await blocked.page.click('[data-perf-range="ytd"]');
  await blocked.page.waitForTimeout(500);
  assert((await blocked.page.$$('#holdings-list .holding-row')).length === 2, 'the rest of the Net Worth tab still works');
  assert(blocked.errors.length === 0, `no page JS errors without Chart.js (got ${JSON.stringify(blocked.errors)})`);

  await browser.close();
  await cleanup();
  process.exit(failures ? 1 : 0);
})().catch(async (e) => { console.error(e.message.split('\n')[0]); await cleanup(); process.exit(1); });
