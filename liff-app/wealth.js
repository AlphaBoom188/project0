// Wealth › Invest (board InvestC, "Muek · final design"): Holdings / Activity /
// Dividends views, the hero and chart, "Coming up" from projected ex-dividend
// dates, the holding page's rows, the + chooser and the "Your money" sheet
// behind the Net worth bar. Loaded after app.js and shares its globals.

const WI = {
  pie: '<path d="M21 12a9 9 0 1 1-9-9v9z"/><path d="M15 3.5a9 9 0 0 1 5.5 5.5H15z"/>',
  chart: '<path d="M4 20h16"/><path d="m6 15 4-4 3 3 5-6"/><path d="M15 8h3v3"/>',
  coins: '<circle cx="8" cy="8" r="6"/><path d="M18.1 10.4A6 6 0 1 1 10.3 18"/><path d="M7 6h1v4"/>',
  buy: '<path d="M12 3v12"/><path d="m7 10 5 5 5-5"/><path d="M5 21h14"/>',
  sell: '<path d="M12 15V3"/><path d="m7 8 5-5 5 5"/><path d="M5 21h14"/>',
  bank: '<path d="m3 9 9-5 9 5"/><path d="M5 9v9"/><path d="M10 9v9"/><path d="M14 9v9"/><path d="M19 9v9"/><path d="M3 20h18"/>',
  card: '<rect x="3" y="6" width="18" height="13" rx="2"/><path d="M3 10h18"/>',
  bellPlus: '<path d="M6 16v-5a6 6 0 0 1 12 0v5l2 2H4z"/><path d="M10 21h4"/><path d="M12 8v5"/><path d="M9.5 10.5h5"/>',
  bell: '<path d="M6 16v-5a6 6 0 0 1 12 0v5l2 2H4z"/><path d="M10 21h4"/>',
  plus: '<path d="M12 5v14"/><path d="M5 12h14"/>',
  down: '<path d="m6 9 6 6 6-6"/>',
  up: '<path d="m18 15-6-6-6 6"/>',
  spark: '<path d="M12 3v4"/><path d="M12 17v4"/><path d="M3 12h4"/><path d="M17 12h4"/><path d="m6 6 2.5 2.5"/><path d="m15.5 15.5 2.5 2.5"/><path d="m6 18 2.5-2.5"/><path d="m15.5 8.5 2.5-2.5"/>',
  doc: '<path d="M7 3h7l4 4v14H7z"/><path d="M14 3v4h4"/><path d="M10 12h5"/><path d="M10 16h5"/>',
  scan: '<path d="M4 8V5a1 1 0 0 1 1-1h3"/><path d="M16 4h3a1 1 0 0 1 1 1v3"/><path d="M20 16v3a1 1 0 0 1-1 1h-3"/><path d="M8 20H5a1 1 0 0 1-1-1v-3"/><path d="M7 12h10"/>',
  check: '<path d="M20 6 9 17l-5-5"/>',
  circle: '<circle cx="12" cy="12" r="9"/>',
  copy: '<rect x="9" y="9" width="12" height="12" rx="2"/><path d="M5 15V5a2 2 0 0 1 2-2h10"/>',
};
const wSvg = (name, size = 20) => `<svg width="${size}" height="${size}" viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="2" stroke-linecap="round" stroke-linejoin="round" aria-hidden="true">${WI[name]}</svg>`;

// ---- Holding labels (board: "8,067 units · S&P 500 fund", "1,200 shares · Thai stock") ----
function investIcon(assetType) {
  return wSvg(assetType === 'crypto' || assetType === 'gold' ? 'coins' : assetType === 'stock' ? 'chart' : 'pie', 18);
}
function holdingKindLabel(h) {
  if (h.asset_type === 'stock') return /\.BK$/i.test(h.symbol) ? 'Thai stock' : 'US stock';
  return { etf: 'ETF', crypto: 'Crypto', mutual_fund: 'Mutual fund', gold: 'Gold', other: 'Other asset' }[h.asset_type] || h.asset_type;
}
function holdingShortSymbol(h) {
  return String(h.symbol || h.name || '').replace(/\.BK$/i, '');
}
function holdingUnit(h) {
  if (h.asset_type === 'stock') return Number(h.quantity) === 1 ? 'share' : 'shares';
  if (h.asset_type === 'crypto') return String(h.symbol).length <= 5 ? String(h.symbol).toUpperCase() : 'coins';
  if (h.asset_type === 'gold') return 'baht-weight';
  return Number(h.quantity) === 1 ? 'unit' : 'units';
}
const signedPct = (p) => `${p >= 0 ? '+' : '−'}${Math.abs(p).toFixed(2)}%`;

