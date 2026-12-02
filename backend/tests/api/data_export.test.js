// "Download my data": signed link -> a zip of CSVs with only this user's rows,
// no secrets or storage paths; wrong kind / expired link refused.
const { BASE } = require('../lib');
const zlib = require('zlib');
const { createClient } = require('@supabase/supabase-js');

const db = createClient(process.env.SUPABASE_URL, process.env.SUPABASE_SERVICE_ROLE_KEY);
const U = `test_dx_${Date.now().toString(36)}`;
const OTHER = `test_dxo_${Date.now().toString(36)}`;
let failures = 0;
// X-Forwarded-For makes the server treat the request as coming through the
// tunnel, so the local test_ bypass is off and the signed link is what counts.
const viaTunnel = (url) => fetch(url, { headers: { 'X-Forwarded-For': '203.0.113.9' } });
const assert = (c, l) => { console.log(`${c ? 'PASS' : 'FAIL'}: ${l}`); if (!c) failures += 1; };
const api = async (path, method = 'GET', body) => {
  const res = await fetch(`${BASE}/api${path}`, { method, headers: { 'Content-Type': 'application/json' }, body: body ? JSON.stringify(body) : undefined });
  return { status: res.status, body: await res.json().catch(() => ({})) };
};
// Reads a zip's central directory -> { name: text }
function unzip(buf) {
  const end = buf.lastIndexOf(Buffer.from([0x50, 0x4b, 0x05, 0x06]));
  const count = buf.readUInt16LE(end + 10);
  let p = buf.readUInt32LE(end + 16);
  const out = {};
  for (let i = 0; i < count; i += 1) {
    const method = buf.readUInt16LE(p + 10); const crc = buf.readUInt32LE(p + 16); const size = buf.readUInt32LE(p + 20);
    const nameLen = buf.readUInt16LE(p + 28); const extra = buf.readUInt16LE(p + 30); const comment = buf.readUInt16LE(p + 32);
    const local = buf.readUInt32LE(p + 42); const name = buf.slice(p + 46, p + 46 + nameLen).toString();
    const start = local + 30 + buf.readUInt16LE(local + 26) + buf.readUInt16LE(local + 28);
    const data = method === 8 ? zlib.inflateRawSync(buf.slice(start, start + size)) : buf.slice(start, start + size);
    out[name] = { text: data.toString('utf8'), crcOk: zlib.crc32(data) === crc };
    p += 46 + nameLen + extra + comment;
  }
  return out;
}

(async () => {
  try {
    for (const id of [U, OTHER]) await api('/users', 'POST', { line_user_id: id, display_name: id === U ? 'Data Export' : 'Other' });
    const cats = (await api(`/categories/${U}`)).body.categories;
    const food = cats.find((c) => c.type === 'expense');
    await api(`/transactions/${U}`, 'POST', { category_id: food.id, amount: 123.45, type: 'expense', description: '=HYPERLINK("x") ข้าวมันไก่', transaction_date: new Date().toISOString() });
    const otherFood = (await api(`/categories/${OTHER}`)).body.categories.find((c) => c.type === 'expense');
    await api(`/transactions/${OTHER}`, 'POST', { category_id: otherFood.id, amount: 999.99, type: 'expense', description: 'other person', transaction_date: new Date().toISOString() });
    await api(`/notes/${U}`, 'POST', { body: 'export note' });
    await db.from('users').update({ gcal_refresh_token: 'enc:SECRET-SHOULD-NOT-LEAK' }).eq('line_user_id', U);

    const link = await api(`/users/${U}/data-export-link`, 'POST');
    assert(link.status === 200 && /^\/api\/users\/test_dx_[^/]+\/data-export\?.*kind=data/.test(link.body.url), `export-link returns a signed URL (got ${link.status})`);
    // Downloaded like the phone's browser does: no Authorization, from a non-test path is not needed here (loopback test bypass still requires a valid sig when one is given).
    const res = await viaTunnel(`${BASE}${link.body.url}`);
    const buf = Buffer.from(await res.arrayBuffer());
    assert(res.status === 200 && res.headers.get('content-type') === 'application/zip' && /attachment; filename="muek-data-\d{4}-\d{2}-\d{2}\.zip"/.test(res.headers.get('content-disposition')), 'GET returns a zip download');
    assert(res.headers.get('cache-control') === 'no-store', 'not cached');
    const files = unzip(buf);
    const names = Object.keys(files).map((n) => n.split('/').pop());
    for (const f of ['README.txt', 'profile.csv', 'entries.csv', 'categories_and_budgets.csv', 'tasks_reminders_todos.csv', 'notes.csv', 'tax_incomes.csv', 'investments_holdings.csv']) assert(names.includes(f), `zip has ${f}`);
    assert(Object.values(files).every((f) => f.crcOk), 'every file passes its CRC check');
    const all = Object.values(files).map((f) => f.text).join('\n');
    const entries = Object.entries(files).find(([n]) => n.endsWith('entries.csv'))[1].text;
    assert(entries.startsWith('﻿') && entries.includes('123.45') && entries.includes('ข้าวมันไก่'), 'entries.csv has the entry, Thai intact, with a BOM');
    assert(entries.includes(`"'=HYPERLINK(""x"") ข้าวมันไก่"`), 'formula-looking text is neutralised');
    assert(!all.includes('999.99') && !all.includes('other person') && !all.includes(OTHER), "no other user's rows");
    assert(!all.includes('SECRET-SHOULD-NOT-LEAK') && !/gcal_refresh_token|thumbnail_url/.test(all), 'no Google token or storage paths');
    assert(Object.entries(files).find(([n]) => n.endsWith('notes.csv'))[1].text.includes('export note'), 'notes.csv has the note');
    assert(/entries\.csv: 1 row\b/.test(files[Object.keys(files).find((n) => n.endsWith('README.txt'))].text), 'README lists row counts');

    const bad = await viaTunnel(`${BASE}${link.body.url.replace('kind=data', 'kind=tax')}`);
    assert(bad.status === 401, `a tampered link is refused (got ${bad.status})`);
    const txLink = (await api(`/transactions/${U}/export-link`, 'POST', { query: 'type=expense' })).body.query;
    assert((await fetch(`${BASE}/api/users/${U}/data-export?${txLink}`)).status === 401, 'a transactions export link does not open the data export');
    assert((await viaTunnel(`${BASE}/api/users/${U}/data-export`)).status === 401, 'without a link or sign-in: refused');
    const otherUrl = link.body.url.replace(U, OTHER);
    assert((await viaTunnel(`${BASE}${otherUrl}`)).status === 401, "the link doesn't work for another user");
  } catch (e) {
    assert(false, `threw: ${e.message}`);
  } finally {
    for (const id of [U, OTHER]) await require('../../services/accountErase').eraseAccount(id).catch(() => {});
  }
  process.exit(failures ? 1 : 0);
})();
