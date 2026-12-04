#!/usr/bin/env node
// Synthetic data for exploratory QA (docs/QA.md). Everything is made up.
//
//   npm run qa:seed                     seed test_qa
//   npm run qa:seed -- --user test_abc  another test_ user
//   npm run qa:reset                    erase that user (DELETE /api/users/:u)
//   --base http://localhost:3100        use a running server instead of a temporary one
//
// Writes go through the REST API (same validation as the app), on a temporary
// server instance (DISABLE_CRON=1) unless --base is given, using the loopback
// test_ auth bypass. Holdings are the one exception: creating them over REST
// fetches the USD->THB rate from Yahoo, so they're inserted directly with
// hand-set prices. Nothing here calls OpenAI, LINE or Yahoo: every expense has
// an explicit category_id (no auto-categorise) and channel 'liff' (budget
// alerts come back in the response instead of a LINE push).
require('dotenv').config({ path: require('path').join(__dirname, '../.env'), quiet: true });
const path = require('path');
const { spawn } = require('child_process');
const { createClient } = require('@supabase/supabase-js');
const { bangkokParts, bangkokMidnight, getBangkokYmd } = require('../services/bangkokDay');

const args = process.argv.slice(2);
const flag = (name) => { const i = args.indexOf(name); return i >= 0 ? args[i + 1] : undefined; };
const USER = flag('--user') || 'test_qa';
const RESET = args.includes('--reset');
if (!/^test_[a-z0-9_]{1,40}$/.test(USER)) {
  console.error(`Refusing "${USER}": QA users must look like test_xxx (lowercase letters, digits, _).`);
  process.exit(1);
}

let BASE = flag('--base');
let server = null;
async function ensureServer() {
  if (BASE) return;
  const port = 3199;
  BASE = `http://127.0.0.1:${port}`;
  const env = { ...process.env, PORT: String(port), DISABLE_CRON: '1' };
  delete env.DEV_LIFF_STUB;
  server = spawn(process.execPath, ['index.js'], { cwd: path.join(__dirname, '..'), env, stdio: 'ignore' });
  for (let i = 0; i < 80; i += 1) {
    try { if ((await fetch(`${BASE}/health`)).ok) return; } catch { /* starting */ }
    await new Promise((r) => setTimeout(r, 250));
  }
  throw new Error('temporary server did not start on port 3199');
}
function stopServer() { if (server) server.kill('SIGTERM'); }

async function api(method, p, body) {
  const res = await fetch(`${BASE}/api${p}`, { method, headers: { 'Content-Type': 'application/json' }, ...(body ? { body: JSON.stringify(body) } : {}) });
  const json = await res.json().catch(() => ({}));
  if (!res.ok) throw new Error(`${method} ${p} -> ${res.status} ${json.error || ''}`);
  return json;
}

// Deterministic "random" so every seed looks the same.
let seed = 7;
const rand = () => { seed = (seed * 16807) % 2147483647; return (seed - 1) / 2147483646; };
const pick = (arr) => arr[Math.floor(rand() * arr.length)];

async function reset() {
  // Groups the seed made (any group test_qa is in whose members are all test_qa*), then the extra users.
  const db = createClient(process.env.SUPABASE_URL, process.env.SUPABASE_SERVICE_ROLE_KEY);
  const { data: mine } = await db.from('line_group_members').select('group_id').eq('line_user_id', USER);
  const gids = [...new Set((mine || []).map((m) => m.group_id))];
  if (gids.length) {
    const { data: all } = await db.from('line_group_members').select('group_id, line_user_id').in('group_id', gids);
    const ours = gids.filter((g) => (all || []).filter((m) => m.group_id === g).every((m) => m.line_user_id === USER || m.line_user_id.startsWith(`${USER}_`)));
    if (ours.length) await db.from('line_groups').delete().in('group_id', ours);
  }
  for (const extra of [`${USER}_ann`, `${USER}_bo`, `${USER}_cee`, `${USER}_new`]) {
    await fetch(`${BASE}/api/users/${extra}`, { method: 'DELETE', headers: { 'Content-Type': 'application/json' }, body: JSON.stringify({ confirm: 'DELETE' }) });
  }
  const r = await fetch(`${BASE}/api/users/${USER}`, { method: 'DELETE', headers: { 'Content-Type': 'application/json' }, body: JSON.stringify({ confirm: 'DELETE' }) });
  // The erase path covers transactions, accounts, budgets, investments, bills,
  // reminders, notes, tax and goals.
  console.log(r.ok || r.status === 404 ? `Reset: erased ${USER}.` : `Reset failed: HTTP ${r.status}`);
  return r.ok || r.status === 404;
}

