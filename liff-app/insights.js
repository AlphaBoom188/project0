// Repeat payments found in transactions (Budgets tab) and the monthly
// report (sheet; opened from the report push and chat). Loaded after app.js, tasks.js and tax.js and
// shares their globals. Backend: /api/recurring/:u/suggestions,
// /api/reports/:u/monthly (services/recurringDetect.js, services/monthlyReport.js).

const ins = {
  repeatHeader: document.getElementById('repeat-header'),
  repeatEmpty: document.getElementById('repeat-empty'),
  repeatList: document.getElementById('repeat-list'),
  repeatStatus: document.getElementById('repeat-status'),
  modal: document.getElementById('report-modal'),
  title: document.getElementById('report-title'),
  prev: document.getElementById('report-prev'),
  next: document.getElementById('report-next'),
  status: document.getElementById('report-status'),
  body: document.getElementById('report-body'),
  close: document.getElementById('close-report'),
};
const insState = { offset: -1, seq: 0, repeatSeq: 0 };
const whole = (n) => `฿${Math.round(Number(n) || 0).toLocaleString('en-US')}`;

// ---- Repeat payments ----
async function loadRepeatPayments() {
  const seq = ++insState.repeatSeq;
  try {
    const { suggestions } = await cachedGet(`/recurring/${lineUserId}/suggestions`);
    if (seq !== insState.repeatSeq) return;
    renderRepeatPayments(suggestions);
  } catch (error) {
    if (seq !== insState.repeatSeq) return;
    setAiStatus(ins.repeatStatus, 'error', plainError(error));
  }
}

// Recommendation cards (spec 4.3 item 5, no confidence meter). The choice
// is a single-select list; Accept sends it, Not a repeat dismisses.
// "Track as a subscription only" creates a track-only rule (migration 026):
// listed under Subscriptions & bills, never logged by itself.
let repeatHadAny = false;
function renderRepeatPayments(list) {
  const any = list.length > 0;
  ins.repeatHeader.hidden = !any && !repeatHadAny;
  ins.repeatList.hidden = !any;
  ins.repeatEmpty.hidden = any || !repeatHadAny;
  if (any) repeatHadAny = true;
  ins.repeatList.innerHTML = list.map((c) => {
    const d = c.dayOfMonth;
    const day = `${d}${d % 10 === 1 && d !== 11 ? 'st' : d % 10 === 2 && d !== 12 ? 'nd' : d % 10 === 3 && d !== 13 ? 'rd' : 'th'}`;
    const name = `rep-${c.key}`;
    const opt = (mode, label, checked) => `<label class="rec-option"><input type="radio" name="${name}" value="${mode}"${checked ? ' checked' : ''} /><span class="rec-radio" aria-hidden="true"></span><span>${label}</span></label>`;
    return `<li class="card rec-card" data-repeat="${c.key}">
      <div class="rec-top"><span class="cat-tile rec-tile" aria-hidden="true"><svg width="18" height="18" viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="2" stroke-linecap="round" stroke-linejoin="round" aria-hidden="true"><path d="m17 2 4 4-4 4"/><path d="M3 11v-1a4 4 0 0 1 4-4h14"/><path d="m7 22-4-4 4-4"/><path d="M21 13v1a4 4 0 0 1-4 4H3"/></svg></span>
        <span class="row-main"><span class="row-title"><span class="tax-sg-title">${escapeHtml(c.description)}</span> · ${c.variable ? 'about ' : ''}${whole(c.amount)} a month</span>
        <span class="row-meta">${c.months} of the last 6 months, around the ${day}${c.categoryName ? ` · ${escapeHtml(c.categoryName)}` : ''}</span></span></div>
      <p class="rec-q">What should we do?</p>
      <div class="rec-options" role="radiogroup" aria-label="What should we do with ${escapeHtml(c.description)}?">
        ${opt('log', 'Log it automatically', true)}
        ${opt('remind', 'Remind me to log it', false)}
        ${opt('track', 'Track as a subscription only', false)}
      </div>
      <div class="rec-actions">
        <button type="button" class="btn btn-outline" data-repeat-action="dismiss">Not a repeat</button>
        <button type="button" class="btn" data-repeat-action="accept">Accept</button>
      </div>
    </li>`;
  }).join('');
}

