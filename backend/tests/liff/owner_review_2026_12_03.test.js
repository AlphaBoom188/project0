// Owner review of the final design pass (2026-12-03): Quick add "More details",
// the monthly report's previous-month arrow, History filters as removable
// chips, Budgets' Expense | Income switch above Categories, the Invest/Tax
// header icon buttons, short summary-bar copy, the account edit sheet (card
// limit, due day), one notification switch per type, and Home group rows
// that name who owes.
const { BASE, OUTPUT, openTab } = require('../lib');
const { chromium } = require('playwright-core');
const { createClient } = require('@supabase/supabase-js');
const crypto = require('crypto');

require('fs').mkdirSync(OUTPUT, { recursive: true });
const db = createClient(process.env.SUPABASE_URL, process.env.SUPABASE_SERVICE_ROLE_KEY);
let failures = 0;
const assert = (c, l) => { console.log(`${c ? 'PASS' : 'FAIL'}: ${l}`); if (!c) failures += 1; };
const stamp = Date.now().toString(36);
const U = `test_review_${stamp}`;
const ANN = `test_review_ann_${stamp}`;
const BO = `test_review_bo_${stamp}`;
const G = `C${crypto.randomBytes(16).toString('hex')}`;
const api = (method, p, body) => fetch(`${BASE}/api${p}`, { method, headers: { 'Content-Type': 'application/json' }, ...(body ? { body: JSON.stringify(body) } : {}) }).then((r) => r.json());