async function seedUser() {
  const counts = {};
  const bump = (k, n = 1) => { counts[k] = (counts[k] || 0) + n; };

  await api('POST', '/users', { line_user_id: USER, display_name: 'QA User' });
  const expense = (await api('GET', `/categories/${USER}?type=expense`)).categories;
  const income = (await api('GET', `/categories/${USER}?type=income`)).categories;
  const cat = (name) => expense.find((c) => c.name === name) || expense[0];
  const incomeCat = income[0];

  // Budgets on 5 categories: Food over, Transport at ~85%, the rest under.
  const BUDGETS = { Food: 3000, Transport: 2000, Shopping: 5000, Utilities: 3000, Telecom: 1000 };
  for (const [name, amount] of Object.entries(BUDGETS)) {
    await api('PUT', `/categories/${USER}/${cat(name).id}`, { budget_amount: amount, budget_period: 'monthly' });
    bump('budgets');
  }

  // Accounts (made-up names and numbers).
  const acc = {};
  for (const [key, a] of Object.entries({
    bank: { account_name: 'QA Savings', account_type: 'bank', balance: 48250 },
    card: { account_name: 'QA Card', account_type: 'credit_card', balance: 0 },
    wallet: { account_name: 'QA Wallet', account_type: 'e_wallet', balance: 1500 },
    cash: { account_name: 'Cash', account_type: 'cash', balance: 2000 },
  })) {
    acc[key] = (await api('POST', `/accounts/${USER}`, a)).account;
    bump('accounts');
  }

  // ~60 transactions over the last 3 billing cycles (default cycle: calendar month, Bangkok).
  const { year, month, day } = bangkokParts();
  const now = Date.now();
  const tx = async (t) => { await api('POST', `/transactions/${USER}`, { channel: 'liff', ...t }); bump('transactions'); };
  const at = (y, m, d, hour = 12) => new Date(Math.min(bangkokMidnight(y, m, d).getTime() + hour * 3600000, now - 60000)).toISOString();
  // This cycle: totals chosen so Food is over (3,400 of 3,000) and Transport at 85% (1,700 of 2,000).
  const thisCycle = [
    ['Food', [450, 380, 520, 610, 440, 500, 500], ['Lunch', 'Dinner', 'Groceries', 'Noodles', 'Coffee and cake', 'Street food', 'Family dinner']],
    ['Transport', [400, 350, 300, 650], ['Taxi', 'BTS top-up', 'Fuel', 'Airport ride']],
    ['Shopping', [690, 510], ['T-shirt', 'Phone case']],
    ['Utilities', [620, 280], ['Electricity', 'Water']],
    ['Telecom', [399], ['Mobile plan']],
  ];
  const span = Math.max(1, day - 1);
  let i = 0;
  for (const [name, amounts, descs] of thisCycle) {
    for (let k = 0; k < amounts.length; k += 1) {
      const d = 1 + Math.floor(((i * 7) % (span * 10)) / 10);
      await tx({ type: 'expense', amount: amounts[k], category_id: cat(name).id, description: descs[k], transaction_date: at(year, month, Math.min(d, day), 9 + (i % 10)), from_account_id: pick([acc.bank.id, acc.card.id, acc.wallet.id, acc.cash.id]) });
      i += 1;
    }
  }
  await tx({ type: 'expense', amount: 120, category_id: cat('Others').id, description: '=SUM(1)', transaction_date: at(year, month, 1, 10), from_account_id: acc.cash.id });
  await tx({ type: 'income', amount: 42000, category_id: incomeCat.id, description: 'Salary', transaction_date: at(year, month, 1, 8), to_account_id: acc.bank.id });
  await tx({ type: 'transfer', amount: 3000, description: 'Top up wallet', transaction_date: at(year, month, Math.min(2, day), 18), from_account_id: acc.bank.id, to_account_id: acc.wallet.id });
  // The two cycles before: everyday spending.
  const pool = [['Food', 'Lunch', 80, 450], ['Food', 'Groceries', 300, 900], ['Transport', 'Taxi', 90, 350], ['Shopping', 'Household', 150, 1200], ['Utilities', 'Electricity', 500, 900], ['Accommodation', 'Rent share', 4000, 4000], ['Others', 'Gift', 200, 800]];
  for (const back of [1, 2]) {
    const y = month - back <= 0 ? year - 1 : year;
    const m = ((month - back - 1 + 12) % 12) + 1;
    for (let k = 0; k < 20; k += 1) {
      const [name, desc, lo, hi] = pick(pool);
      await tx({ type: 'expense', amount: Math.round(lo + rand() * (hi - lo)), category_id: cat(name).id, description: desc, transaction_date: at(y, m, 1 + Math.floor(rand() * 27), 9 + k % 10), from_account_id: pick([acc.bank.id, acc.card.id, acc.cash.id]) });
    }
    if (back === 1) {
      await tx({ type: 'income', amount: 42000, category_id: incomeCat.id, description: 'Salary', transaction_date: at(y, m, 1, 8), to_account_id: acc.bank.id });
      await tx({ type: 'transfer', amount: 2000, description: 'Pay the card', transaction_date: at(y, m, 25, 19), from_account_id: acc.bank.id, to_account_id: acc.card.id });
    }
  }
  // A repeat payment Budgets can suggest whatever today's date is: the same
  // streaming charge on the 1st of this month and the three before (no rand(),
  // so the random entries above stay the same).
  for (const back of [0, 1, 2, 3]) {
    const y = month - back <= 0 ? year - 1 : year;
    const m = ((month - back - 1 + 12) % 12) + 1;
    await tx({ type: 'expense', amount: 419, category_id: cat('Others').id, description: 'NETFLIX.COM', transaction_date: at(y, m, 1, 6), from_account_id: acc.card.id });
  }

  // Recurring rules (one with a pay window), a savings goal, the emergency fund.
  const nextMonth = getBangkokYmd(bangkokMidnight(month === 12 ? year + 1 : year, month === 12 ? 1 : month + 1, 1));
  await api('POST', `/recurring/${USER}`, { category_id: cat('Accommodation').id, amount: 8000, type: 'expense', description: 'Room rent', frequency: 'monthly', start_date: `${nextMonth}T12:00:00Z`, pay_start_day: 1, pay_end_day: 5 });
  await api('POST', `/recurring/${USER}`, { category_id: cat('Telecom').id, amount: 399, type: 'expense', description: 'Mobile plan', frequency: 'monthly', start_date: `${nextMonth}T12:00:00Z` });
  await api('POST', `/recurring/${USER}`, { category_id: incomeCat.id, amount: 42000, type: 'income', description: 'Salary', frequency: 'monthly', start_date: `${nextMonth}T12:00:00Z` });
  bump('recurring rules', 3);
  await api('POST', `/goals/${USER}`, { name: 'Trip to Chiang Mai', target_amount: 20000, target_date: `${year + 1}-03-31`, saved_amount: 6500 });
  bump('savings goals');
  await api('PUT', `/users/${USER}/emergency-fund`, { goal_amount: 90000, account_id: acc.bank.id });

  // Holdings: inserted directly with hand-set prices (REST create would fetch the FX rate).
  const db = createClient(process.env.SUPABASE_URL, process.env.SUPABASE_SERVICE_ROLE_KEY);
  const holdings = [
    { asset_type: 'gold', symbol: 'GOLD-BAHT', name: 'Gold bar', currency: 'THB', quantity: 1, average_cost: 38000, current_price: 41500, previous_close: 41200, trade_date: `${year - 1}-06-03` },
    { asset_type: 'mutual_fund', symbol: 'QAGLOBAL', name: 'QA Global Index Fund', currency: 'USD', quantity: 50, average_cost: 20, current_price: 23.4, previous_close: 23.25, trade_date: `${year - 1}-09-15` },
    // Real tickers so Invest's dividends and "Coming up" have dates (from Yahoo,
    // cached 12 h; the app shows nothing there if Yahoo can't be reached).
    // Near Yahoo's early-Dec 2026 closes (SCHD after its 3-for-1 split), so the
    // seeded price lines up with the price history the chart draws.
    { asset_type: 'stock', symbol: 'PTT.BK', name: 'PTT', currency: 'THB', quantity: 1000, average_cost: 34, current_price: 38.3, previous_close: 38.1, trade_date: `${year - 2}-05-10` },
    { asset_type: 'etf', symbol: 'SCHD', name: 'Schwab US Dividend Equity ETF', currency: 'USD', quantity: 40, average_cost: 27.5, current_price: 35.6, previous_close: 35.33, trade_date: `${year - 2}-02-20` },
  ];
  for (const h of holdings) {
    const { trade_date: tradeDate, ...row } = h;
    // Live-priced types are stamped 2 days old, so opening Invest refreshes them
    // from Yahoo (the hero and the chart's last point then use today's price).
    const live = ['stock', 'etf', 'crypto'].includes(row.asset_type);
    const { data: hold, error } = await db.from('asset_holdings').insert({ ...row, line_user_id: USER, priced_at: new Date(Date.now() - (live ? 2 * 86400000 : 0)).toISOString() }).select('id').single();
    if (error) throw new Error(`holding ${h.symbol}: ${error.message}`);
    const { error: lotError } = await db.from('asset_lots').insert({ line_user_id: USER, holding_id: hold.id, side: 'buy', quantity: h.quantity, price: h.average_cost, fee: 0, trade_date: tradeDate });
    if (lotError) throw new Error(`lot ${h.symbol}: ${lotError.message}`);
    bump('holdings');
  }

  // Reminders (one Important), to-dos, a note.
  // Fixed Bangkok times, so the week view looks the same whenever it's seeded.
  const bkkAt = (daysAhead, hour) => new Date(bangkokMidnight(year, month, day).getTime() + (daysAhead * 24 + hour) * 3600000).toISOString();
  // The stand-up started on Monday this week, so the week view shows every weekday, past ones too.
  const standUpDay = -((bangkokParts().weekday + 6) % 7);
  await api('POST', `/reminders/${USER}`, { title: 'Pay the room rent', remind_at: bkkAt(1, 9), repeat: 'none', importance: 1, category: 'finance' });
  await api('POST', `/reminders/${USER}`, { title: 'Team stand-up', remind_at: bkkAt(standUpDay, 10), repeat: 'weekdays', category: 'work' });
  await api('POST', `/reminders/${USER}`, { title: 'Call the dentist', remind_at: bkkAt(2, 14), repeat: 'none' });
  bump('reminders', 3);
  await api('POST', `/reminders/${USER}`, { title: 'Buy a phone charger' });
  await api('POST', `/reminders/${USER}`, { title: 'Renew the passport' });
  bump('to-dos', 2);
  await api('POST', `/notes/${USER}`, { body: 'Wi-Fi name at the co-working space: QA-Guest' });
  bump('notes');

  // Tax 2569: profile + one salary income.
  await api('PUT', `/tax/${USER}/2569/profile`, { maritalStatus: 'single' });
  await api('POST', `/tax/${USER}/2569/incomes`, { kind: 'salary', amount: 504000, withheld: 9000, payer: 'QA Example Co.' });
  bump('tax incomes');

  // LINE groups (made-up members test_qa_ann/_bo/_cee): a bill you paid that
  // Ann and Bo still owe on, one you owe Cee, one where your slip waits for Ann.
  const ago = (min) => new Date(now - min * 60000).toISOString();
  const members = { [`${USER}_ann`]: 'Ann', [`${USER}_bo`]: 'Bo', [`${USER}_cee`]: 'Cee' };
  for (const [id, name] of Object.entries(members)) {
    const { error } = await db.from('users').insert({ line_user_id: id, display_name: name });
    if (error) throw new Error(`member ${name}: ${error.message}`);
  }
  const [ann, bo, cee] = Object.keys(members);
  const hex = () => require('crypto').randomBytes(16).toString('hex');
  const trip = `C${hex()}`;
  const office = `C${hex()}`;
  const { error: gErr } = await db.from('line_groups').insert([{ group_id: trip, source_type: 'group', name: 'Krabi trip' }, { group_id: office, source_type: 'group', name: 'Office lunch' }]);
  if (gErr) throw new Error(`groups: ${gErr.message}`);
  await db.from('line_group_members').insert([
    ...[USER, ann, bo, cee].map((id) => ({ group_id: trip, line_user_id: id, display_name: members[id] || 'QA User' })),
    ...[USER, ann, cee].map((id) => ({ group_id: office, line_user_id: id, display_name: members[id] || 'QA User' })),
  ]);
  const bill = async (groupId, payer, amount, description, shares, createdAgo) => {
    const { data, error } = await db.from('group_expenses').insert({ group_id: groupId, kind: 'expense', payer_line_user_id: payer, amount, description, created_at: ago(createdAgo), status: 'open' }).select('id').single();
    if (error) throw new Error(`bill ${description}: ${error.message}`);
    const { error: sErr } = await db.from('group_expense_shares').insert(shares.map(([id, share, state]) => ({
      expense_id: data.id, line_user_id: id, share,
      ...(id === payer ? { paid_at: ago(createdAgo), paid_method: 'owner' } : state === 'paid' ? { paid_at: ago(createdAgo - 30), paid_method: 'slip', slip_status: 'confirmed' } : state === 'slip' ? { slip_status: 'pending' } : {}),
    })));
    if (sErr) throw new Error(`shares ${description}: ${sErr.message}`);
    bump('group bills');
  };
  // Payment details (made-up numbers): yours for People and the Payment details
  // page, Cee's so the taxi bill you owe shows the full pay sheet.
  await api('PUT', `/users/${USER}/payment-details`, { promptpay_id: '081-234-5678', bank_name: 'Kasikorn Bank (KBank)', bank_account_no: '123-4-56789-0', bank_account_name: 'QA User' });
  await db.from('users').update({ promptpay_id: '0899999999', bank_name: 'Siam Commercial Bank (SCB)', bank_account_no: '9876543210', bank_account_name: 'Cee Example' }).eq('line_user_id', members && Object.keys(members)[2]);
  await bill(trip, USER, 2400, 'Boat tour', [[USER, 600], [ann, 600], [bo, 600], [cee, 600, 'paid']], 600);
  await bill(trip, cee, 900, 'Taxi to the pier', [[cee, 300], [USER, 300], [ann, 300, 'paid']], 300);
  await bill(office, ann, 450, 'Lunch', [[ann, 150], [USER, 150, 'slip'], [cee, 150, 'paid']], 120);

  // People: Ann owes you for concert tickets (migration 035; skipped before it).
  await api('POST', `/ious/${USER}`, { person_name: 'Ann', direction: 'they_owe_me', amount: 1250, note: 'Concert tickets' }).then(() => bump('ious'), () => {});
  // A shared bill with Pay links (bill.html?id=&p=).
  const shared = await api('POST', `/bills/${USER}`, { title: 'Dinner at Somtam', total_amount: 960, split_type: 'equal', participants: [{ display_name: 'QA User' }, { display_name: 'Ann' }, { display_name: 'Bo' }] }).catch(() => null);
  if (shared && shared.bill) {
    bump('shared bills');
    const listed = (await api('GET', `/bills/${USER}`)).bills.find((x) => x.id === shared.bill.id) || {};
    const ann = (listed.shared_bill_participants || []).find((x) => x.display_name === 'Ann');
    if (ann) console.log(`  Pay page: http://localhost:3100/liff/bill.html?id=${shared.bill.id}&p=${ann.id}`);
  }

  return counts;
}