// ---- Hero: "Investments · 6 holdings", value, today, the range ----
let investPortfolio = null;
function renderInvestHero(data) {
  investPortfolio = data;
  const open = data.holdings.filter((h) => h.quantity > 0).length;
  document.getElementById('inv-count').textContent = ` · ${open} holding${open === 1 ? '' : 's'}`;
  const day = data.totals.day_gain;
  const line = document.getElementById('inv-day-line');
  line.hidden = day === null || day === undefined || open === 0;
  if (!line.hidden) {
    const base = (data.totals.total_value || 0) - day;
    const out = document.getElementById('inv-day');
    out.textContent = `${formatBaht(Math.round(day), { sign: true })}${base > 0 ? ` (${signedPct((day / base) * 100)})` : ''}`;
    out.style.color = gainColor(day);
  }
  if (!open) document.getElementById('inv-period-line').hidden = true;
  renderInvestEvents();
  if (investView === 'activity') renderInvestActivity();
}

const INV_RANGE_LABELS = { '1m': 'past month', '3m': 'past 3 months', '6m': 'past 6 months', ytd: 'since 1 Jan', '1y': 'past year', '3y': 'past 3 years', '5y': 'past 5 years', all: 'since your first buy' };
// Money gained over the range: the change in value less what was put in.
function renderInvestPeriod(perf) {
  const pts = (perf.points || []).filter((p) => p.value_thb !== null && p.value_thb !== undefined);
  const line = document.getElementById('inv-period-line');
  line.hidden = pts.length < 2;
  if (line.hidden) return;
  const first = pts[0];
  const last = pts[pts.length - 1];
  const gain = (last.value_thb - first.value_thb) - ((last.invested_thb || 0) - (first.invested_thb || 0));
  const pct = last.twr_pct;
  const out = document.getElementById('inv-period');
  out.textContent = `${formatBaht(Math.round(gain), { sign: true })}${pct === null || pct === undefined ? '' : ` (${signedPct(pct)})`}`;
  out.style.color = gainColor(gain);
  document.getElementById('inv-period-label').textContent = INV_RANGE_LABELS[perfRange] || '';
}

// ---- Views: Holdings / Activity / Dividends ----
let investView = 'holdings';
let investFilter = 'all';
function setInvestView(view) {
  investView = view;
  for (const b of document.querySelectorAll('[data-inv-view]')) b.setAttribute('aria-selected', String(b.dataset.invView === view));
  for (const pane of document.querySelectorAll('[data-inv-pane]')) pane.hidden = pane.dataset.invPane !== view;
  if (view === 'activity') renderInvestActivity();
  if (view === 'divs') renderInvestDividends();
  if (view === 'holdings' && perfChart) perfChart.resize();
}
for (const b of document.querySelectorAll('[data-inv-view]')) b.addEventListener('click', () => setInvestView(b.dataset.invView));
for (const b of document.querySelectorAll('[data-inv-filter]')) {
  b.addEventListener('click', () => {
    investFilter = b.dataset.invFilter;
    for (const c of document.querySelectorAll('[data-inv-filter]')) c.setAttribute('aria-pressed', String(c === b));
    renderInvestActivity();
  });
}

const beDay = (ymd) => { const [y, m, d] = ymd.split('-').map(Number); return `${d} ${['Jan', 'Feb', 'Mar', 'Apr', 'May', 'Jun', 'Jul', 'Aug', 'Sep', 'Oct', 'Nov', 'Dec'][m - 1]} ${y + 543}`; };
const holdingById = (id) => (investPortfolio ? investPortfolio.holdings.find((h) => h.id === id) : null);

