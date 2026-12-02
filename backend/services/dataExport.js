// "Download my data" (PDPA right of access): every row this user owns, one CSV
// per table, in a zip. Built on request and streamed back, never stored.
// Secrets (the encrypted Google Calendar token) and private storage paths are
// left out; photos and documents are not included (README says so).
const zlib = require('zlib');
const supabase = require('../config/supabase');
const { toCsvField } = require('./csvExport');

// [file name, table, user column]
const TABLES = [
  ['entries.csv', 'transactions', 'line_user_id'],
  ['categories_and_budgets.csv', 'categories', 'line_user_id'],
  ['accounts.csv', 'accounts', 'line_user_id'],
  ['recurring.csv', 'recurring_transactions', 'line_user_id'],
  ['event_budgets.csv', 'budget_events', 'line_user_id'],
  ['allocations.csv', 'allocations', 'line_user_id'],
  ['allocation_templates.csv', 'allocation_templates', 'line_user_id'],
  ['savings_goals.csv', 'savings_goals', 'line_user_id'],
  ['tasks_reminders_todos.csv', 'reminders', 'line_user_id'],
  ['notes.csv', 'notes', 'line_user_id'],
  ['tax_profiles_and_deductions.csv', 'tax_profiles', 'line_user_id'],
  ['tax_incomes.csv', 'tax_incomes', 'line_user_id'],
  ['tax_documents.csv', 'tax_documents', 'line_user_id'],
  ['investments_holdings.csv', 'asset_holdings', 'line_user_id'],
  ['investments_lots.csv', 'asset_lots', 'line_user_id'],
  ['investments_goal.csv', 'investment_goals', 'line_user_id'],
  ['shared_bills.csv', 'shared_bills', 'line_user_id'],
  ['group_bills_you_collected.csv', 'group_expenses', 'payer_line_user_id'],
  ['group_bill_shares_you_owe.csv', 'group_expense_shares', 'line_user_id'],
  ['people_iou.csv', 'ious', 'line_user_id'],
];
const DROP = /token|secret|_path$|thumbnail_url/i;
const PAGE = 1000;

async function rowsOf(table, column, lineUserId) {
  const out = [];
  for (let from = 0; ; from += PAGE) {
    const { data, error } = await supabase.from(table).select('*').eq(column, lineUserId).range(from, from + PAGE - 1);
    if (error) return out.length ? out : null; // table not there yet (optional migration): skip the file
    out.push(...data);
    if (data.length < PAGE) return out;
  }
}

function toCsv(rows) {
  const keys = [...new Set(rows.flatMap((r) => Object.keys(r)))].filter((k) => !DROP.test(k));
  const cell = (v) => toCsvField(v !== null && typeof v === 'object' ? JSON.stringify(v) : v);
  // UTF-8 BOM so Excel opens Thai text correctly, like the entries export.
  return `﻿${[keys.map(cell).join(','), ...rows.map((r) => keys.map((k) => cell(r[k])).join(','))].join('\r\n')}\r\n`;
}

// Minimal zip writer (deflate, no zip64: fine below 4 GB / 65k files).
function zip(files, date = new Date()) {
  const dosTime = (date.getHours() << 11) | (date.getMinutes() << 5) | (date.getSeconds() >> 1);
  const dosDate = ((date.getFullYear() - 1980) << 9) | ((date.getMonth() + 1) << 5) | date.getDate();
  const locals = [];
  const centrals = [];
  let offset = 0;
  for (const { name, data } of files) {
    const raw = Buffer.from(data, 'utf8');
    const packed = zlib.deflateRawSync(raw);
    const nameBuf = Buffer.from(name, 'utf8');
    const crc = zlib.crc32(raw);
    const head = Buffer.alloc(30);
    head.writeUInt32LE(0x04034b50, 0); head.writeUInt16LE(20, 4); head.writeUInt16LE(0x0800, 6); head.writeUInt16LE(8, 8);
    head.writeUInt16LE(dosTime, 10); head.writeUInt16LE(dosDate, 12); head.writeUInt32LE(crc, 14);
    head.writeUInt32LE(packed.length, 18); head.writeUInt32LE(raw.length, 22); head.writeUInt16LE(nameBuf.length, 26);
    locals.push(head, nameBuf, packed);
    const cen = Buffer.alloc(46);
    cen.writeUInt32LE(0x02014b50, 0); cen.writeUInt16LE(20, 4); cen.writeUInt16LE(20, 6); cen.writeUInt16LE(0x0800, 8); cen.writeUInt16LE(8, 10);
    cen.writeUInt16LE(dosTime, 12); cen.writeUInt16LE(dosDate, 14); cen.writeUInt32LE(crc, 16);
    cen.writeUInt32LE(packed.length, 20); cen.writeUInt32LE(raw.length, 24); cen.writeUInt16LE(nameBuf.length, 28);
    cen.writeUInt32LE(offset, 42);
    centrals.push(cen, nameBuf);
    offset += head.length + nameBuf.length + packed.length;
  }
  const central = Buffer.concat(centrals);
  const end = Buffer.alloc(22);
  end.writeUInt32LE(0x06054b50, 0); end.writeUInt16LE(files.length, 8); end.writeUInt16LE(files.length, 10);
  end.writeUInt32LE(central.length, 12); end.writeUInt32LE(offset, 16);
  return Buffer.concat([...locals, central, end]);
}

function readme(counts, now) {
  return [
    'Muek: your data',
    `Made ${now.toISOString()} (times in the files are UTC).`,
    '',
    'One CSV file per kind of data, opened with Excel, Numbers or Google Sheets.',
    'Rows you own only. Amounts are in Thai baht unless a currency column says otherwise.',
    'Not included: receipt and slip photos and tax document images (see them in the app),',
    'and your Google Calendar sign-in key.',
    '',
    'Files:',
    ...counts.map(([name, n]) => `  ${name}: ${n} row${n === 1 ? '' : 's'}`),
    '',
  ].join('\r\n');
}

// -> { buffer, filename, counts }
async function buildDataExport(lineUserId, now = new Date()) {
  const [profile, ...tables] = await Promise.all([
    rowsOf('users', 'line_user_id', lineUserId),
    ...TABLES.map(([, table, column]) => rowsOf(table, column, lineUserId)),
  ]);
  const files = [];
  const counts = [];
  if (profile) { files.push({ name: 'profile.csv', data: toCsv(profile) }); counts.push(['profile.csv', profile.length]); }
  TABLES.forEach(([name], i) => {
    if (!tables[i]) return;
    files.push({ name, data: toCsv(tables[i]) });
    counts.push([name, tables[i].length]);
  });
  files.unshift({ name: 'README.txt', data: readme(counts, now) });
  const ymd = now.toISOString().slice(0, 10);
  return { buffer: zip(files.map((f) => ({ ...f, name: `muek-data-${ymd}/${f.name}` })), now), filename: `muek-data-${ymd}.zip`, counts };
}

module.exports = { buildDataExport, zip, toCsv, TABLES };