(async () => {
  await api('POST', '/users', { line_user_id: U, display_name: 'Review' });
  const cats = (await api('GET', `/categories/${U}?type=expense`)).categories;
  const food = cats.find((c) => c.name === 'Food');
  await api('PUT', `/categories/${U}/${food.id}`, { budget_amount: 3000, budget_period: 'monthly' });
  await api('POST', `/transactions/${U}`, { channel: 'liff', type: 'expense', amount: 250, description: 'Lunch', category_id: food.id });
  const bkk = new Date(Date.now() + 7 * 3600000);
  const monday = new Date(Date.UTC(bkk.getUTCFullYear(), bkk.getUTCMonth(), bkk.getUTCDate() - ((bkk.getUTCDay() + 6) % 7), 3)); // 10:00 Bangkok
  await api('POST', `/reminders/${U}`, { title: 'Weekday standup', remind_at: monday.toISOString(), repeat: 'weekdays' });
  const acct = (await api('POST', `/accounts/${U}`, { account_name: 'Review Card', account_type: 'credit_card', balance: -1000 })).account;
  // A group where Ann and Bo owe the user on one bill.
  await db.from('users').insert([{ line_user_id: ANN, display_name: 'Ann' }, { line_user_id: BO, display_name: 'Bo' }]);
  await db.from('line_groups').insert({ group_id: G, source_type: 'group', name: 'Review trip' });
  await db.from('line_group_members').insert([U, ANN, BO].map((id) => ({ group_id: G, line_user_id: id, display_name: { [ANN]: 'Ann', [BO]: 'Bo' }[id] || 'Review' })));
  const { data: bill } = await db.from('group_expenses').insert({ group_id: G, kind: 'expense', payer_line_user_id: U, amount: 900, description: 'Boat', status: 'open' }).select('id').single();
  await db.from('group_expense_shares').insert([{ expense_id: bill.id, line_user_id: U, share: 300, paid_at: new Date().toISOString(), paid_method: 'owner' }, { expense_id: bill.id, line_user_id: ANN, share: 300 }, { expense_id: bill.id, line_user_id: BO, share: 300 }]);

  const browser = await chromium.launch({ channel: 'chrome' });
  try {
    const page = await (await browser.newContext({ viewport: { width: 390, height: 844 }, isMobile: true, hasTouch: true, timezoneId: 'Asia/Bangkok' })).newPage();
    const errors = [];
    page.on('pageerror', (e) => errors.push(e.message));
    await page.route('https://static.line-scdn.net/**', (route) => route.fulfill({ contentType: 'application/javascript', body: `window.liff = { init: async () => {}, isLoggedIn: () => true, login() {}, openWindow() {}, isApiAvailable: () => false,
      getProfile: async () => ({ userId: '${U}', displayName: 'Review', pictureUrl: '' }) };` }));
    await page.goto(`${BASE}/liff/`);
    await page.waitForSelector('#app:not([hidden])', { timeout: 15000 });

    // Home: group row names who owes.
    await page.waitForSelector('#home-groups:not([hidden]) .group-row', { timeout: 15000 });
    const sub = await page.textContent('#home-groups .group-row .home-row-sub');
    assert(sub === 'Ann and Bo owe you · 0 of 2 paid', `group row names who owes (got "${sub}")`);

    // Quick add -> More details carries what was read into the full form.
    await page.evaluate(() => openQuickAdd('expense'));
    await page.fill('#quick-add-text', 'taxi 120');
    await page.waitForFunction(() => qa.parsed && qa.parsed.amount === 120, null, { timeout: 10000 });
    await page.click('#quick-add-more');
    await page.waitForSelector('#add-expense-modal:not([hidden])');
    await page.waitForFunction(() => document.getElementById('field-amount').value === '120', null, { timeout: 5000 }).catch(() => {});
    assert(await page.isHidden('#quick-add-modal') && await page.inputValue('#field-amount') === '120' && await page.inputValue('#field-description') === 'taxi', 'More details opens the full form with the amount and description');
    await page.evaluate(() => { document.getElementById('add-expense-modal').hidden = true; });

    // Monthly report: previous-month arrow; forward appears after going back.
    await page.evaluate(() => openReport(-1));
    await page.waitForSelector('#report-modal:not([hidden]) #report-prev');
    assert(await page.isVisible('#report-prev') && await page.evaluate(() => getComputedStyle(document.getElementById('report-next')).visibility) === 'hidden', 'report: previous arrow shown, no next on last month');
    await page.click('#report-prev');
    await page.waitForFunction(() => document.getElementById('report-nav-label').textContent === '2 months ago');
    assert(await page.evaluate(() => getComputedStyle(document.getElementById('report-next')).visibility) !== 'hidden', 'report: next arrow after going back');
    await page.evaluate(() => { document.getElementById('report-modal').hidden = true; });

    // History: filters behind the search button show as removable chips.
    await openTab(page, 'transactions');
    await page.waitForTimeout(1500);
    assert(await page.isHidden('#txn-active-filters'), 'no chips without filters');
    await page.evaluate(() => { el.txnSearch.value = 'Lunch'; setTxnRange('3months'); });
    await page.waitForSelector('#txn-active-filters:not([hidden]) [data-clear="range"]');
    const chips = await page.$$eval('#txn-active-filters [data-clear]', (b) => b.map((x) => x.textContent.trim()));
    assert(chips.join('|') === '“Lunch”|Last 3 months', `search and period chips (got ${chips.join('|')})`);
    await page.click('#txn-active-filters [data-clear="range"]');
    await page.waitForFunction(() => document.querySelectorAll('#txn-active-filters [data-clear]').length === 1);
    await page.click('#txn-active-filters [data-clear="q"]');
    await page.waitForSelector('#txn-active-filters', { state: 'hidden' });
    assert(await page.inputValue('#txn-search') === '', 'removing chips clears the filters');

    // Budgets: the switch sits under the hero, above Categories; short bar copy.
    await openTab(page, 'budgets');
    const order = await page.evaluate(() => {
      const seg = document.querySelector('#tab-budgets .cat-type-seg');
      const head = [...document.querySelectorAll('#tab-budgets .section-head')].find((h) => h.textContent.includes('Categories'));
      const hero = document.getElementById('budget-hero');
      return Boolean(hero.compareDocumentPosition(seg) & Node.DOCUMENT_POSITION_FOLLOWING) && Boolean(seg.compareDocumentPosition(head) & Node.DOCUMENT_POSITION_FOLLOWING);
    });
    assert(order, 'Expense | Income switch is between the hero and Categories');

    // Invest / Tax headers: two icon buttons, the current one selected.
    await openTab(page, 'networth');
    assert(await page.getAttribute('#tab-networth .fin-seg [aria-label="Invest"]', 'aria-selected') === 'true' && await page.isVisible('#tab-networth .fin-seg [data-switch-to="tax"]'), 'Invest header: chart selected, document goes to Tax');
    await page.click('#tab-networth .fin-seg [data-switch-to="tax"]');
    await page.waitForSelector('#tab-tax:not([hidden])');
    assert(await page.getAttribute('#tab-tax .fin-seg [aria-label="Tax"]', 'aria-selected') === 'true', 'Tax header: document selected');
    const swap = await page.$$('#tab-networth .head-capsule .view-switch, #tab-tax .head-capsule .view-switch');
    assert(swap.length === 0, 'no swap arrows left in the Wealth headers');

    // History summary bar: copy fits without an ellipsis.
    await openTab(page, 'transactions');
    await page.waitForSelector('#summary-dock:not([hidden])', { timeout: 10000 }).catch(() => {});
    const fits = await page.evaluate(() => [...document.querySelectorAll('#summary-dock .summary-dock-value, #summary-dock .summary-dock-sub')].filter((n) => !n.hidden && n.offsetParent).every((n) => n.scrollWidth <= n.clientWidth + 1));
    assert(fits, 'summary bar text is not cut off');

    // Account: edit a card (name, last 4, limit, due day).
    await openTab(page, 'settings');
    await page.evaluate(() => (typeof openAcctPage === 'function' ? openAcctPage() : renderAcctPage()));
    await page.waitForSelector(`[data-acct-edit="${acct.id}"]`, { state: 'attached', timeout: 10000 });
    await page.evaluate((id) => document.querySelector(`[data-acct-edit="${id}"]`).click(), acct.id);
    await page.waitForSelector('#account-modal:not([hidden])');
    assert(await page.textContent('#account-modal-title') === 'Edit account' && await page.isVisible('#account-card-fields') && await page.inputValue('#account-field-balance') === '1000' && await page.isVisible('#account-remove'), 'edit sheet: card fields, amount owed, Remove');
    await page.fill('#account-field-last4', '4417');
    await page.fill('#account-field-limit', '60000');
    await page.fill('#account-field-due', '22');
    const [res] = await Promise.all([page.waitForResponse((r) => r.url().includes(`/accounts/${U}/${acct.id}`) && r.request().method() === 'PUT'), page.click('#account-save')]);
    await page.waitForSelector('#account-modal', { state: 'hidden', timeout: 10000 }).catch(() => {});
    const saved = (await db.from('accounts').select('*').eq('id', acct.id).single()).data;
    if (res.status() === 200) {
      assert(Number(saved.credit_limit) === 60000 && saved.due_day === 22 && saved.account_number_masked === '•••4417' && Number(saved.balance) === -1000, 'card limit, due day and last 4 saved; balance stays owed');
    } else {
      const toast = await page.textContent('#toast');
      assert(res.status() === 503 && saved.account_number_masked === '•••4417' && /due day can be saved after/.test(toast), `before migration 036 the rest saves and the toast says the card details wait (got ${res.status()} "${toast}")`);
    }

    // Second review: switches are Ember when on (green is money in only).
    const on = await page.evaluate(() => { const box = document.querySelector('[data-notify="budget"]'); const probe = document.createElement('span'); probe.style.color = 'var(--brand)'; document.body.appendChild(probe); const brand = getComputedStyle(probe).color; probe.remove(); return [box.checked, getComputedStyle(box).backgroundColor, brand]; });
    assert(on[0] && on[1] === on[2], `a switch that is on uses Ember (got ${on[1]} vs ${on[2]})`);

    // The Notifications page (Account › Notifications) is titled for itself (owner 2026-12-04).
    await page.evaluate(() => openSettingsPage('notif'));
    assert(await page.textContent('#settings-title') === 'Notifications' && await page.textContent('#settings-sub') === 'LINE messages from Muek', 'the Notifications page is titled Notifications');

    // Notifications: one switch per type, board order.
    await openTab(page, 'settings');
    const types = await page.$$eval('[data-notify]', (a) => a.map((x) => x.dataset.notify));
    assert(types.join() === 'budget,bills,digest,report,nudges' && await page.isVisible('#setting-morning-briefing'), `switches for every type (got ${types.join()})`);
    const [pr] = await Promise.all([page.waitForResponse((r) => r.url().includes('/preferences')), page.click('[data-notify="digest"]', { force: true })]);
    if (pr.status() === 200) {
      const off = (await db.from('users').select('notify_off').eq('line_user_id', U).single()).data.notify_off;
      assert(JSON.stringify(off) === '["digest"]' && !(await page.isChecked('[data-notify="digest"]')), 'Daily digest off is saved');
    } else {
      assert(pr.status() === 503 && await page.isChecked('[data-notify="digest"]'), 'before migration 036 the switch springs back');
    }
    await page.screenshot({ path: `${OUTPUT}/owner_review_settings.png`, fullPage: true });

    // New account: the name hint follows the type.
    await page.evaluate(() => openAccountModal(null));
    await page.selectOption('#account-field-type', 'credit_card');
    assert(await page.getAttribute('#account-field-name', 'placeholder') === 'KTC card', 'a credit card suggests "KTC card"');
    await page.selectOption('#account-field-type', 'e_wallet');
    assert(await page.getAttribute('#account-field-name', 'placeholder') === 'TrueMoney', 'an e-wallet suggests "TrueMoney"');
    await page.evaluate(() => { document.getElementById('account-modal').hidden = true; });

    // Tasks week view: a weekday repeat started Monday shows on every weekday so far, past days too.
    await openTab(page, 'tasks');
    await page.evaluate(() => { if (typeof tvSetView === 'function') tvSetView('week'); });
    await page.waitForSelector('.tv-block[aria-label^="Weekday standup"]', { state: 'attached', timeout: 15000 });
    const days = await page.$$eval('.tv-block[aria-label^="Weekday standup"]', (b) => b.length);
    const weekdayNow = (new Date(Date.now() + 7 * 3600000).getUTCDay() + 6) % 7; // 0 = Monday
    assert(days === 5, `Mon-Fri all show the stand-up (got ${days}, today is weekday ${weekdayNow + 1})`);
    assert(errors.length === 0, `no page errors (got ${JSON.stringify(errors)})`);
  } finally {
    await browser.close();
    await db.from('line_groups').delete().eq('group_id', G);
    for (const id of [ANN, BO, U]) await api('DELETE', `/users/${id}`, { confirm: 'DELETE' });
  }
  process.exit(failures ? 1 : 0);
})().catch(async (e) => { console.error(e); console.log('FAIL: crashed'); process.exit(1); });