// One row: tile, title, sub; amount and date on the right (board txRow).
function investTxRow({ icon, title, sub, amount, amountClass = '', date, attrs = '' }) {
  return `<li class="wealth-row" role="button" tabindex="0" ${attrs}><span class="wealth-tile" aria-hidden="true">${wSvg(icon, 18)}</span>
    <span class="wealth-row-body"><span class="wealth-row-main"><span class="wealth-row-title">${escapeHtml(title)}</span><span class="wealth-row-sub">${escapeHtml(sub)}</span></span>
    <span class="wealth-row-end"><span class="wealth-row-amt ${amountClass}">${amount}</span><span class="wealth-row-date">${escapeHtml(date)}</span></span></span></li>`;
}
function lotRowData(lot, symbol) {
  const h = lot.holding || holdingById(lot.holding_id) || { currency: 'THB', asset_type: 'stock', symbol, quantity: lot.quantity };
  const unit = holdingUnit({ ...h, quantity: lot.quantity });
  const fx = h.currency === 'USD' && investPortfolio && investPortfolio.fx_usd_thb ? investPortfolio.fx_usd_thb : 1;
  const thb = Math.round(Number(lot.total) * (h.currency === 'THB' ? 1 : fx));
  const price = formatMoney(parseFloat(lot.price), h.currency, 4).replace(/\.00$/, '');
  return {
    icon: lot.side === 'buy' ? 'buy' : 'sell',
    title: `${symbol ? `${symbol} · ` : ''}${lot.side === 'buy' ? 'Buy' : 'Sell'}`,
    sub: `${formatShares(lot.quantity)} ${unit} at ${price}`,
    amount: lot.side === 'buy' ? formatBaht(-thb) : formatBaht(thb, { sign: true }),
    amountClass: lot.side === 'buy' ? '' : 'is-in',
    date: beDay(lot.trade_date),
  };
}
function divRowData(ev, symbol) {
  return {
    icon: 'coins',
    title: `${symbol ? `${symbol} · ` : ''}Dividend`,
    sub: `${formatShares(ev.shares)} × ${ev.amount_per_share} · before tax`,
    amount: ev.amount_thb === null ? '—' : formatBaht(Math.round(ev.amount_thb), { sign: true }),
    amountClass: 'is-in',
    date: beDay(ev.ex_date),
  };
}
function receivedDividends() {
  if (!divData) return [];
  return divData.holdings.flatMap((h) => h.events.filter((e) => e.kind === 'received').map((e) => ({ ...e, holding_id: h.holding_id, symbol: String(h.symbol).replace(/\.BK$/i, '') })));
}

let investActSeq = 0;
async function renderInvestActivity() {
  const seq = ++investActSeq;
  const list = document.getElementById('inv-activity');
  const empty = document.getElementById('inv-activity-empty');
  let lots = [];
  try { ({ lots } = await cachedGet(`/portfolio/${lineUserId}/lots`)); } catch (error) {
    if (seq !== investActSeq) return;
    list.hidden = true;
    empty.hidden = false;
    empty.textContent = `Couldn't load your activity: ${plainError(error)}`;
    return;
  }
  if (seq !== investActSeq) return;
  const rows = [];
  if (investFilter !== 'div') {
    for (const lot of lots) if (investFilter === 'all' || lot.side === investFilter) rows.push({ date: lot.trade_date, kind: 'lot', lot });
  }
  if (investFilter === 'all' || investFilter === 'div') for (const ev of receivedDividends()) rows.push({ date: ev.ex_date, kind: 'div', ev });
  rows.sort((a, b) => (a.date < b.date ? 1 : a.date > b.date ? -1 : 0));
  list.innerHTML = rows.map((r, i) => (r.kind === 'lot'
    ? investTxRow({ ...lotRowData(r.lot, holdingShortSymbol(r.lot.holding || {})), attrs: `data-act="${i}"` })
    : investTxRow({ ...divRowData(r.ev, r.ev.symbol), attrs: `data-act="${i}"` }))).join('');
  list.hidden = rows.length === 0;
  empty.hidden = rows.length > 0;
  empty.textContent = 'Nothing here yet.';
  list.querySelectorAll('[data-act]').forEach((row) => onActivate(row, () => {
    const r = rows[Number(row.dataset.act)];
    const h = holdingById(r.kind === 'lot' ? r.lot.holding_id || (r.lot.holding && r.lot.holding.id) : r.ev.holding_id);
    if (!h) return;
    openHoldingDetail(h).then(() => { if (r.kind === 'lot') openLotModal(r.lot); });
  }));
}

