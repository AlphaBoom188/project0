// Tax tab: Thai personal income tax for tax years 2568 and 2569.
// Loaded after app.js and tasks.js; shares their globals (el, lineUserId,
// apiRequest, cachedGet, escapeHtml, formatMoney, confirmAction, showError,
// setAiStatus, hideAiStatus, showModalError, clearModalError, plainError, SVG, ICONS).
// Backend: /api/tax/:u/:year (migration 021); the numbers come from
// services/tax/taxMath.js, so the app never calculates tax itself.

const TAX_GROUPS = [
  ['family', 'Family'],
  ['insurance', 'Insurance'],
  ['retirement', 'Retirement savings'],
  ['investment', 'Investments'],
  ['other', 'Other'],
  ['measures', 'Government measures'],
  ['donation', 'Donations'],
];
const TAX_GROUP_NOTES = {
  insurance: 'Life and health insurance count up to 100,000 together.',
  retirement: 'Provident fund, GPF, RMF, pension insurance and NSF count up to 500,000 together.',
};
const TAX_MONTHS = ['Jan', 'Feb', 'Mar', 'Apr', 'May', 'Jun', 'Jul', 'Aug', 'Sep', 'Oct', 'Nov', 'Dec'];
const SHORTCUT_LABELS = { salary: 'Salary and bonus', freelance: 'Freelance', biz_27: 'Online selling', biz_9: 'Food and drinks', interest: 'Deposit interest', dividend_th: 'Dividends' };
const SHORTCUT_ICONS = {
  salary: ICONS.work,
  freelance: '<rect width="20" height="14" x="2" y="3" rx="2"/><path d="M8 21h8"/><path d="M12 17v4"/>',
  biz_27: ICONS.order,
  biz_9: '<path d="M17 8h1a4 4 0 1 1 0 8h-1"/><path d="M3 8h14v9a4 4 0 0 1-4 4H7a4 4 0 0 1-4-4Z"/><line x1="6" x2="6" y1="2" y2="4"/><line x1="10" x2="10" y1="2" y2="4"/><line x1="14" x2="14" y1="2" y2="4"/>',
  interest: '<path d="M3 21h18"/><path d="M5 21V10"/><path d="M19 21V10"/><path d="M9 21V10"/><path d="M15 21V10"/><path d="m2 10 10-7 10 7"/>',
  dividend_th: '<polyline points="22 7 13.5 15.5 8.5 10.5 2 17"/><polyline points="16 7 22 7 22 13"/>',
};

const x = {
  years: document.getElementById('tax-years'),
  heroLabel: document.getElementById('tax-hero-label'),
  heroAmount: document.getElementById('tax-hero-amount'),
  heroSub: document.getElementById('tax-hero-sub'),
  heroFiling: document.getElementById('tax-hero-filing'),
  hero: document.getElementById('tax-hero'),
  status: document.getElementById('tax-status'),
  profileSummary: document.getElementById('tax-profile-summary'),
  profileText: document.getElementById('tax-profile-text'),
  addIncome: document.getElementById('tax-add-income'),
  incomes: document.getElementById('tax-incomes'),
  incomesEmpty: document.getElementById('tax-incomes-empty'),
  deductions: document.getElementById('tax-deductions'),
  deductionsTotal: document.getElementById('tax-deductions-total'),
  breakdown: document.getElementById('tax-breakdown'),
  warnings: document.getElementById('tax-warnings'),
  planDays: document.getElementById('tax-plan-days'),
  planReason: document.getElementById('tax-plan-reason'),
  plan: document.getElementById('tax-plan'),
  planCombined: document.getElementById('tax-plan-combined'),
  filingWhen: document.getElementById('tax-filing-when'),
  filingSummary: document.getElementById('tax-filing-summary'),
  remind: document.getElementById('tax-remind'),
  remindList: document.getElementById('tax-remind-list'),
  remindClear: document.getElementById('tax-remind-clear'),
  remindStatus: document.getElementById('tax-remind-status'),
  docsTitle: document.getElementById('tax-docs-title'),
  docs: document.getElementById('tax-docs'),
  steps: document.getElementById('tax-steps'),
  enter: document.getElementById('tax-enter'),
  exportPdf: document.getElementById('tax-export-pdf'),
  exportCsv: document.getElementById('tax-export-csv'),
  exportStatus: document.getElementById('tax-export-status'),
  halfHeader: document.getElementById('tax-half-header'),
  halfWhen: document.getElementById('tax-half-when'),
  half: document.getElementById('tax-half'),
  halfSummary: document.getElementById('tax-half-summary'),
  halfLines: document.getElementById('tax-half-lines'),
  halfTax: document.getElementById('tax-half-tax'),
  halfNote: document.getElementById('tax-half-note'),
  halfPrepaid: document.getElementById('tax-half-prepaid'),
  halfSave: document.getElementById('tax-half-save'),
  halfStatus: document.getElementById('tax-half-status'),
  sgHeader: document.getElementById('tax-sg-header'),
  sgToggle: document.getElementById('tax-sg-toggle'),
  sgStatus: document.getElementById('tax-sg-status'),
  sgList: document.getElementById('tax-suggestions'),
  // profile sheet
  profileModal: document.getElementById('tax-profile-modal'),
  profileForm: document.getElementById('tax-profile-form'),
  marital: document.getElementById('tax-marital'),
  spouseRow: document.getElementById('tax-spouse-row'),
  spouseIncome: document.getElementById('tax-spouse-income'),
  age65: document.getElementById('tax-age65'),
  disabled: document.getElementById('tax-disabled'),
  children: document.getElementById('tax-children'),
  addChild: document.getElementById('tax-add-child'),
  profileError: document.getElementById('tax-profile-error'),
  profileCancel: document.getElementById('tax-profile-cancel'),
  profileSave: document.getElementById('tax-profile-save'),
  // income sheet
  incomeModal: document.getElementById('tax-income-modal'),
  incomeTitle: document.getElementById('tax-income-title'),
  shortcuts: document.getElementById('tax-shortcuts'),
  incomeForm: document.getElementById('tax-income-form'),
  kind: document.getElementById('tax-income-kind'),
  kindHelp: document.getElementById('tax-income-kind-help'),
  amount: document.getElementById('tax-income-amount'),
  withheld: document.getElementById('tax-income-withheld'),
  payer: document.getElementById('tax-income-payer'),
  expenseBlock: document.getElementById('tax-expense-block'),
  expenseMethod: document.getElementById('tax-expense-method'),
  expenseFlat: document.getElementById('tax-expense-flat'),
  actualField: document.getElementById('tax-actual-field'),
  actual: document.getElementById('tax-income-actual'),
  creditField: document.getElementById('tax-credit-field'),
  credit: document.getElementById('tax-income-credit'),
  creditHelp: document.getElementById('tax-credit-help'),
  incomeError: document.getElementById('tax-income-error'),
  scanLabel: document.getElementById('tax-scan-label'),
  scanText: document.getElementById('tax-scan-text'),
  scanInput: document.getElementById('tax-scan-input'),
  scanStatus: document.getElementById('tax-scan-status'),
  alsoRow: document.getElementById('tax-also-row'),
  alsoText: document.getElementById('tax-also-text'),
  also: document.getElementById('tax-also'),
  incomeAttachments: document.getElementById('tax-income-attachments'),
  incomeDocs: document.getElementById('tax-income-docs'),
  incomeAttach: document.getElementById('tax-income-attach'),
  dedDocs: document.getElementById('tax-ded-docs'),
  dedAttach: document.getElementById('tax-ded-attach'),
  attachStatus: document.getElementById('tax-attach-status'),
  incomeCancel: document.getElementById('tax-income-cancel'),
  incomeSave: document.getElementById('tax-income-save'),
  incomeDelete: document.getElementById('tax-income-delete'),
  // deduction sheet
  dedModal: document.getElementById('tax-deduction-modal'),
  dedTitle: document.getElementById('tax-deduction-title'),
  dedHelp: document.getElementById('tax-deduction-help'),
  dedForm: document.getElementById('tax-deduction-form'),
  dedAmountLabel: document.getElementById('tax-deduction-amount-label'),
  dedAmount: document.getElementById('tax-deduction-amount'),
  dedError: document.getElementById('tax-deduction-error'),
  dedCancel: document.getElementById('tax-deduction-cancel'),
  dedSave: document.getElementById('tax-deduction-save'),
  dedRemove: document.getElementById('tax-deduction-remove'),
};

