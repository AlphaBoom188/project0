// New bill from the app (liff-app/groupbill.js): Split a bill offers "In a
// LINE group" and "Send to friends in a chat"; the form needs a title and a
// total; with no shared group, "Choose a group" shows "Add Muek to a group";
// with a group (seeded, LINE stubbed on the server side is not needed: the
// test intercepts the two group endpoints) it posts and toasts; the chat mode
// shows the exact card and explains that sending works inside LINE.
const { BASE, OUTPUT } = require('../lib');
const { chromium } = require('playwright-core');

require('fs').mkdirSync(OUTPUT, { recursive: true });
const U = `test_nb_${Date.now().toString(36)}`;
let failures = 0;
const assert = (c, l) => { console.log(`${c ? 'PASS' : 'FAIL'}: ${l}`); if (!c) failures += 1; };
const del = () => fetch(`${BASE}/api/users/${U}`, { method: 'DELETE', headers: { 'Content-Type': 'application/json' }, body: JSON.stringify({ confirm: 'DELETE' }) }).catch(() => {});

(async () => {
  await fetch(`${BASE}/api/users`, { method: 'POST', headers: { 'Content-Type': 'application/json' }, body: JSON.stringify({ line_user_id: U, display_name: 'Nok Test' }) });
  const browser = await chromium.launch({ channel: 'chrome' });
  const page = await (await browser.newContext({ viewport: { width: 390, height: 844 }, isMobile: true, hasTouch: true })).newPage();
  const errors = [];
  page.on('pageerror', (e) => errors.push(e.message));
  await page.route('https://static.line-scdn.net/**', (route) => route.fulfill({ contentType: 'application/javascript', body: `window.liff = { init: async () => {}, isLoggedIn: () => true, login() {}, openWindow() {}, isApiAvailable: () => false, getIDToken: () => null,
    getProfile: async () => ({ userId: '${U}', displayName: 'Nok Test', pictureUrl: '' }) };` }));
  let groups = [];
  let posted = null;
  await page.route(/\/api\/groups\/[^/]+\/postable$/, (route) => route.fulfill({ contentType: 'application/json', body: JSON.stringify({ success: true, groups }) }));
  await page.route(/\/api\/groups\/[^/]+\/C[0-9a-f]+\/bills$/, (route) => { posted = route.request().postDataJSON(); route.fulfill({ status: 201, contentType: 'application/json', body: JSON.stringify({ success: true, posted: true, bill: { id: 'x' } }) }); });
  await page.goto(`${BASE}/liff/`);
  await page.waitForSelector('#app:not([hidden])', { timeout: 20000 });

  await page.click('#add-bill-button');
  const opts = await page.$$eval('#action-sheet-list .row-title', (n) => n.map((x) => x.textContent));
  assert(opts[0] === 'In a LINE group' && opts[1] === 'Send to friends in a chat', `Split offers the group and chat first (got ${opts})`);
  await page.click('#action-sheet-list .row:first-child');
  await page.waitForSelector('#newbill-modal:not([hidden])');
  assert(await page.isDisabled('#gb-next') && (await page.textContent('#gb-next')) === 'Choose a group', 'the button waits for a title and a total');
  await page.fill('#gb-title', 'Dinner');
  await page.fill('#gb-total', '600');
  assert(!(await page.isDisabled('#gb-next')), 'title + total: ready');
  assert(/PromptPay|No PromptPay/.test(await page.textContent('#gb-paid-to')), 'Paid to shows PromptPay (or asks for it)');

  // No shared group: Add Muek to a group.
  await page.click('#gb-next');
  await page.waitForSelector('#addmuek-modal:not([hidden])', { timeout: 10000 });
  assert((await page.$$('#addmuek-modal .gb-steps li')).length === 3, 'no group: three steps to add Muek');
  groups = [{ group_id: 'C0123456789abcdef0123456789abcdef', name: 'Office', member_count: 6, members: [] }];
  await page.click('#addmuek-done');
  await page.waitForSelector('#whichgroup-modal:not([hidden]) [data-gb-group]', { timeout: 10000 });
  assert((await page.textContent('#gb-group-list')).includes('Office'), '"I\'ve added Muek" refreshes: the group is listed');
  await page.click('[data-gb-group]');
  await page.waitForFunction(() => (document.querySelector('#toast .toast-title')?.textContent || '').startsWith('Posted in'), null, { timeout: 10000 }).catch(() => {});
  assert(posted && posted.description === 'Dinner' && posted.amount === 600 && posted.split === 'equal' && posted.include_me === true && /^\d{4}-\d{2}-\d{2}$/.test(posted.due_date), `posts the bill (got ${JSON.stringify(posted)})`);
  assert((await page.textContent('#toast .toast-title')) === 'Posted in Office', 'toast: Posted in Office');

  // In a chat: the stepper, the preview, and the outside-LINE notice.
  await page.click('#add-bill-button');
  await page.click('#action-sheet-list .row:nth-child(2)');
  await page.fill('#gb-title', 'Lunch');
  await page.fill('#gb-total', '900');
  await page.click('#gb-plus');
  assert((await page.textContent('#gb-people')) === '3' && (await page.textContent('#gb-each')).startsWith('฿300 each'), 'stepper: 3 people, ฿300 each');
  await page.click('#gb-next');
  await page.waitForSelector('#checksend-modal:not([hidden])');
  await page.fill('#gb-note', 'Thanks for lunch');
  const preview = await page.textContent('#gb-preview');
  assert(preview.includes('Lunch · ฿300') && preview.includes('Thanks for lunch') && preview.includes('Pay ฿300'), `the preview is the card friends get (got ${preview})`);
  await page.click('#gb-send');
  assert(/inside LINE/.test(await page.textContent('#gb-send-error')), 'outside LINE: sending explains it works inside LINE');
  await page.screenshot({ path: `${OUTPUT}/new_bill_check.png` });

  assert(errors.length === 0, `no page JS errors (got ${JSON.stringify(errors)})`);
  await browser.close();
  await del();
  process.exit(failures ? 1 : 0);
})().catch(async (e) => { console.error(e.message.split('\n')[0]); await del(); process.exit(1); });