// A second QA user in their first week (3 entries over 2 days, one account,
// no budgets) so Home shows the Get set up card.
async function seedNewUser(user) {
  await api('POST', '/users', { line_user_id: user, display_name: 'QA New' });
  const expense = (await api('GET', `/categories/${user}?type=expense`)).categories;
  const food = expense.find((c) => c.name === 'Food') || expense[0];
  const cash = (await api('POST', `/accounts/${user}`, { account_name: 'Cash', account_type: 'cash', balance: 1000 })).account;
  const yesterday = new Date(Date.now() - 86400000).toISOString();
  for (const [amount, description, date] of [[60, 'Coffee', yesterday], [120, 'Lunch', yesterday], [85, 'Noodles', new Date(Date.now() - 60000).toISOString()]]) {
    await api('POST', `/transactions/${user}`, { channel: 'liff', type: 'expense', amount, description, category_id: food.id, transaction_date: date, from_account_id: cash.id });
  }
}

(async () => {
  try {
    await ensureServer();
    if (RESET) {
      const ok = await reset();
      process.exitCode = ok ? 0 : 1;
      return;
    }
    const counts = await seedUser();
    await seedNewUser(`${USER}_new`);
    console.log(`Seeded ${USER}:`);
    for (const [k, v] of Object.entries(counts)) console.log(`  ${k}: ${v}`);
    console.log('  emergency fund: ฿90,000 on QA Savings');
    console.log(`Open: http://localhost:3100/liff/?devuser=${USER} (npm run qa:serve)`);
    console.log(`First-week user (Get set up): ?devuser=${USER}_new`);
  } catch (error) {
    console.error(`qa-seed failed: ${error.message}`);
    console.error(`Run "npm run qa:reset${USER === 'test_qa' ? '' : ` -- --user ${USER}`}" to clean up a half-seeded user.`);
    process.exitCode = 1;
  } finally {
    stopServer();
  }
})();