const taxState = {
  year: null, // selected tax year
  rules: {}, // year -> rules from GET (kept across writes)
  data: null, // last state response for the selected year
  seq: 0,
  editingIncome: null,
  method: 'flat',
  deduction: null,
  suggestions: null, // { year, suggestions, dividendsError }
  sgSeq: 0,
  showHidden: false, // also show added and dismissed suggestions
  scanned: null, // { document, extracted } from the last 50 ทวิ scan in the income sheet
};

// Whole baht, with satang only when there are some: ฿500,000 / ฿17,647.06.
const taxBaht = (n) => {
  const v = Number(n) || 0;
  const digits = Number.isInteger(Math.round(v * 100) / 100) ? 0 : 2;
  return `${v < 0 ? '-' : ''}฿${Math.abs(v).toLocaleString('en-US', { minimumFractionDigits: digits, maximumFractionDigits: digits })}`;
};
const thaiDate = (ymd) => { if (!ymd) return null; const [y, m, d] = ymd.split('-').map(Number); return `${d} ${TAX_MONTHS[m - 1]} ${y}`; };
const parseMoney = (s) => (String(s || '').trim() === '' ? null : Number(String(s).replace(/[,\s฿]/g, '')));
const kindOf = (key) => (taxState.rules[taxState.year] || { incomeKinds: [] }).incomeKinds.find((k) => k.key === key);
const taxBase = () => `/tax/${lineUserId}/${taxState.year}`;

// Jan-Apr is filing season for last year; otherwise the current year.
function defaultTaxYear(years) {
  const [y, m] = bangkokYmd().split('-').map(Number);
  const want = y + 543 - (m <= 4 ? 1 : 0);
  return years.includes(want) ? want : Math.max(...years.filter((yr) => yr <= want), Math.min(...years));
}

async function loadTaxTab(year) {
  if (year) taxState.year = year;
  const seq = ++taxState.seq;
  if (!taxState.data) setAiStatus(x.status, 'working', 'Loading…');
  try {
    if (!taxState.year) {
      // First visit: find the years, then pick the one being filed.
      const first = await cachedGet(`/tax/${lineUserId}/2568`);
      taxState.rules[2568] = first.rules;
      taxState.year = defaultTaxYear(first.years);
    }
    const data = await cachedGet(taxBase());
    if (seq !== taxState.seq) return;
    if (data.rules) taxState.rules[data.year] = data.rules;
    taxState.data = data;
    hideAiStatus(x.status);
    renderTax();
    loadTaxSuggestions();
  } catch (error) {
    if (seq !== taxState.seq) return;
    setAiStatus(x.status, 'error', plainError(error));
  }
}

// After a write: the response is the whole state with a fresh result.
function applyTaxState(data) {
  taxState.data = { ...data, rules: taxState.rules[data.year] };
  renderTax();
  if (data.suggestions) {
    taxState.suggestions = { year: data.year, suggestions: data.suggestions, dividendsError: data.dividendsError };
    renderTaxSuggestions();
  } else loadTaxSuggestions(); // statuses and tax effects depend on what changed
}

// ---- Suggestions (Phase 3): found in transactions and the portfolio ----
async function loadTaxSuggestions() {
  const seq = ++taxState.sgSeq;
  const year = taxState.year;
  if (!taxState.suggestions || taxState.suggestions.year !== year) {
    x.sgHeader.hidden = false;
    x.sgList.hidden = true;
    setAiStatus(x.sgStatus, 'working', 'Checking your transactions and investments…');
  }
  try {
    const data = await cachedGet(`${taxBase()}/suggestions`);
    if (seq !== taxState.sgSeq) return;
    taxState.suggestions = data;
    renderTaxSuggestions();
  } catch (error) {
    if (seq !== taxState.sgSeq) return;
    setAiStatus(x.sgStatus, 'error', `Couldn't check your data: ${plainError(error)}`);
  }
}

const SG_CONFIDENCE = { high: 'From your portfolio', medium: 'Likely', low: 'Check first' };

// Planner rows are one line: drop the bracketed detail, and a short name where the rule's is long.
const PLAN_SHORT = { donation_double: 'Donations counted 2x' };
const planLabel = (it) => PLAN_SHORT[it.key] || String(it.label).replace(/\s*\(.*\)\s*$/, '');

function impactText(sg, money = taxBaht) {
  if (sg.impact == null) return '';
  if (Math.abs(sg.impact) < 0.01) return 'No change to your tax';
  return sg.impact < 0 ? `Lowers your tax by ${money(-sg.impact)}` : `Raises your tax by ${money(sg.impact)}`;
}

// Board TaxC finds: Ember spark, "<b>Title ฿x.</b> why, and the tax effect",
// Not now / Add on the right.
function suggestionCard(sg) {
  // Compact cards show whole baht (the exact figure is what Add saves).
  const money = sg.compact ? (n) => taxBaht(Math.round(Number(n) || 0)) : taxBaht;
  const hiddenState = sg.status === 'added' || sg.status === 'dismissed';
  const action = sg.status === 'dismissed'
    ? `<button type="button" class="tax-sg-btn is-primary" data-sg="${sg.id}" data-sg-action="restore">Show again</button>`
    : sg.status === 'added' ? '<span class="tax-sg-added">Added</span>'
      : `<button type="button" class="tax-sg-btn" data-sg="${sg.id}" data-sg-action="dismiss">Not now</button>
         <button type="button" class="tax-sg-btn is-primary" data-sg="${sg.id}" data-sg-action="accept">${sg.status === 'changed' ? `Update to ${money(sg.amount)}` : sg.status === 'entered' ? `Use ${money(sg.amount)}` : 'Add to my tax'}</button>`;
  const status = sg.status === 'changed' ? 'Your data changed since you added this.' : sg.status === 'entered' ? `You entered ${taxBaht(sg.entered)}.` : '';
  const impact = impactText(sg, money);
  // Compact cards (salary) keep two lines: title, amount and the tax effect; the why opens with the sources.
  const why = sg.compact ? [sg.reason, sg.note].filter(Boolean).join(' ') : '';
  const sources = sg.sources && sg.sources.length
    ? `<details class="tax-sg-sources"><summary>Based on ${sg.sources.length}${sg.sources.length === 20 ? '+' : ''} item${sg.sources.length === 1 ? '' : 's'}</summary>${why ? `<p class="tax-sg-why">${escapeHtml(why)}</p>` : ''}<ul>${sg.sources.map((src) => `<li><span>${escapeHtml([src.date, src.description].filter(Boolean).join(' · '))}</span><span>${money(src.amount)}</span></li>`).join('')}</ul></details>`
    : '';
  const body = (sg.compact ? [impact ? `${impact}.` : '', status] : [sg.reason, impact ? `${impact}.` : '', status, sg.note || '']).filter(Boolean).join(' ');
  return `<li class="tax-sg${sg.warning ? ' is-warning' : ''}${hiddenState ? ' is-muted' : ''}" data-sg-card="${sg.id}">
    <p class="tax-sg-text"><span class="tax-sg-spark" aria-hidden="true">${wSvg('spark', 18)}</span><span><strong><span class="tax-sg-title">${escapeHtml(sg.title)}</span> ${money(sg.amount)}.</strong> ${escapeHtml(body)}</span></p>
    ${sources}
    <div class="tax-sg-actions">${action}</div>
  </li>`;
}

function renderTaxSuggestions() {
  const data = taxState.suggestions;
  if (!data || data.year !== taxState.year) return;
  const all = data.suggestions;
  const open = all.filter((sg) => sg.status !== 'added' && sg.status !== 'dismissed');
  const done = all.length - open.length;
  const shown = taxState.showHidden ? all : open;
  x.sgHeader.hidden = all.length === 0 && !data.dividendsError;
  x.sgToggle.hidden = done === 0;
  x.sgToggle.textContent = taxState.showHidden ? 'Hide added and dismissed' : `Show ${done} added or dismissed`;
  x.sgList.hidden = shown.length === 0;
  x.sgList.innerHTML = shown.map(suggestionCard).join('');
  if (data.dividendsError) setAiStatus(x.sgStatus, 'info', data.dividendsError);
  else if (all.length && !open.length) setAiStatus(x.sgStatus, 'done', 'All caught up: everything found in your data is added or dismissed.');
  else hideAiStatus(x.sgStatus);
}

async function handleSuggestionAction(event) {
  const b = event.target.closest('[data-sg-action]');
  if (!b) return;
  const card = b.closest('.tax-sg');
  card.querySelectorAll('button').forEach((btn) => { btn.disabled = true; });
  try {
    applyTaxState(await apiRequest(`${taxBase()}/suggestions/${b.dataset.sg}/${b.dataset.sgAction}`, { method: 'POST' }));
  } catch (error) {
    card.querySelectorAll('button').forEach((btn) => { btn.disabled = false; });
    setAiStatus(x.sgStatus, 'error', plainError(error));
  }
}