function renderInvestDividends() {
  const [y] = bangkokYmd().split('-').map(Number);
  document.getElementById('inv-div-year').textContent = String(y + 543);
  const all = receivedDividends().sort((a, b) => (a.ex_date < b.ex_date ? 1 : -1));
  const thisYear = all.filter((e) => e.ex_date.startsWith(String(y)));
  document.getElementById('inv-div-total').textContent = formatBaht(Math.round(thisYear.reduce((s, e) => s + (e.amount_thb || 0), 0)));
  const note = [];
  if (divData && divData.holdings.length) {
    const next = divData.holdings.reduce((s, h) => s + (h.projected_12m_thb || 0), 0);
    if (next > 0) note.push(`About ${formatBaht(Math.round(next))} more expected in the next 12 months`);
  }
  note.push('Before tax. Thai dividends can lower your tax: see Tax');
  document.getElementById('inv-div-note').textContent = note.join(' · ');
  const list = document.getElementById('inv-divs');
  list.innerHTML = all.map((e, i) => investTxRow({ ...divRowData(e, e.symbol), attrs: `data-div="${i}"` })).join('')
    + `<li><button type="button" class="wealth-add-row" id="inv-div-chart">${wSvg('chart', 20)}<span>Last 12 months and yield</span></button></li>`
    + `<li><button type="button" class="wealth-add-row" id="inv-div-add">${wSvg('plus', 20)}<span>Add a dividend</span></button></li>`;
  list.querySelectorAll('[data-div]').forEach((row) => onActivate(row, () => { const h = holdingById(all[Number(row.dataset.div)].holding_id); if (h) openHoldingDetail(h); }));
  document.getElementById('inv-div-chart').addEventListener('click', () => { if (divData) openGoalRow('dividends'); else showToast({ title: 'No dividend data yet', description: 'Stocks and ETFs you hold show their dividends here.' }); });
  document.getElementById('inv-div-add').addEventListener('click', () => pickHolding('Add a dividend', (h) => { openHoldingDetail(h).then(() => document.getElementById('holding-dividend').click()); }));
}