async function handleRepeatAction(event) {
  const b = event.target.closest('[data-repeat-action]');
  if (!b) return;
  const card = b.closest('[data-repeat]');
  const dismiss = b.dataset.repeatAction === 'dismiss';
  const mode = dismiss ? null : card.querySelector('input[type="radio"]:checked')?.value || 'log';
  const title = card.querySelector('.tax-sg-title').textContent;
  card.querySelectorAll('button, input').forEach((x) => { x.disabled = true; });
  try {
    const path = `/recurring/${lineUserId}/suggestions/${card.dataset.repeat}/${dismiss ? 'dismiss' : 'accept'}`;
    const res = await apiRequest(path, { method: 'POST', body: JSON.stringify(dismiss ? {} : { mode }) });
    renderRepeatPayments(res.suggestions);
    const created = res.created || {};
    const key = card.dataset.repeat;
    // Every Undo also forgets the dismissal, so the suggestion comes back.
    const restore = async () => {
      const back = await apiRequest(`/recurring/${lineUserId}/suggestions/${key}/restore`, { method: 'POST', body: '{}' });
      renderRepeatPayments(back.suggestions);
    };
    if (dismiss) {
      showToast({
        title: 'Marked as not a repeat', description: title,
        undo: async () => { await restore(); showToast({ title: 'Suggestion back', description: title }); },
      });
    } else if (mode === 'log' || mode === 'track') {
      showToast({
        title: mode === 'log' ? 'Logs itself each month' : 'Tracked as a subscription',
        description: mode === 'log' ? `${title} is in your recurring rules` : `${title} is listed under Subscriptions. Nothing is logged.`,
        undo: created.recurringId ? async () => {
          await apiRequest(`/recurring/${lineUserId}/${created.recurringId}`, { method: 'DELETE' });
          await restore();
          showToast({ title: 'Rule removed', description: title });
          refreshRecurringViews().catch(() => {}); // rules list + Subscriptions
        } : null,
      });
      TAB_LOADERS.budgets().catch(() => {}); // the wrapped loader also refreshes Subscriptions (money.js)
    } else {
      showToast({
        title: 'Monthly reminder set', description: `${title}: find it under Tasks`,
        undo: created.reminderId ? async () => {
          await apiRequest(`/reminders/${lineUserId}/${created.reminderId}`, { method: 'DELETE' });
          await restore();
          showToast({ title: 'Reminder removed', description: title });
        } : null,
      });
    }
  } catch (error) {
    card.querySelectorAll('button, input').forEach((x) => { x.disabled = false; });
    setAiStatus(ins.repeatStatus, 'error', plainError(error));
  }
}