// ---- Render (board TaxC: Plan / Income / Deductions / File) ----
let taxView = 'plan';
function setTaxView(view) {
  taxView = view;
  for (const b of document.querySelectorAll('[data-tax-view]')) b.setAttribute('aria-selected', String(b.dataset.taxView === view));
  for (const pane of document.querySelectorAll('[data-tax-pane]')) pane.hidden = pane.dataset.taxPane !== view;
}
const taxFormName = (form) => (form === 'PND91' ? 'PND 91' : 'PND 90');
// "31 Mar 2570" without the year when another date in the same line has it.
const thaiDayMonth = (ymd) => { const t = thaiDate(ymd); return t ? t.replace(/ \d{4}$/, '') : t; };

function renderTax() {
  const d = taxState.data;
  const rules = taxState.rules[d.year];
  document.getElementById('tax-year-label').textContent = String(d.year);
  x.years.innerHTML = d.years.map((y) => `<button type="button" class="segment${y === d.year ? ' active' : ''}" data-year="${y}" role="tab" aria-selected="${y === d.year}">Tax year ${y}</button>`).join('');
  renderHero(d, rules);
  renderProfileSummary(d.profile);
  renderBracket(d.result);
  renderIncomes(d);
  renderDeductions(d, rules);
  renderBreakdown(d.result);
  renderPlan(d.plan);
  renderFiling(d);
  renderHalfYear(d.halfYear);
  const warnings = d.result.warnings;
  x.warnings.hidden = warnings.length === 0;
  x.warnings.innerHTML = warnings.map((w) => `<li>${escapeHtml(w)}</li>`).join('');
}

function renderHero(d, rules) {
  const r = d.result;
  x.hero.dataset.result = r.result;
  if (!d.incomes.length) {
    x.heroLabel.textContent = 'Start your estimate';
    x.heroAmount.textContent = taxBaht(0);
    x.heroSub.textContent = 'Add your income to see what you owe or get back.';
  } else {
    x.heroLabel.textContent = r.result === 'refund' ? 'Refund estimate' : r.result === 'pay' ? 'To pay' : 'Nothing to pay';
    x.heroAmount.textContent = taxBaht(Math.abs(r.balance));
    const parts = [`Tax ${taxBaht(r.taxDue)}`];
    if (r.withheld) parts.push(`withheld ${taxBaht(r.withheld)}`);
    if (r.dividendCredit) parts.push(`dividend credit ${taxBaht(r.dividendCredit)}`);
    if (r.prepaid) parts.push(`paid with PND 94 ${taxBaht(r.prepaid)}`);
    x.heroSub.textContent = parts.join(' · ');
  }
  // The board shows one line under the amount: when to file. The tax and
  // withholding split is in "How it is worked out".
  x.heroSub.hidden = d.incomes.length > 0;
  const f = r.filing;
  const lastDay = f.onlineDeadline || f.paperDeadline;
  const [gy, gm, gd] = bangkokYmd().split('-');
  const todayBE = `${Number(gy) + 543}-${gm}-${gd}`; // deadlines are Buddhist-era dates
  const late = lastDay && todayBE > lastDay;
  const days = d.guide && d.guide.daysLeft != null && d.guide.daysLeft >= 0 ? ` · ${d.guide.daysLeft} day${d.guide.daysLeft === 1 ? '' : 's'} left` : '';
  const by = f.onlineDeadline && f.onlineDeadline !== f.paperDeadline
    ? `File by ${thaiDate(f.paperDeadline)}, or ${thaiDayMonth(f.onlineDeadline)} online`
    : `File by ${thaiDate(f.onlineDeadline || f.paperDeadline)}`;
  x.heroFiling.textContent = !d.incomes.length ? '' : f.mustFile && late
    ? `The ${taxFormName(f.form)} deadline was ${thaiDate(lastDay)}. File as soon as you can: unpaid tax gets a 1.5% monthly surcharge.`
    : f.mustFile
      ? `${by}${days}${r.instalments ? ' · you can pay in 3 instalments' : ''}`
      : `Your income is under ${taxBaht(f.threshold)}, so you don't need to file for ${d.year}${r.result === 'refund' ? ', but filing gets your refund' : ''}.`;
  x.heroFiling.hidden = !x.heroFiling.textContent;
}

// "Your tax bracket": top rate, taxable income, how far into the band.
function renderBracket(r) {
  const card = document.getElementById('tax-bracket');
  const head = document.getElementById('tax-bracket-head');
  const taxable = r.totals.netIncome;
  const bands = r.brackets || [];
  const show = taxable > 0 && bands.length > 0;
  card.hidden = !show;
  head.hidden = !show;
  if (!show) return;
  let i = bands.findIndex((b) => b.to === null || taxable <= b.to);
  if (i < 0) i = bands.length - 1;
  const band = bands[i];
  // The result stops at your band; the next rate up comes from the statutory
  // ladder (unchanged since 2560), only for the label.
  const LADDER = [[150000, 0], [300000, 0.05], [500000, 0.1], [750000, 0.15], [1000000, 0.2], [2000000, 0.25], [5000000, 0.3], [null, 0.35]];
  const li = LADDER.findIndex(([upTo]) => upTo === band.to);
  const next = bands[i + 1] || (li >= 0 && LADDER[li + 1] ? { rate: LADDER[li + 1][1] } : null);
  const floor = band.from || 0;
  const top = band.to;
  const rate = Math.round(band.rate * 100);
  const pct = top ? Math.max(0, Math.min(100, Math.round(((taxable - floor) / (top - floor)) * 100))) : 100;
  const note = rate === 0
    ? `The first ${taxBaht(top || 150000)} of taxable income is tax free.`
    : `Each ฿1,000 you deduct saves ${taxBaht(band.rate * 1000)}.${next ? ` The ${Math.round(next.rate * 100)}% rate starts ${taxBaht(Math.max(0, top - taxable))} higher.` : ''}`;
  card.innerHTML = `<div class="tax-bracket">
    <div class="tax-bracket-top"><span class="tax-bracket-title">Top rate ${rate}%</span><span class="tax-bracket-taxable">Taxable ${taxBaht(taxable)}</span></div>
    <div class="tax-track" role="progressbar" aria-label="Taxable income ${taxBaht(taxable)}, in the ${rate}% bracket" aria-valuenow="${pct}" aria-valuemin="0" aria-valuemax="100"><span style="width:${pct}%"></span></div>
    <div class="tax-bracket-ends"><span>${taxBaht(floor)}</span><span>${top ? `${taxBaht(top)}${next ? ` → ${Math.round(next.rate * 100)}%` : ''}` : 'Top band'}</span></div>
    <p class="tax-bracket-note">${note}</p>
  </div>`;
}

function renderProfileSummary(p) {
  const bits = [{ single: 'Single', married: 'Married', divorced: 'Divorced', widowed: 'Widowed' }[p.maritalStatus] || 'Single'];
  if (p.maritalStatus === 'married') bits.push(p.spouseHasIncome === false ? 'spouse has no income' : 'spouse has income');
  const kids = (p.children || []).length;
  bits.push(kids ? `${kids} child${kids === 1 ? '' : 'ren'}` : 'no children');
  if (p.age65) bits.push('65+');
  if (p.disabled) bits.push('disability');
  x.profileText.textContent = bits.join(' · ');
}

function renderIncomes(d) {
  x.incomes.hidden = d.incomes.length === 0;
  x.incomesEmpty.hidden = d.incomes.length > 0;
  document.getElementById('tax-inc-year').textContent = String(d.year);
  document.getElementById('tax-inc-total').textContent = d.incomes.length ? taxBaht(d.result.totals.gross) : '';
  const lines = d.result.incomes;
  x.incomes.innerHTML = d.incomes.map((inc, i) => {
    const k = kindOf(inc.kind) || { label: inc.kind, type: '' };
    const line = lines.find((l) => l.index === i) || {};
    const meta = [`Withheld ${taxBaht(inc.withheld || 0)}`, inc.payer, line.expenseMethod === 'actual' && line.expense ? `expenses ${taxBaht(line.expense)}` : null].filter(Boolean).join(' · ');
    return `<li class="tax-income-row"><button type="button" class="wealth-row" data-income="${inc.id}">
      <span class="wealth-tile" aria-hidden="true">${escapeHtml(k.type || '')}</span>
      <span class="wealth-row-body"><span class="wealth-row-main"><span class="wealth-row-title">${escapeHtml(k.label)}</span><span class="wealth-row-sub">${escapeHtml(meta)}</span></span>
      <span class="wealth-row-value tax-amount">${taxBaht(inc.amount)}</span></span>
    </button></li>`;
  }).join('');
}