// ---- Coming up: projected ex-dividend dates (board InvestC events) ----
// Only what the app knows: next ex-dates projected from last year's
// dividends. The bell sets a LINE reminder the day before at 09:00.
const investReminders = {};
function renderInvestEvents() {
  const list = document.getElementById('inv-events');
  const head = document.getElementById('inv-events-head');
  const today = bangkokYmd();
  const evs = !divData ? [] : divData.holdings.flatMap((h) => h.events.filter((e) => e.kind === 'projected' && e.ex_date > today)
    .map((e) => ({ ...e, symbol: String(h.symbol).replace(/\.BK$/i, '') })));
  evs.sort((a, b) => (a.ex_date < b.ex_date ? -1 : 1));
  const shown = evs.slice(0, 3);
  head.hidden = shown.length === 0;
  list.hidden = shown.length === 0;
  const MON = ['JAN', 'FEB', 'MAR', 'APR', 'MAY', 'JUN', 'JUL', 'AUG', 'SEP', 'OCT', 'NOV', 'DEC'];
  list.innerHTML = shown.map((e, i) => {
    const key = `${e.symbol}:${e.ex_date}`;
    const on = Boolean(investReminders[key]);
    const title = `${e.symbol} goes ex-dividend`;
    return `<li class="wealth-row wealth-event"><span class="wealth-date" aria-hidden="true"><span>${MON[Number(e.ex_date.slice(5, 7)) - 1]}</span><span>${Number(e.ex_date.slice(8))}</span></span>
      <span class="wealth-row-body"><span class="wealth-row-main"><span class="wealth-row-title">${escapeHtml(title)}</span><span class="wealth-row-sub">${e.amount_thb === null ? 'Projected from last year' : `About ${formatBaht(Math.round(e.amount_thb))} before tax, projected from last year`}</span></span>
      <button type="button" class="wealth-bell${on ? ' is-on' : ''}" data-ev="${i}" aria-pressed="${on}" aria-label="${on ? 'Remove reminder for ' : 'Remind me: '}${escapeHtml(title)}">${wSvg(on ? 'bell' : 'bellPlus', 20)}</button></span></li>`;
  }).join('');
  list.querySelectorAll('[data-ev]').forEach((b) => b.addEventListener('click', () => toggleInvestReminder(shown[Number(b.dataset.ev)])));
}
async function toggleInvestReminder(e) {
  const key = `${e.symbol}:${e.ex_date}`;
  try {
    if (investReminders[key]) {
      await apiRequest(`/reminders/${lineUserId}/${investReminders[key]}`, { method: 'DELETE' });
      delete investReminders[key];
      showToast({ title: 'Reminder removed' });
    } else {
      const [y, m, d] = e.ex_date.split('-').map(Number);
      const at = new Date(Date.UTC(y, m - 1, d - 1, 2)).toISOString(); // 09:00 Bangkok, the day before
      const r = await apiRequest(`/reminders/${lineUserId}`, { method: 'POST', body: JSON.stringify({ title: `${e.symbol} goes ex-dividend tomorrow`, remind_at: at }) });
      investReminders[key] = (r.reminder || r).id;
      showToast({ title: 'Muek will remind you in LINE the day before' });
    }
  } catch (error) {
    showError(plainError(error));
  }
  renderInvestEvents();
}