// ---- Monthly report ----
async function openReport(offset = insState.offset) {
  insState.offset = offset;
  const seq = ++insState.seq;
  ins.modal.hidden = false;
  ins.next.disabled = offset >= 0;
  ins.next.style.visibility = offset >= -1 ? 'hidden' : ''; // forward only after going back
  ins.prev.disabled = offset <= -24;
  document.getElementById('report-nav-label').textContent = offset === -1 ? 'Last month' : offset === 0 ? 'This month' : `${-offset} months ago`;
  ins.body.innerHTML = '';
  setAiStatus(ins.status, 'working', 'Loading…');
  try {
    const { report: r } = await cachedGet(`/reports/${lineUserId}/monthly?offset=${offset}`);
    if (seq !== insState.seq) return;
    hideAiStatus(ins.status);
    // Board HomeC report sheet: "Last cycle · 25 Oct – 24 Nov", the amount spent,
    // "spent of ฿x · ฿y under budget", Income / Spent / Saved tiles, Categories
    // against budget, Biggest expenses, What changed.
    ins.title.textContent = 'Monthly report';
    const range = typeof reportRangeLabel === 'function' ? reportRangeLabel(r) : r.label;
    const cap = offset === -1 ? `Last cycle · ${range}` : offset === 0 ? `This cycle so far · ${range}` : range;
    if (!r.count) { ins.body.innerHTML = `<div class="report-hero"><span class="report-cap">${escapeHtml(cap)}</span></div><p class="empty-state">Nothing was logged in this period.</p>`; return; }
    const budget = r.categories.reduce((s2, c) => s2 + (c.budget || 0), 0);
    const bigSub = budget ? `spent of ${whole(budget)} · ${r.expense <= budget ? `${whole(budget - r.expense)} under budget` : `${whole(r.expense - budget)} over budget`}` : 'spent';
    const budgeted = r.categories.filter((c) => c.budget != null);
    const MO3 = ['Jan', 'Feb', 'Mar', 'Apr', 'May', 'Jun', 'Jul', 'Aug', 'Sep', 'Oct', 'Nov', 'Dec'];
    const dm = (ymd) => { const [, m, d] = String(ymd).split('-').map(Number); return m ? `${d} ${MO3[m - 1]}` : ''; };
    const catRow = (c) => {
      const over = c.spent > c.budget;
      const cls = over ? ' is-over' : c.pct >= 90 ? ' is-near' : '';
      return `<li class="report-cat"><span class="report-cat-top"><span>${escapeHtml(c.name)}</span><span>${whole(c.spent)} of ${whole(c.budget)}</span></span>
        <span class="report-bar${cls}" aria-hidden="true"><span style="width:${Math.min(100, c.pct)}%"></span></span>
        ${over ? `<span class="report-over">Over by ${whole(c.spent - c.budget)}</span>` : ''}</li>`;
    };
    const spentRow = (c) => `<li class="report-cat"><span class="report-cat-top"><span>${escapeHtml(c.name)}</span><span>${whole(c.spent)}</span></span></li>`;
    ins.body.innerHTML = `
      <div class="report-hero report-totals"><span class="report-cap">${escapeHtml(cap)}</span><span class="report-big">${whole(r.expense)}</span><span class="report-bigsub">${escapeHtml(bigSub)}</span></div>
      <div class="report-stats">
        <div class="report-stat"><span>Income</span><span>${whole(r.income)}</span></div>
        <div class="report-stat"><span>Spent</span><span>${whole(r.expense)}</span></div>
        <div class="report-stat"><span>${r.net >= 0 ? 'Saved' : 'Overspent'}</span><span>${r.savingsRate != null && r.net >= 0 ? `${r.savingsRate}%` : whole(Math.abs(r.net))}</span></div>
      </div>
      ${budgeted.length ? `<p class="home-sheet-label">Categories against budget</p><ul class="card card-flush report-cats">${budgeted.map(catRow).join('')}</ul>` : ''}
      ${r.categories.some((c) => c.budget == null && c.spent > 0) ? `<p class="home-sheet-label">${budgeted.length ? 'Other spending' : 'Where it went'}</p><ul class="card card-flush report-cats">${r.categories.filter((c) => c.budget == null && c.spent > 0).map(spentRow).join('')}</ul>` : ''}
      ${r.biggest.length ? `<p class="home-sheet-label">Biggest expenses</p><ul class="card card-flush">${r.biggest.map((t) => `<li class="report-big-row"><span class="cat-tile" aria-hidden="true">${escapeHtml(([...String(t.description).trim()][0] || 'E').toUpperCase())}</span><span class="row-main"><span class="row-title">${escapeHtml(t.description)}</span><span class="row-meta">${escapeHtml([t.category, dm(t.date)].filter(Boolean).join(' · '))}</span></span><span class="row-value">\u2212${whole(t.amount)}</span></li>`).join('')}</ul>` : ''}
      ${r.changes.length ? `<p class="home-sheet-label">What changed</p><ul class="card card-flush">${r.changes.map((c) => `<li class="report-change">${escapeHtml(c.name)} ${c.change >= 0 ? 'up' : 'down'} ${whole(Math.abs(c.change))} on the cycle before</li>`).join('')}</ul>` : ''}`;
  } catch (error) {
    if (seq !== insState.seq) return;
    setAiStatus(ins.status, 'error', plainError(error));
  }
}

// ---- Wiring: hook into the Home and Budgets loaders ----
const baseLoadBudgets = TAB_LOADERS.budgets;
TAB_LOADERS.budgets = async () => { await baseLoadBudgets(); loadRepeatPayments(); };
ins.repeatList.addEventListener('click', handleRepeatAction);
ins.prev.addEventListener('click', () => openReport(insState.offset - 1));
ins.next.addEventListener('click', () => openReport(insState.offset + 1));
ins.close.addEventListener('click', () => { ins.modal.hidden = true; insState.seq += 1; });