function deductionRow(def, d, last) {
  const r = d.result;
  const row = r.allowances.find((a) => a.key === def.key) || r.donations.find((a) => a.key === def.key);
  const claimed = d.claims[def.key];
  const allowed = row ? row.allowed : 0;
  const limit = r.limits[def.key];
  let meta;
  if (def.input === 'auto') {
    meta = def.key === 'personal' ? (d.claims.personal === false ? 'Not claimed' : 'Everyone gets this') : allowed ? 'From About you' : 'Set in About you';
  } else if (claimed != null) {
    const paid = def.input === 'count' ? `${claimed} ${claimed === 1 ? 'person' : 'people'}` : `You entered ${taxBaht(claimed)}`;
    const capped = row && (row.trimmedBy || row.allowed < (def.input === 'count' ? row.claimed : Number(claimed) * (def.multiplier || 1)));
    meta = capped ? `${paid} · ${taxBaht(allowed)} counts` : paid;
  } else meta = limit == null ? 'No limit of its own' : `Up to ${taxBaht(limit)}`;
  const tappable = def.input !== 'auto' || def.key !== 'personal';
  return `<li class="tax-ded-row${allowed ? ' is-claimed' : ''}"><button type="button" class="wealth-row" data-deduction="${def.key}"${tappable ? '' : ' disabled'}>
    <span class="tax-ded-icon${allowed ? ' is-on' : ''}" aria-hidden="true">${wSvg(allowed ? 'check' : 'circle', 20)}</span>
    <span class="wealth-row-body"><span class="wealth-row-main"><span class="wealth-row-title">${escapeHtml(def.label)}</span><span class="wealth-row-sub">${def.verified ? '' : '<span class="tax-unverified">Unverified</span> '}${escapeHtml(meta)}</span></span>
    <span class="wealth-row-value tax-amount${allowed ? '' : ' is-add'}">${allowed ? taxBaht(allowed) : 'Add'}</span></span>
  </button></li>`;
}

function renderDeductions(d, rules) {
  const visible = rules.deductions.filter((def) => d.result.limits[def.key] !== 0 || d.claims[def.key] != null);
  const claimedCount = [...d.result.allowances, ...d.result.donations].filter((a) => a.allowed > 0).length;
  x.deductionsTotal.textContent = `${claimedCount} claimed · ${taxBaht(d.result.totals.allowances + d.result.totals.donations)} in all`;
  x.deductions.innerHTML = TAX_GROUPS.map(([group, title]) => {
    const defs = visible.filter((def) => def.group === group);
    if (!defs.length) return '';
    return `<section class="tax-ded-group"><h3 class="wealth-sec">${title}</h3>${TAX_GROUP_NOTES[group] ? `<p class="wealth-note tax-group-note">${TAX_GROUP_NOTES[group]}</p>` : ''}
      <ul class="wealth-list">${defs.map((def) => deductionRow(def, d)).join('')}</ul></section>`;
  }).join('');
  // Retirement savings cap (board TaxC "cap"): what the shared 500,000 has left.
  const cap = (d.result.sharedCaps || []).find((c) => c.key === 'retirement');
  const capCard = document.getElementById('tax-cap');
  const capHead = document.getElementById('tax-cap-head');
  capCard.hidden = !cap;
  capHead.hidden = !cap;
  if (!cap) return;
  const used = [...d.result.allowances].filter((a) => cap.members.includes(a.key)).reduce((s, a) => s + a.allowed, 0);
  const pct = cap.cap ? Math.min(100, Math.round((used / cap.cap) * 100)) : 0;
  const names = cap.members.map((k) => (rules.deductions.find((x2) => x2.key === k) || {}).label).filter(Boolean);
  document.getElementById('tax-cap-left').textContent = `${taxBaht(Math.max(0, cap.cap - used))} left`;
  capCard.innerHTML = `<div class="tax-bracket"><div class="tax-track" role="progressbar" aria-label="Retirement savings cap used" aria-valuenow="${pct}" aria-valuemin="0" aria-valuemax="100"><span style="width:${pct}%"></span></div>
    <p class="tax-bracket-note">${taxBaht(used)} of ${taxBaht(cap.cap)} used by ${escapeHtml(names.length ? names.join(', ') : 'retirement savings')} together.</p></div>`;
}

function renderBreakdown(r) {
  const row = (label, value, cls = '') => `<div class="tax-line ${cls}"><span>${label}</span><span>${value}</span></div>`;
  const minus = (n) => `- ${taxBaht(n)}`;
  const lines = [row('Income', taxBaht(r.totals.gross))];
  if (r.totals.exempt) lines.push(row('65+ / disability exemption', minus(r.totals.exempt)));
  if (r.dividendCredit) lines.push(row('Dividend credit added to income', `+ ${taxBaht(r.dividendCredit)}`));
  lines.push(row('Expenses', minus(r.totals.expenses)), row('Deductions', minus(r.totals.allowances)));
  if (r.totals.donations) lines.push(row('Donations', minus(r.totals.donations)));
  lines.push(row('Net income', taxBaht(r.totals.netIncome), 'is-strong'));
  const bands = r.brackets.filter((b) => b.taxable > 0).map((b) => row(`${Math.round(b.rate * 100)}% on ${taxBaht(b.taxable)}`, taxBaht(b.tax), 'is-sub'));
  lines.push(...bands);
  if (r.minimumTax.base) lines.push(row(`0.5% of non-salary income${r.minimumTax.applies ? ' (higher, so it applies)' : r.minimumTax.tax <= 5000 ? ' (5,000 or less, ignored)' : ' (lower)'}`, taxBaht(r.minimumTax.tax), 'is-sub'));
  lines.push(row('Tax', taxBaht(r.taxDue), 'is-strong'));
  if (r.withheld) lines.push(row('Tax withheld', minus(r.withheld)));
  if (r.dividendCredit) lines.push(row('Dividend tax credit', minus(r.dividendCredit)));
  if (r.prepaid) lines.push(row('Paid with PND 94', minus(r.prepaid)));
  lines.push(row(r.result === 'refund' ? 'Refund' : 'To pay', taxBaht(Math.abs(r.balance)), 'is-total'));
  const rates = r.totals.gross ? `Effective rate ${(r.effectiveRate * 100).toFixed(2)}%${r.marginalRate != null ? ` · top rate ${Math.round(r.marginalRate * 100)}%` : ''}` : '';
  x.breakdown.innerHTML = lines.join('') + (rates ? `<p class="tax-rates">${rates}</p>` : '');
  document.getElementById('tax-bd-note').textContent = `An estimate using the ${taxState.year} rules in Muek. Check your figures when you file at efiling.rd.go.th.`;
}

// ---- Half-year return, PND 94 (Phase 6) ----
const beDate = (ce) => thaiDate(`${Number(ce.slice(0, 4)) + 543}${ce.slice(4)}`);
function renderHalfYear(h) {
  const show = !!(h && h.applicable);
  x.halfHeader.hidden = !show;
  x.half.hidden = !show;
  if (!show) return;
  x.halfWhen.textContent = h.status === 'open' ? 'Filing now' : h.status === 'closed' ? 'Window closed' : 'Opens 1 July';
  const window = `${beDate(h.opens)} to ${beDate(h.deadline)}`;
  x.halfSummary.textContent = !h.mustFile
    ? `Your January-June income from rent, work or business is ${taxBaht(h.income)}, under ${taxBaht(h.threshold)}, so you don't need PND 94.`
    : h.status === 'closed'
      ? `The PND 94 window (${window}) has closed. If you filed it, enter the tax you paid below so it's taken off your PND 90.`
      : `Rent, professional, contracting and business income from January to June goes on PND 94, filed ${window}. What you pay is taken off your PND 90.`;
  x.halfLines.innerHTML = h.lines.map((l) => `<label class="field tax-half-line">
      <span>${escapeHtml(l.type)} ${escapeHtml(l.label)} <span class="transaction-date">(year ${taxBaht(l.yearAmount)})</span>${l.estimated ? ' <span class="tax-sg-tag conf-low">Estimate: half the year</span>' : ''}</span>
      <input type="text" inputmode="decimal" data-half="${l.incomeId}" value="${l.estimated ? '' : l.halfAmount}" placeholder="${l.halfAmount}" autocomplete="off" />
    </label>`).join('');
  x.halfTax.textContent = taxBaht(h.tax);
  x.halfNote.textContent = `Counts half of the family allowances${h.allowances.some((a) => a.key === 'social_security') ? ' and half your social security' : ''}${h.minimumTaxApplies ? '; the 0.5% method applies' : ''}. Add other deductions paid January-June when you file.`;
  x.halfPrepaid.value = h.prepaid ? h.prepaid : '';
}