// ---- Holding page (board InvestC holdOpen) ----
let holdingTab = 'lots';
let holdingLots = [];
function renderHoldingHead(h) {
  const cur = h.currency;
  document.getElementById('holding-detail-symbol').textContent = holdingShortSymbol(h);
  el.holdingDetailMeta.textContent = holdingKindLabel(h) + (cur !== 'THB' ? ` · ${cur}` : '');
  el.holdingDetailTitle.textContent = h.name || holdingShortSymbol(h);
  const price = document.getElementById('holding-detail-price');
  const ch = document.getElementById('holding-detail-change');
  price.textContent = h.current_price === null ? 'No price yet' : formatMoney(parseFloat(h.current_price), cur, 4).replace(/(\.\d\d)\d*$/, '$1');
  ch.textContent = h.day_gain_percent === null || h.day_gain_percent === undefined ? '' : `${signedPct(h.day_gain_percent)} today`;
  ch.style.color = h.day_gain_percent == null ? '' : gainColor(h.day_gain_percent);
  const fx = investPortfolio && investPortfolio.fx_usd_thb;
  document.getElementById('holding-detail-note').textContent = MANUAL_PRICE_ASSET_TYPES.includes(h.asset_type)
    ? 'Latest price you entered (or your latest buy price)'
    : cur === 'USD' && fx && h.current_price !== null ? `≈ ${formatBaht(Math.round(h.current_price * fx))} at ${fx.toFixed(2)} baht per dollar · Yahoo` : `${formatPricedAt(h)} · ${h.asset_type === 'crypto' ? 'CoinGecko' : 'Yahoo'}`;
  const unit = holdingUnit({ ...h, quantity: 2 });
  document.getElementById('holding-stat-shares-label').textContent = unit[0].toUpperCase() + unit.slice(1);
}
function renderHoldingRows(holding, lots) {
  holdingLots = lots;
  for (const b of document.querySelectorAll('[data-hd-tab]')) b.setAttribute('aria-selected', String(b.dataset.hdTab === holdingTab));
  const list = el.holdingLotsList;
  let rows = [];
  if (holdingTab === 'lots') {
    rows = lots.filter((l) => l.side === 'buy' && !l.is_closed).map((lot) => {
      const left = lot.remaining_quantity != null ? lot.remaining_quantity : parseFloat(lot.quantity);
      const fx = holding.currency === 'USD' && investPortfolio && investPortfolio.fx_usd_thb ? investPortfolio.fx_usd_thb : 1;
      const price = holding.current_price === null ? null : parseFloat(holding.current_price);
      const gain = price === null ? null : left * (price - parseFloat(lot.price)) * fx;
      const value = price === null ? null : left * price * fx;
      return { lot, html: investTxRow({
        icon: 'buy',
        title: `${formatShares(left)} ${holdingUnit({ ...holding, quantity: left })} at ${formatMoney(parseFloat(lot.price), holding.currency, 4).replace(/\.00$/, '')}`,
        sub: `${left < parseFloat(lot.quantity) ? 'Partly sold · ' : ''}${gain === null ? 'No price yet' : `Gain ${formatBaht(Math.round(gain), { sign: true })}`}`,
        amount: value === null ? '—' : formatBaht(Math.round(value)),
        date: beDay(lot.trade_date),
      }) };
    });
  } else if (holdingTab === 'tx') {
    rows = lots.map((lot, i) => ({ lot, i })).sort((a, b) => b.lot.trade_date.localeCompare(a.lot.trade_date)).map(({ lot }) => ({ lot, html: investTxRow(lotRowData({ ...lot, holding }, '')) }));
  } else {
    const entry = divData && divData.holdings.find((x) => x.holding_id === holding.id);
    rows = (entry ? entry.events.filter((e) => e.kind === 'received') : []).reverse().map((e) => ({ lot: null, html: investTxRow(divRowData(e, '')) }));
  }
  list.innerHTML = rows.map((r) => r.html).join('');
  [...list.children].forEach((li, i) => {
    li.classList.add('lot-row');
    if (rows[i].lot) onActivate(li, () => openLotModal(rows[i].lot));
    else li.removeAttribute('role');
  });
  list.hidden = rows.length === 0;
  el.holdingLotsEmpty.hidden = rows.length > 0;
  document.getElementById('hd-tab-note').hidden = !(holdingTab === 'lots' && rows.length);
}
for (const b of document.querySelectorAll('[data-hd-tab]')) {
  b.addEventListener('click', () => { holdingTab = b.dataset.hdTab; if (detailHolding) renderHoldingRows(detailHolding, holdingLots); });
}
document.getElementById('holding-detail-more').addEventListener('click', () => openActionSheet({
  title: detailHolding ? holdingShortSymbol(detailHolding) : 'Holding',
  actions: [
    { icon: 'pencil', title: 'Edit holding', hint: 'Name, currency, manual price', run: () => el.holdingDetailEdit.click() },
    { icon: 'trash', title: 'Delete holding', hint: 'Removes it and all its lots', danger: true, run: () => el.holdingDetailDelete.click() },
  ],
}));
// Opening a holding starts on Lots.
const baseOpenHoldingDetailW = openHoldingDetail;
// eslint-disable-next-line no-func-assign
openHoldingDetail = function openHoldingPage(holding) { holdingTab = 'lots'; return baseOpenHoldingDetailW(holding); };

// ---- + on Invest: which holding, or a new asset (board "Add transaction") ----
function pickHolding(title, then) {
  const open = investPortfolio ? investPortfolio.holdings.filter((h) => h.quantity > 0) : [];
  openActionSheet({
    title,
    actions: [
      ...open.map((h) => ({ icon: 'trending-up', title: holdingShortSymbol(h), hint: `You hold ${formatShares(h.quantity)} ${holdingUnit(h)} · ${holdingKindLabel(h)}`, run: () => then(h) })),
      { icon: 'tag', title: 'Add a new asset', hint: 'Stock, fund, gold, crypto or anything not listed', run: () => openHoldingModal(null) },
    ],
  });
}
function openInvestAdd() {
  pickHolding('Add transaction', (h) => { openHoldingDetail(h).then(() => document.getElementById('holding-buy').click()); });
}