async function saveHalfYear() {
  const amounts = {};
  let bad = false;
  x.halfLines.querySelectorAll('[data-half]').forEach((input) => {
    const v = parseMoney(input.value);
    if (v != null && !Number.isFinite(v)) bad = true;
    amounts[input.dataset.half] = v;
  });
  const prepaid = parseMoney(x.halfPrepaid.value);
  if (bad || (prepaid != null && !Number.isFinite(prepaid))) { setAiStatus(x.halfStatus, 'error', 'Amounts must be numbers.'); return; }
  x.halfSave.disabled = true;
  try {
    applyTaxState(await apiRequest(`${taxBase()}/half-year`, { method: 'PUT', body: JSON.stringify({ amounts, prepaid }) }));
    setAiStatus(x.halfStatus, 'done', 'Saved.');
  } catch (error) {
    setAiStatus(x.halfStatus, 'error', plainError(error));
  } finally {
    x.halfSave.disabled = false;
  }
}

// ---- Planner (Phase 4) ----
function renderPlan(plan) {
  if (!plan) return;
  x.planDays.textContent = plan.daysLeft != null && plan.daysLeft >= 0 ? 'Buy funds by 30 Dec' : '';
  x.planReason.hidden = plan.applicable;
  x.planReason.textContent = plan.reason || '';
  x.plan.hidden = !plan.applicable;
  const more = document.getElementById('tax-plan-more');
  const all = x.plan.classList.contains('show-all');
  more.hidden = !plan.applicable || plan.items.length <= 3;
  more.textContent = all ? 'Show top 3' : `See all ${plan.items.length}`;
  x.plan.innerHTML = plan.items.map((it) => `<li class="tax-plan-row"><button type="button" class="wealth-row" data-deduction="${it.key}">
    <span class="wealth-tile" aria-hidden="true">${wSvg('spark', 18)}</span>
    <span class="wealth-row-body"><span class="wealth-row-main"><span class="wealth-row-title">${escapeHtml(planLabel(it))}</span><span class="wealth-row-sub">${it.verified ? '' : '<span class="tax-unverified">Unverified</span> '}Each ฿10,000 saves ${taxBaht(it.perThousand * 10)}</span></span>
    <span class="wealth-row-up tax-saves"><span>up to</span><span>${taxBaht(it.saves)}</span></span></span>
  </button></li>`).join('');
  x.planCombined.hidden = !(all && plan.applicable && plan.combined && plan.items.length > 1);
  if (plan.combined) x.planCombined.textContent = `Doing all of these together: put in ${taxBaht(plan.combined.pay)} and save ${taxBaht(plan.combined.saves)} (shared limits counted once). Tap an option to see its rules.`;
}

// ---- Filing guide (Phase 4) ----
const docsKey = () => `taxDocs:${lineUserId}:${taxState.year}`;
function loadDocTicks() {
  try { return JSON.parse(localStorage.getItem(docsKey()) || '{}'); } catch { return {}; }
}
function saveDocTicks(ticks) {
  try { localStorage.setItem(docsKey(), JSON.stringify(ticks)); } catch { /* private mode: ticks last for this visit */ }
}

function renderFiling(d) {
  const g = d.guide;
  if (!g) return;
  const form = taxFormName(g.form);
  const due = `${thaiDate(g.deadline)}${g.onlineAnnounced ? ' online' : ' on paper'}`;
  x.filingWhen.textContent = g.status === 'late' ? 'Deadline passed' : g.daysLeft != null ? `${g.daysLeft} days left` : '';
  const salaryOnly = d.incomes.length > 0 && d.incomes.every((i) => i.kind === 'salary');
  document.getElementById('tax-filing-form').textContent = d.incomes.length === 0 ? 'Filing' : `${form} · ${salaryOnly ? 'salary only' : 'salary and other income'}`;
  const need = d.incomes.length === 0 ? 'Add your income to see what to file.'
    : !g.mustFile ? `You don't have to file for ${d.year}${d.result.result === 'refund' ? ', but filing gets your refund back' : ''}. If you do: ${form}, by ${due}.`
      : g.status === 'not_open' ? `File ${form} between ${thaiDate(`${Number(g.opens.slice(0, 4)) + 543}${g.opens.slice(4)}`)} and ${due}.${g.onlineAnnounced ? '' : ' The online deadline is announced later, usually a week after paper.'}`
        : g.status === 'late' ? `The ${form} deadline was ${thaiDate(g.deadline)}. File as soon as you can: unpaid tax gets a 1.5% monthly surcharge and late filing a fine up to 2,000.`
          : `File ${form} by ${due}.`;
  x.filingSummary.textContent = need;
  const rem = d.reminders || [];
  x.remind.hidden = g.status === 'late' || d.incomes.length === 0;
  x.remind.querySelector('span').textContent = rem.length ? 'Update LINE reminders' : 'Remind me on LINE';
  x.remindList.hidden = rem.length === 0;
  x.remindList.innerHTML = rem.map((r) => `<li>${SVG(ICONS.bell, 16)}<span>${escapeHtml(r.title)}</span><span class="transaction-date">${thaiDate(`${Number(bkkYmdOf(r.remind_at).slice(0, 4)) + 543}${bkkYmdOf(r.remind_at).slice(4)}`)}</span></li>`).join('');
  x.remindClear.hidden = rem.length === 0;
  const ticks = loadDocTicks();
  const ready = g.documents.filter((doc) => ticks[doc.key] || doc.attached).length;
  document.getElementById('tax-docs-count').textContent = g.documents.length ? `${ready} of ${g.documents.length}` : '';
  x.docsTitle.hidden = g.documents.length === 0;
  x.docs.hidden = g.documents.length === 0;
  x.docs.innerHTML = taxDocItems(g, ticks);
  x.steps.innerHTML = g.steps.map((st) => `<li><strong>${escapeHtml(st.title)}</strong><span>${escapeHtml(st.body)}</span></li>`).join('');
  // Figures for e-Filing: each with a copy button (board TaxC figs).
  const figs = [
    ...g.enter.incomes.flatMap((i) => [{ k: `${i.label} ${i.type}`, where: 'Income', v: i.amount }, ...(i.withheld ? [{ k: 'Tax withheld', where: 'Same page', v: i.withheld }] : [])]),
    ...g.enter.deductions.map((a) => ({ k: a.label, where: 'Deductions', v: a.amount })),
    { k: 'Tax', where: 'Result', v: g.enter.taxDue },
    { k: g.enter.balance < 0 ? 'Refund' : 'To pay', where: 'Result', v: Math.abs(g.enter.balance) },
  ];
  x.enter.innerHTML = figs.map((f, i) => `<div class="tax-fig"><span class="tax-fig-main"><span>${escapeHtml(f.k)}</span><span class="tax-fig-where">${escapeHtml(f.where)}</span></span><span class="tax-fig-v">${taxBaht(f.v)}</span><button type="button" class="tax-fig-copy" data-copy="${i}" aria-label="Copy ${escapeHtml(f.k)}">${wSvg('copy', 18)}</button></div>`).join('');
  x.enter.querySelectorAll('[data-copy]').forEach((b) => b.addEventListener('click', () => {
    const f = figs[Number(b.dataset.copy)];
    try { if (navigator.clipboard) navigator.clipboard.writeText(String(Math.round(f.v * 100) / 100)); } catch { /* no clipboard */ }
    showToast({ title: `Copied ${taxBaht(f.v)}` });
  }));
  renderTaxStages();
  renderTaxDocsSheet();
}

// Documents as round checks; the checkbox stays a real input (dock count, tests).
function taxDocItems(g, ticks) {
  return g.documents.map((doc) => `<li><label class="tax-doc"><input type="checkbox" data-doc="${doc.key}"${ticks[doc.key] || doc.attached ? ' checked' : ''}${doc.attached ? ' disabled' : ''} /><span class="tax-doc-box" aria-hidden="true">${wSvg('check', 14)}</span><span class="tax-doc-label">${escapeHtml(doc.label)}</span>${doc.attached ? '<span class="tax-doc-attached">Attached</span>' : ''}</label></li>`).join('');
}

// Filing checklist sheet behind the Documents bar (board TaxC dockOpen).
function renderTaxDocsSheet() {
  const d = taxState.data;
  const list = document.getElementById('tax-docs-sheet');
  if (!d || !d.guide || !list) return;
  const g = d.guide;
  list.innerHTML = taxDocItems(g, loadDocTicks());
  document.getElementById('tax-docs-sheet-sub').textContent = taxDockSub();
}
function taxDockSub() {
  const d = taxState.data;
  if (!d || !d.guide) return '';
  const g = d.guide;
  return `${taxFormName(g.form)} · file ${g.onlineAnnounced ? 'online' : 'on paper'} by ${thaiDate(g.deadline)}`;
}
function openTaxDocsSheet() {
  renderTaxDocsSheet();
  document.getElementById('tax-docs-modal').hidden = false;
}

// After you file: your own progress, saved on this phone like the ticks.
const TAX_STAGES = [['Not filed yet', 'Muek keeps your figures ready'], ['Filed', 'Keep the PDF the RD gives you'], ['RD reviewing', 'Usually 1 to 3 months. They may ask for documents'], ['Refund paid', 'Paid by PromptPay linked to your ID card']];
const stageKey = () => `taxStage:${lineUserId}:${taxState.year}`;
function renderTaxStages() {
  const box = document.getElementById('tax-stages');
  let st = { n: 0, at: {} };
  try { st = JSON.parse(localStorage.getItem(stageKey()) || '') || st; } catch { /* none yet */ }
  const refund = taxState.data && taxState.data.result.result === 'refund';
  const stages = refund ? TAX_STAGES : TAX_STAGES.slice(0, 3);
  box.innerHTML = `<ol class="tax-stages">${stages.map(([label, sub], i) => `<li class="${i <= st.n ? 'is-done' : ''}${i === st.n ? ' is-now' : ''}"><span class="tax-stage-dot" aria-hidden="true">${i <= st.n ? wSvg('check', 14) : ''}</span><span class="tax-stage-text"><span>${label}</span><span>${sub}${i > 0 && st.at[i] ? ` · marked ${st.at[i]}` : ''}</span></span></li>`).join('')}</ol>
    ${st.n < stages.length - 1 ? `<button type="button" class="tax-pill-button is-primary" id="tax-stage-next">${['I filed it', 'The RD is reviewing it', 'My refund is paid'][st.n]}</button>` : ''}`;
  box.querySelector('#tax-stage-next')?.addEventListener('click', () => {
    st.n += 1;
    const [y, m, dd] = bangkokYmd().split('-').map(Number);
    st.at[st.n] = `${dd} ${TAX_MONTHS[m - 1]}`;
    try { localStorage.setItem(stageKey(), JSON.stringify(st)); } catch { /* private mode */ }
    renderTaxStages();
  });
}

// Summary export: a 2-minute signed link opened in the phone's browser
// (print / save as PDF / download), since a download can't carry the sign-in.
async function handleTaxExport(format) {
  setAiStatus(x.exportStatus, 'working', 'Preparing your summary…');
  try {
    const { url } = await apiRequest(`${taxBase()}/export-link`, { method: 'POST', body: JSON.stringify({ format }) });
    const full = `${window.location.origin}${url}`;
    if (window.liff && liff.openWindow) liff.openWindow({ url: full, external: true });
    else window.open(full, '_blank');
    setAiStatus(x.exportStatus, 'done', format === 'csv' ? 'Opening the CSV in your browser.' : 'Opened in your browser: use Print or Share to save it as a PDF.');
  } catch (error) {
    setAiStatus(x.exportStatus, 'error', plainError(error));
  }
}

async function handleTaxReminders(clear = false) {
  x.remind.disabled = true;
  setAiStatus(x.remindStatus, 'working', clear ? 'Removing…' : 'Setting reminders…');
  try {
    applyTaxState(await apiRequest(`${taxBase()}/reminders`, { method: clear ? 'DELETE' : 'POST' }));
    setAiStatus(x.remindStatus, 'done', clear ? 'Reminders removed.' : 'Done. The bot will remind you on LINE, and they show under Tasks.');
  } catch (error) {
    setAiStatus(x.remindStatus, 'error', plainError(error));
  } finally {
    x.remind.disabled = false;
  }
}

// ---- Documents and 50 ทวิ scanning (Phase 5) ----

// A photo, or the first page of a PDF rendered on the phone -> JPEG base64.
async function fileToJpegBase64(file) {
  let blob;
  if (file.type === 'application/pdf' || /\.pdf$/i.test(file.name)) {
    const pdfjsLib = await loadPdfJs();
    let doc;
    try {
      doc = await pdfjsLib.getDocument({ data: new Uint8Array(await file.arrayBuffer()) }).promise;
    } catch (error) {
      throw new Error(error && error.name === 'PasswordException' ? 'This PDF has a password. Open it, save a copy without one, or send a photo instead.' : "Couldn't open this PDF.");
    }
    const page = await doc.getPage(1);
    const base = page.getViewport({ scale: 1 });
    const viewport = page.getViewport({ scale: Math.min(2.5, 1800 / Math.max(base.width, base.height)) });
    const canvas = document.createElement('canvas');
    canvas.width = Math.round(viewport.width);
    canvas.height = Math.round(viewport.height);
    const ctx = canvas.getContext('2d');
    ctx.fillStyle = '#ffffff';
    ctx.fillRect(0, 0, canvas.width, canvas.height);
    await page.render({ canvasContext: ctx, viewport }).promise;
    blob = await new Promise((resolve, reject) => canvas.toBlob((b) => (b ? resolve(b) : reject(new Error("Couldn't read this PDF."))), 'image/jpeg', 0.85));
  } else {
    blob = await resizeImageToJpegBlob(file, 1800, 0.85);
  }
  return (await blobToBase64AndHash(blob)).base64;
}

function renderDocList(list, pred) {
  const docsFor = (taxState.data.documents || []).filter(pred);
  list.innerHTML = docsFor.length
    ? docsFor.map((doc) => `<li class="tax-doc-item">
        <a href="${escapeHtml(doc.url || '#')}" target="_blank" rel="noopener" class="tax-doc-thumb">${doc.url ? `<img src="${escapeHtml(doc.url)}" alt="" />` : ''}</a>
        <span class="tax-doc-name">${escapeHtml(doc.file_name || ({ '50tawi': '50 ทวิ', insurance: 'Insurance certificate', fund: 'Fund certificate', donation: 'Donation receipt' }[doc.kind] || 'Document'))}</span>
        <button type="button" class="link-button" data-doc-delete="${doc.id}">Remove</button>
      </li>`).join('')
    : '<li class="tax-doc-empty">Nothing attached yet.</li>';
}

async function handleScan50Tawi() {
  const file = x.scanInput.files[0];
  x.scanInput.value = '';
  if (!file) return;
  const fields = [x.kind, x.amount, x.withheld, x.payer];
  clearModalError(x.incomeError);
  clearAiMarks(x.incomeModal);
  setFieldsLoading(fields, true);
  setAiStatus(x.scanStatus, 'working', 'Reading your 50 ทวิ…');
  try {
    const image = await fileToJpegBase64(file);
    const res = await apiRequest(`${taxBase()}/documents/scan-50tawi`, { method: 'POST', body: JSON.stringify({ image, fileName: file.name }) });
    const e = res.extracted;
    taxState.scanned = res;
    if (e.kind) x.kind.value = e.kind;
    syncKindFields();
    x.amount.value = e.amount ?? '';
    x.withheld.value = e.withheld ?? '';
    x.payer.value = e.payer || '';
    markAiFilled(fields.filter((f) => f.value));
    const extras = [e.socialSecurity ? `social security ${taxBaht(e.socialSecurity)}` : null, e.providentFund ? `provident fund ${taxBaht(e.providentFund)}` : null].filter(Boolean);
    x.alsoRow.hidden = extras.length === 0;
    x.alsoText.textContent = `Also add ${extras.join(' and ')} from this certificate`;
    setAiStatus(x.scanStatus, res.warnings.length ? 'info' : 'done', ['Filled from your 50 ทวิ. Check the figures, then save.', ...res.warnings].join(' '));
    x.scanText.textContent = 'Scan another 50 ทวิ';
  } catch (error) {
    setAiStatus(x.scanStatus, 'error', plainError(error));
  } finally {
    setFieldsLoading(fields, false);
  }
}

async function attachDocument(input, target, list, pred) {
  const file = input.files[0];
  input.value = '';
  if (!file) return;
  setAiStatus(x.attachStatus, 'working', 'Uploading…');
  try {
    const image = await fileToJpegBase64(file);
    applyTaxState(await apiRequest(`${taxBase()}/documents`, { method: 'POST', body: JSON.stringify({ image, fileName: file.name, ...target }) }));
    renderDocList(list, pred);
    setAiStatus(x.attachStatus, 'done', 'Attached.');
  } catch (error) {
    setAiStatus(x.attachStatus, 'error', plainError(error));
  }
}