// ---- "Your money" sheet behind the Net worth bar ----
const wealthOpen = { cash: true };
function renderWealthGroups(accounts, investments) {
  const box = document.getElementById('wealth-groups');
  if (!box) return;
  const cash = accounts.filter((a) => a.account_type !== 'credit_card');
  const cards = accounts.filter((a) => a.account_type === 'credit_card');
  const sum = (list) => list.reduce((s, a) => s + (parseFloat(a.balance) || 0), 0);
  const kid = (a) => `<button type="button" class="wealth-kid" data-account="${a.id}"><span class="wealth-kid-main"><span>${escapeHtml(a.account_name)}</span><span class="wealth-kid-sub">${escapeHtml(ACCOUNT_TYPE_LABELS[a.account_type] || a.account_type)}</span></span><span class="wealth-kid-val">${formatBaht(Math.round(parseFloat(a.balance) || 0))}</span></button>`;
  const groups = [
    { k: 'cash', label: 'Cash and bank', icon: 'bank', total: sum(cash), kids: cash.map(kid).join(''), add: 'Add account' },
    { k: 'inv', label: 'Investments', icon: 'chart', total: investments, kids: '<button type="button" class="wealth-kid" data-open-invest><span class="wealth-kid-main"><span>Open Invest</span><span class="wealth-kid-sub">Holdings, activity, dividends</span></span></button>' },
    { k: 'cards', label: 'Credit cards', icon: 'card', total: sum(cards), kids: cards.map(kid).join(''), add: 'Add card' },
  ];
  box.innerHTML = groups.map((g) => {
    const open = Boolean(wealthOpen[g.k]);
    return `<div class="wealth-group"><button type="button" class="wealth-group-head" data-group="${g.k}" aria-expanded="${open}"><span class="wealth-group-icon">${wSvg(g.icon, 20)}</span><span class="wealth-group-label">${g.label}</span><span class="wealth-group-total">${formatBaht(Math.round(g.total))}</span><span class="wealth-group-icon">${wSvg(open ? 'up' : 'down', 20)}</span></button>
      ${open ? `<div class="wealth-group-kids">${g.kids}${g.add ? `<button type="button" class="wealth-kid-add" data-add-account="${g.k}">${wSvg('plus', 18)}<span>${g.add}</span></button>` : ''}</div>` : ''}</div>`;
  }).join('');
  box.querySelectorAll('[data-group]').forEach((b) => b.addEventListener('click', () => { wealthOpen[b.dataset.group] = !wealthOpen[b.dataset.group]; renderWealthGroups(accounts, investments); }));
  box.querySelectorAll('[data-add-account]').forEach((b) => b.addEventListener('click', () => {
    openAccountModal();
    if (b.dataset.addAccount === 'cards') { el.accountFieldType.value = 'credit_card'; syncAccountFormType(); }
  }));
  box.querySelectorAll('[data-account]').forEach((b) => b.addEventListener('click', () => {
    document.getElementById('wealth-money-modal').hidden = true;
    switchTab('transactions');
    if (typeof applyAccountFilter === 'function') applyAccountFilter([b.dataset.account]);
  }));
  box.querySelector('[data-open-invest]')?.addEventListener('click', () => { document.getElementById('wealth-money-modal').hidden = true; setInvestView('holdings'); });
  if (typeof amountsHidden !== 'undefined' && amountsHidden) maskAmountsIn(box);
}
function openWealthMoney() {
  document.getElementById('wealth-money-modal').hidden = false;
}
// A goal row or New goal opens its own sheet: put the Your money sheet away
// first so Escape and the back gesture close the right one.
document.getElementById('wealth-money-modal').addEventListener('click', (e) => {
  if (e.target.closest('[data-goal-row], #add-goal-button, [data-add-account], #add-transfer-button')) document.getElementById('wealth-money-modal').hidden = true;
}, true);