async function deleteDocumentFrom(list, pred, id) {
  if (!(await confirmAction('Remove this document?', 'Remove'))) return;
  try {
    applyTaxState(await apiRequest(`${taxBase()}/documents/${id}`, { method: 'DELETE' }));
    renderDocList(list, pred);
  } catch (error) {
    showError(plainError(error));
  }
}

// ---- Profile sheet ----
function childRow(year = '') {
  return `<li class="tax-child"><label class="field">Birth year<input type="number" inputmode="numeric" min="2450" max="${taxState.year}" value="${year}" class="tax-child-year" /></label>
    <button type="button" class="link-button tax-child-remove" aria-label="Remove child">Remove</button></li>`;
}

function openTaxProfile() {
  const p = taxState.data.profile;
  clearModalError(x.profileError);
  x.marital.value = p.maritalStatus || 'single';
  x.spouseIncome.checked = p.spouseHasIncome !== false;
  x.age65.checked = !!p.age65;
  x.disabled.checked = !!p.disabled;
  x.children.innerHTML = (p.children || []).map((c) => childRow(c.birthYear)).join('');
  syncSpouseRow();
  x.profileModal.hidden = false;
}

const syncSpouseRow = () => { x.spouseRow.hidden = x.marital.value !== 'married'; };

async function saveTaxProfile(event) {
  event.preventDefault();
  clearModalError(x.profileError);
  const children = [...x.children.querySelectorAll('.tax-child-year')].map((i) => i.value.trim()).filter(Boolean).map((v) => ({ birthYear: Number(v) }));
  const body = { maritalStatus: x.marital.value, spouseHasIncome: x.spouseIncome.checked, age65: x.age65.checked, disabled: x.disabled.checked, children };
  x.profileSave.disabled = true;
  try {
    applyTaxState(await apiRequest(`${taxBase()}/profile`, { method: 'PUT', body: JSON.stringify(body) }));
    x.profileModal.hidden = true;
  } catch (error) {
    showModalError(x.profileError, plainError(error));
  } finally {
    x.profileSave.disabled = false;
  }
}

// ---- Income sheet ----
function fillKindOptions() {
  const rules = taxState.rules[taxState.year];
  const byType = {};
  rules.incomeKinds.forEach((k) => { (byType[k.type] ||= []).push(k); });
  x.kind.innerHTML = '<option value="">Choose…</option>' + Object.entries(byType).map(([type, kinds]) =>
    `<optgroup label="${type}">${kinds.map((k) => `<option value="${k.key}">${escapeHtml(k.label)}</option>`).join('')}</optgroup>`).join('');
  x.shortcuts.innerHTML = rules.shortcuts.map((key) => `<button type="button" class="tax-shortcut" data-kind="${key}">${SVG(SHORTCUT_ICONS[key] || ICONS.other, 20)}<span>${SHORTCUT_LABELS[key] || kindOf(key).label}</span><span class="tax-shortcut-code">${escapeHtml((kindOf(key) || {}).type || '')}</span></button>`).join('');
}

function setExpenseMethod(method) {
  taxState.method = method;
  x.expenseMethod.querySelectorAll('.segment').forEach((b) => b.classList.toggle('active', b.dataset.method === method));
  x.actualField.hidden = method !== 'actual';
}

function syncKindFields() {
  const k = kindOf(x.kind.value);
  x.shortcuts.querySelectorAll('.tax-shortcut').forEach((b) => b.classList.toggle('active', b.dataset.kind === x.kind.value));
  if (!k) { x.kindHelp.textContent = ''; x.expenseBlock.hidden = true; x.creditField.hidden = true; x.creditHelp.hidden = true; return; }
  const exp = { pool12: '50% expenses, up to 100,000 together with other salary and freelance income', pool3: '50% expenses up to 100,000, or actual', none: 'No expense deduction', rate: `${Math.round((k.rate || 0) * 100)}% expenses, or your actual expenses`, performer: '60% of the first 300,000 and 40% above (up to 600,000), or actual', actual: 'Actual expenses only' }[k.expense];
  x.kindHelp.textContent = `Income type ${k.type}. ${exp}.`;
  x.expenseBlock.hidden = !(k.actualAllowed);
  x.expenseFlat.hidden = k.expense === 'actual';
  x.expenseFlat.textContent = k.rate ? `Flat ${Math.round(k.rate * 100)}%` : 'Flat rate';
  if (k.expense === 'actual') setExpenseMethod('actual');
  else if (!k.actualAllowed) setExpenseMethod('flat');
  x.creditField.hidden = !k.dividendCredit;
  x.creditHelp.hidden = !k.dividendCredit;
}

function openTaxIncomeModal(income = null) {
  if (!taxState.data) return;
  taxState.editingIncome = income;
  clearModalError(x.incomeError);
  fillKindOptions();
  x.incomeTitle.textContent = income ? 'Edit income' : 'Add income';
  x.shortcuts.hidden = !!income;
  x.kind.value = income ? income.kind : '';
  x.amount.value = income ? income.amount : '';
  x.withheld.value = income && income.withheld ? income.withheld : '';
  x.payer.value = income ? income.payer || '' : '';
  x.actual.value = income && income.actual_expenses ? income.actual_expenses : '';
  x.credit.value = income && income.credit_rate != null ? String(income.credit_rate) : (income ? '' : '0.2');
  setExpenseMethod(income ? income.expense_method : 'flat');
  syncKindFields();
  x.incomeDelete.hidden = !income;
  taxState.scanned = null;
  hideAiStatus(x.scanStatus);
  clearAiMarks(x.incomeModal);
  x.scanLabel.hidden = !!income;
  x.alsoRow.hidden = true;
  x.incomeAttachments.hidden = !income;
  if (income) renderDocList(x.incomeDocs, (d) => d.income_id === income.id);
  x.incomeModal.hidden = false;
}

async function saveTaxIncome(event) {
  event.preventDefault();
  clearModalError(x.incomeError);
  const k = kindOf(x.kind.value);
  if (!k) return showModalError(x.incomeError, 'Choose an income type.');
  const amount = parseMoney(x.amount.value);
  if (!(amount > 0)) return showModalError(x.incomeError, 'Enter the income for the year.');
  const body = {
    kind: k.key,
    amount,
    withheld: parseMoney(x.withheld.value) || 0,
    payer: x.payer.value.trim() || null,
    expenseMethod: k.expense === 'actual' ? 'actual' : k.actualAllowed ? taxState.method : 'flat',
    actualExpenses: taxState.method === 'actual' ? parseMoney(x.actual.value) || 0 : 0,
    creditRate: k.dividendCredit && x.credit.value ? Number(x.credit.value) : null,
    ...(taxState.scanned ? { documentId: taxState.scanned.document.id } : {}),
  };
  if ([body.amount, body.withheld, body.actualExpenses].some((n) => !Number.isFinite(n))) return showModalError(x.incomeError, 'Amounts must be numbers.');
  x.incomeSave.disabled = true;
  try {
    const inc = taxState.editingIncome;
    const data = inc
      ? await apiRequest(`${taxBase()}/incomes/${inc.id}`, { method: 'PUT', body: JSON.stringify(body) })
      : await apiRequest(`${taxBase()}/incomes`, { method: 'POST', body: JSON.stringify(body) });
    let state = data;
    const sc = taxState.scanned;
    if (sc && !x.alsoRow.hidden && x.also.checked) {
      // Social security / provident fund printed on the 50 ทวิ, unless already entered.
      const claims = {};
      if (sc.extracted.socialSecurity && taxState.data.claims.social_security == null) claims.social_security = sc.extracted.socialSecurity;
      if (sc.extracted.providentFund && taxState.data.claims.provident_fund == null) claims.provident_fund = sc.extracted.providentFund;
      if (Object.keys(claims).length) state = await apiRequest(`${taxBase()}/claims`, { method: 'PUT', body: JSON.stringify(claims) });
    }
    applyTaxState(state);
    x.incomeModal.hidden = true;
  } catch (error) {
    showModalError(x.incomeError, plainError(error));
  } finally {
    x.incomeSave.disabled = false;
  }
}

async function deleteTaxIncome() {
  const inc = taxState.editingIncome;
  if (!inc || !(await confirmAction('Delete this income?'))) return;
  try {
    applyTaxState(await apiRequest(`${taxBase()}/incomes/${inc.id}`, { method: 'DELETE' }));
    x.incomeModal.hidden = true;
  } catch (error) {
    showModalError(x.incomeError, plainError(error));
  }
}

// ---- Deduction sheet ----
function openTaxDeduction(key) {
  const rules = taxState.rules[taxState.year];
  const def = rules.deductions.find((dd) => dd.key === key);
  if (!def) return;
  if (def.input === 'auto') { openTaxProfile(); return; }
  taxState.deduction = def;
  const d = taxState.data;
  clearModalError(x.dedError);
  x.dedTitle.textContent = def.label;
  const limit = d.result.limits[key];
  const help = [];
  if (def.note) help.push(def.note + '.');
  if (def.multiplier === 2) help.push('Counts twice, up to 10% of your income after deductions.');
  else if (def.multiplier) help.push(`Counts ${def.multiplier} times what you spent.`);
  if (def.rateOf) help.push(`Up to ${Math.round(def.rate * 100)}% of your ${def.rateOf === 'wages' ? 'salary' : 'income'}${def.cap ? `, max ${taxBaht(def.cap)}` : ''}.`);
  else if (def.cap && def.input !== 'cost') help.push(`Up to ${taxBaht(def.cap)}.`);
  if (limit != null) help.push(`For you this year: up to ${taxBaht(limit)}${def.input === 'amount' && def.multiplier === 2 ? ' paid' : ''}.`);
  if (!def.verified) help.push("This rule isn't checked against a Revenue Department source yet.");
  x.dedHelp.textContent = help.join(' ');
  x.dedAmountLabel.textContent = def.input === 'count' ? `How many people (up to ${def.maxUnits})` : def.input === 'cost' ? 'Construction cost (THB)' : 'Amount paid this year (THB)';
  x.dedAmount.inputMode = def.input === 'count' ? 'numeric' : 'decimal';
  x.dedAmount.value = d.claims[key] != null ? d.claims[key] : '';
  x.dedRemove.hidden = d.claims[key] == null;
  hideAiStatus(x.attachStatus);
  renderDocList(x.dedDocs, (doc) => doc.claim_key === key);
  x.dedModal.hidden = false;
  setTimeout(() => x.dedAmount.focus(), 50);
}

async function saveTaxDeduction(event, remove = false) {
  if (event) event.preventDefault();
  clearModalError(x.dedError);
  const def = taxState.deduction;
  const value = remove ? null : parseMoney(x.dedAmount.value);
  if (!remove && value != null && !Number.isFinite(value)) return showModalError(x.dedError, 'Enter a number.');
  x.dedSave.disabled = true;
  try {
    applyTaxState(await apiRequest(`${taxBase()}/claims`, { method: 'PUT', body: JSON.stringify({ [def.key]: value }) }));
    x.dedModal.hidden = true;
  } catch (error) {
    showModalError(x.dedError, plainError(error));
  } finally {
    x.dedSave.disabled = false;
  }
}

// ---- Wiring ----
x.years.addEventListener('click', (e) => {
  const b = e.target.closest('[data-year]');
  x.years.hidden = true;
  document.getElementById('tax-year-pill').setAttribute('aria-expanded', 'false');
  if (!b || Number(b.dataset.year) === taxState.year) return;
  taxState.data = null;
  taxState.showHidden = false;
  loadTaxTab(Number(b.dataset.year));
});
x.profileSummary.addEventListener('click', openTaxProfile);
x.sgList.addEventListener('click', handleSuggestionAction);
x.sgToggle.addEventListener('click', () => { taxState.showHidden = !taxState.showHidden; renderTaxSuggestions(); });
x.addIncome.addEventListener('click', () => openTaxIncomeModal(null));
x.incomes.addEventListener('click', (e) => {
  const b = e.target.closest('[data-income]');
  if (b) openTaxIncomeModal(taxState.data.incomes.find((i) => i.id === b.dataset.income));
});
x.deductions.addEventListener('click', (e) => {
  const b = e.target.closest('[data-deduction]');
  if (b && !b.disabled) openTaxDeduction(b.dataset.deduction);
});
x.marital.addEventListener('change', syncSpouseRow);
x.exportPdf.addEventListener('click', () => handleTaxExport('html'));
x.exportCsv.addEventListener('click', () => handleTaxExport('csv'));
x.halfSave.addEventListener('click', saveHalfYear);
x.scanInput.addEventListener('change', handleScan50Tawi);
const incomeDocPred = () => (d) => taxState.editingIncome && d.income_id === taxState.editingIncome.id;
const dedDocPred = () => (d) => taxState.deduction && d.claim_key === taxState.deduction.key;
x.incomeAttach.addEventListener('change', () => attachDocument(x.incomeAttach, { incomeId: taxState.editingIncome.id }, x.incomeDocs, incomeDocPred()));
x.dedAttach.addEventListener('change', () => attachDocument(x.dedAttach, { claimKey: taxState.deduction.key }, x.dedDocs, dedDocPred()));
x.incomeDocs.addEventListener('click', (e) => { const b = e.target.closest('[data-doc-delete]'); if (b) deleteDocumentFrom(x.incomeDocs, incomeDocPred(), b.dataset.docDelete); });
x.dedDocs.addEventListener('click', (e) => { const b = e.target.closest('[data-doc-delete]'); if (b) deleteDocumentFrom(x.dedDocs, dedDocPred(), b.dataset.docDelete); });
x.plan.addEventListener('click', (e) => { const b = e.target.closest('[data-deduction]'); if (b) openTaxDeduction(b.dataset.deduction); });
x.remind.addEventListener('click', () => handleTaxReminders(false));
x.remindClear.addEventListener('click', () => handleTaxReminders(true));
x.docs.addEventListener('change', (e) => {
  const box = e.target.closest('[data-doc]');
  if (!box) return;
  const ticks = loadDocTicks();
  ticks[box.dataset.doc] = box.checked;
  saveDocTicks(ticks);
  if (taxState.data) renderFiling(taxState.data);
});
x.addChild.addEventListener('click', () => x.children.insertAdjacentHTML('beforeend', childRow()));
x.children.addEventListener('click', (e) => { const b = e.target.closest('.tax-child-remove'); if (b) b.closest('.tax-child').remove(); });
x.profileForm.addEventListener('submit', saveTaxProfile);
x.profileCancel.addEventListener('click', () => { x.profileModal.hidden = true; });
x.shortcuts.addEventListener('click', (e) => { const b = e.target.closest('[data-kind]'); if (b) { x.kind.value = b.dataset.kind; syncKindFields(); x.amount.focus(); } });
x.kind.addEventListener('change', syncKindFields);
x.expenseMethod.addEventListener('click', (e) => { const b = e.target.closest('[data-method]'); if (b) setExpenseMethod(b.dataset.method); });
x.incomeForm.addEventListener('submit', saveTaxIncome);
x.incomeCancel.addEventListener('click', () => { x.incomeModal.hidden = true; });
x.incomeDelete.addEventListener('click', deleteTaxIncome);
x.dedForm.addEventListener('submit', (e) => saveTaxDeduction(e));
x.dedCancel.addEventListener('click', () => { x.dedModal.hidden = true; });
x.dedRemove.addEventListener('click', () => saveTaxDeduction(null, true));

// ---- v5 Tax wiring (spec 4.6) ----
document.getElementById('tax-plan-more').addEventListener('click', () => {
  x.plan.classList.toggle('show-all');
  if (taxState.data && taxState.data.plan) renderPlan(taxState.data.plan);
});
// Board TaxC: year pill opens the year list; Plan / Income / Deductions / File tabs; steps fold.
const taxYearPill = document.getElementById('tax-year-pill');
taxYearPill.addEventListener('click', () => {
  x.years.hidden = !x.years.hidden;
  taxYearPill.setAttribute('aria-expanded', String(!x.years.hidden));
});
document.addEventListener('click', (e) => {
  if (!x.years.hidden && !e.target.closest('#tax-years, #tax-year-pill')) { x.years.hidden = true; taxYearPill.setAttribute('aria-expanded', 'false'); }
});
for (const b of document.querySelectorAll('[data-tax-view]')) b.addEventListener('click', () => setTaxView(b.dataset.taxView));
document.getElementById('tax-bd-toggle').addEventListener('click', (e) => {
  const body = document.getElementById('tax-bd-body');
  body.hidden = !body.hidden;
  e.currentTarget.setAttribute('aria-expanded', String(!body.hidden));
  document.getElementById('tax-bd-label').textContent = body.hidden ? 'Show the steps' : 'Hide the steps';
});
document.getElementById('tax-docs-sheet').addEventListener('change', (e) => {
  const box = e.target.closest('[data-doc]');
  if (!box) return;
  const ticks = loadDocTicks();
  ticks[box.dataset.doc] = box.checked;
  saveDocTicks(ticks);
  if (taxState.data) renderFiling(taxState.data);
  if (typeof updateSummaryDock === 'function' && currentTab === 'tax') updateSummaryDock();
});
document.getElementById('tax-scan-tab').addEventListener('click', () => {
  openTaxIncomeModal();
  x.scanInput.click(); // same tick as the tap, or phones block the picker
});
