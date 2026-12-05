// Tasks: the one add sheet (Round 2, boards 3 to 6). The + button and a tap on an
// empty calendar slot open it, with a scrolling type switch on top: Event,
// Reminder, To-do, Bill, Note. The sheet's height steps by type (CSS
// .ta-sheet[data-type]). Edit on any item opens it filled in. Loads after
// tasksviews.js and shares its globals (tv, tvSvg, tvSel, tvShortDate ...).
const TA_TYPES = [['event', 'Event', 'calendar'], ['reminder', 'Reminder', 'bell'], ['todo', 'To-do', 'todo'], ['bill', 'Bill', 'bill'], ['note', 'Note', 'note']];
const TA_REPEATS = ['none', 'daily', 'weekdays', 'weekly', 'monthly'];
const TA_ALERTS = [10, 0, 5, 15, 30, 60, 1440, null];
const TA_BILL_ALERTS = [['imp', '09:00 on the day · Important', 1], ['urg', '09:00 on the day · Urgent', 2], ['norm', '09:00 on the day · Normal', 0], ['none', 'No alert', null]];
const TA_LEVEL_HINT = ['Once, with Done and Snooze buttons', 'Again at +30 and +90 min until Done', 'Again at +15, +45, +90 and +180 min until Done'];
const TA_V2_NOTE = 'Events, lists and bills need a database update (migration 039). Reminders, to-dos and notes still work.';
const taEl = document.getElementById('tasks-add');
let ta = null; // the draft: { type, edit, f, picker, accounts, error, busy }

const taOrd = (n) => `${n}${[11, 12, 13].includes(n % 100) ? 'th' : ({ 1: 'st', 2: 'nd', 3: 'rd' }[n % 10] || 'th')}`;
const taV2 = () => !tasks.data || tasks.data.tasks_v2 === true; // before the first load, assume yes: a 503 explains itself
const taTodayYmd = () => bangkokYmd();
// Bangkok date and time plus minutes -> { ymd, hm }.
function taShift(ymd, hm, min) {
  const iso = new Date(new Date(toRemindAt(ymd, hm)).getTime() + min * 60000).toISOString();
  return { ymd: bkkYmdOf(iso), hm: bkkTime(iso) };
}
// The next whole hour from now (today), else 09:00 on the given day.
function taDefaultStart(ymd) {
  const today = taTodayYmd();
  if (ymd && ymd !== today && ymd > today) return { ymd, hm: '09:00' };
  const next = new Date(Math.ceil((Date.now() + 60000) / 3600000) * 3600000).toISOString();
  return { ymd: bkkYmdOf(next), hm: bkkTime(next) };
}
const taDateLabel = (ymd) => tvShortDate(ymd);
function taRepeatLabel(rep, ymd) {
  const d = ymd || taTodayYmd();
  return { none: 'Does not repeat', daily: 'Every day', weekdays: 'Weekdays (Mon – Fri)', weekly: `Every week on ${TV_WDL[weekdayOf(d)]}`, monthly: `Every month on day ${Number(d.slice(8))}` }[rep] || 'Does not repeat';
}
function taAlertLabel(m) {
  if (m === null || m === undefined) return 'No alert';
  if (m === 0) return 'At the time of the event';
  if (m === 60) return '1 hour before';
  if (m === 1440) return '1 day before';
  return `${m} minutes before`;
}
const taLists = () => [...new Set(['Personal', 'Work', ...((tasks.data && tasks.data.lists) || [])])];

function taBlank(type, opts = {}) {
  const st = taDefaultStart(opts.ymd);
  const sel = opts.ymd || tvSel();
  const start = opts.hm ? { ymd: opts.ymd, hm: opts.hm } : st;
  const end = taShift(start.ymd, start.hm, 60);
  return {
    title: '', details: '', list: 'Personal', note: '',
    allDay: false, sd: start.ymd, st: start.hm, ed: end.ymd, et: end.hm, repeat: 'none', alert: 10,
    importance: 0, rd: start.ymd, rt: start.hm,
    todoDay: '',
    amount: '', due: sel < taTodayYmd() ? taTodayYmd() : sel, payFrom: '', logOnPaid: false, billAlert: 'imp', alertTouched: true,
  };
}

function openTasksSheet({ type = 'event', ymd = null, hm = null, reminder = null, note = null, rule = null } = {}) {
  ta = { type, edit: null, f: taBlank(type, { ymd, hm }), picker: null, accounts: null, error: '', busy: false, slot: !!(tv.slot && !reminder && !note && !rule) };
  if (reminder) taFillReminder(reminder);
  else if (note) { ta.type = 'note'; ta.edit = { kind: 'note', note }; ta.f.note = note.body; }
  else if (rule) taFillRule(rule);
  if (ta.type === 'note' && !note) ta.f.noteDay = ymd || tvSel();
  taRender();
  taEl.hidden = false;
  if (ta.type === 'bill') taLoadAccounts();
  const first = taEl.querySelector('#ta-title') || taEl.querySelector('#ta-note');
  if (first && !ta.edit) setTimeout(() => first.focus({ preventScroll: true }), 60);
  if (ta.slot) setTimeout(tvShowSlot, 80);
}

function taFillReminder(r) {
  const k = reminderKind(r);
  const f = ta.f;
  ta.type = k === 'bill' ? 'bill' : k;
  ta.edit = { kind: 'reminder', r };
  f.title = r.title;
  f.details = r.details || '';
  f.list = r.list_name || 'Personal';
  f.repeat = r.repeat || 'none';
  const at = r.anchor_at || r.remind_at;
  if (k === 'event') {
    f.allDay = r.all_day === true;
    f.sd = at ? bkkYmdOf(at) : f.sd;
    f.st = at && !f.allDay ? bkkTime(at) : '09:00';
    const end = r.end_at ? new Date(r.end_at) : null;
    if (f.allDay) { f.ed = end ? bkkYmdOf(new Date(end.getTime() - 1).toISOString()) : f.sd; f.et = '10:00'; } else if (end && at) {
      const e = new Date(new Date(at).getTime() + (end - new Date(r.remind_at || at)));
      f.ed = bkkYmdOf(e.toISOString()); f.et = bkkTime(e.toISOString());
    } else { const e = taShift(f.sd, f.st, 60); f.ed = e.ymd; f.et = e.hm; }
    f.alert = r.alert_minutes === undefined ? null : r.alert_minutes;
  } else if (k === 'reminder') {
    f.rd = at ? bkkYmdOf(at) : f.rd;
    f.rt = at ? bkkTime(at) : f.rt;
    f.importance = r.importance || 0;
  } else if (k === 'todo') {
    f.todoDay = at ? bkkYmdOf(at) : '';
  }
}
function taFillRule(rule) {
  const f = ta.f;
  ta.type = 'bill';
  ta.edit = { kind: 'rule', rule };
  f.title = rule.description || '';
  f.amount = String(Number(rule.amount) || '');
  f.due = String(rule.next_run_date || '').slice(0, 10) || f.due;
  f.payFrom = rule.from_account_id || '';
  f.logOnPaid = rule.log_on_paid === true;
  const linked = ((tasks.data && tasks.data.reminders) || []).find((x) => x.recurring_id === rule.id && x.kind === 'bill');
  f.list = (linked && linked.list_name) || rule.list_name || 'Personal';
  f.alertTouched = false;
  f.billAlert = linked ? (linked.importance === 2 ? 'urg' : linked.importance === 0 ? 'norm' : 'imp') : 'none';
}

async function taLoadAccounts() {
  try {
    const { accounts } = await cachedGet(`/accounts/${lineUserId}`);
    if (ta) { ta.accounts = accounts || []; taRender(); }
  } catch { if (ta) ta.accounts = []; }
}

function closeTasksSheet() {
  taEl.hidden = true;
  ta = null;
  tvClearSlot();
}

// ---- Drawing ----
// "8000.5" -> "8,000.5" (digits only in f.amount; the input shows the commas).
const taMoney = (v) => { const [a, b] = String(v || '').replace(/,/g, '').split('.'); return (a ? Number(a).toLocaleString('en-US') : '') + (b !== undefined ? `.${b.slice(0, 2)}` : ''); };
const taSw = (on, id, label) => `<button type="button" role="switch" class="ta-switch" id="${id}" aria-checked="${on}" aria-label="${escapeHtml(label)}"><span></span></button>`;
function taRow({ icon, label, sub = '', trailing = '', pick = '', first = false, id = '', muted = false }) {
  const body = `<span class="ta-ic">${icon ? tvSvg(icon, 22) : ''}</span><span class="ta-main"><span class="ta-l${muted ? ' is-muted' : ''}">${label}</span>${sub ? `<span class="ta-s">${sub}</span>` : ''}</span><span class="ta-t">${trailing}</span>`;
  const cls = `ta-row${first ? ' is-first' : ''}`;
  return pick ? `<button type="button" class="${cls}" data-ta-pick="${pick}"${id ? ` id="${id}"` : ''}>${body}</button>` : `<div class="${cls}"${id ? ` id="${id}"` : ''}>${body}</div>`;
}
const taField = (kind, id, value, text) => `<label class="ta-field"><span>${escapeHtml(text)}</span><input type="${kind}" id="${id}" value="${escapeHtml(value)}" aria-label="${kind === 'time' ? 'Time' : 'Date'}"></label>`;
const taChev = tvSvg('right', 18);
const taNoteRow = (f) => taRow({ icon: 'details', label: `<input type="text" id="ta-details" class="ta-text" maxlength="1000" placeholder="Add notes" value="${escapeHtml(f.details)}" autocomplete="off" aria-label="Notes">`, first: true });
const taListRow = (f) => taRow({ icon: 'list', label: escapeHtml(f.list), sub: 'List', trailing: taChev, pick: 'list', first: true });

function taBody() {
  const f = ta.f;
  const v2 = taV2();
  const t = ta.type;
  if (t === 'note') {
    return `<div class="ta-pad"><textarea id="ta-note" class="ta-textarea" rows="4" maxlength="2000" placeholder="Write a note" aria-label="Note">${escapeHtml(f.note)}</textarea></div>`;
  }
  const title = `<div class="ta-pad ta-title-wrap"><input type="text" id="ta-title" class="ta-title" maxlength="200" placeholder="${t === 'bill' ? 'Bill name' : 'Title'}" value="${escapeHtml(f.title)}" autocomplete="off" enterkeyhint="done" aria-label="Title"><span class="ta-pencil" data-ta-focus-title aria-hidden="true">${tvSvg('pencil', 18)}</span></div>`;
  if ((t === 'event' || t === 'bill') && !v2) return `${title}<p class="ta-v2" id="ta-v2-note" role="status">${TA_V2_NOTE}</p>`;
  if (t === 'event') {
    const dates = f.allDay
      ? `${taRow({ label: taField('date', 'ta-start-date', f.sd, taDateLabel(f.sd)), trailing: '', first: true })}${taRow({ label: taField('date', 'ta-end-date', f.ed, taDateLabel(f.ed)), first: true })}`
      : `${taRow({ label: taField('date', 'ta-start-date', f.sd, taDateLabel(f.sd)), trailing: taField('time', 'ta-start-time', f.st, f.st), first: true })}${taRow({ label: taField('date', 'ta-end-date', f.ed, taDateLabel(f.ed)), trailing: taField('time', 'ta-end-time', f.et, f.et), first: true })}`;
    return `${title}${taRow({ icon: 'clock', label: 'All day', trailing: taSw(f.allDay, 'ta-allday', 'All day') })}${dates}
      ${taRow({ icon: 'repeat', label: taRepeatLabel(f.repeat, f.sd), trailing: taChev, pick: 'repeat', first: true })}
      ${taRow({ icon: 'bell', label: taAlertLabel(f.alert), trailing: taChev, pick: 'alert', first: true })}
      ${taListRow(f)}${taNoteRow(f)}`;
  }
  if (t === 'reminder') {
    return `${title}${taRow({ icon: 'clock', label: taField('date', 'ta-rem-date', f.rd, taDateLabel(f.rd)), trailing: taField('time', 'ta-rem-time', f.rt, f.rt) })}
      ${taRow({ icon: 'repeat', label: taRepeatLabel(f.repeat, f.rd), trailing: taChev, pick: 'repeat', first: true })}
      <div class="ta-level"><span class="ta-ic">${tvSvg('bell', 22)}</span><div class="ta-level-main"><span class="ta-s">Priority</span><div class="ta-seg" role="radiogroup" aria-label="Priority">${['Normal', 'Important', 'Urgent'].map((l, i) => `<button type="button" role="radio" class="ta-seg-b" aria-checked="${f.importance === i}" data-ta-level="${i}">${l}</button>`).join('')}</div><span class="ta-s" id="ta-level-hint">${TA_LEVEL_HINT[f.importance]}</span></div></div>
      ${v2 ? taListRow(f) : ''}`;
  }
  if (t === 'todo') {
    const day = !v2 ? '' : taRow({ icon: 'calendar', label: taField('date', 'ta-todo-date', f.todoDay || taTodayYmd(), f.todoDay ? taDateLabel(f.todoDay) : 'No day'), trailing: f.todoDay ? '<button type="button" class="ta-clear" data-ta-clearday aria-label="Remove day">' + tvSvg('x', 18) + '</button>' : '<span class="ta-s">Optional</span>' });
    return `${title}${day}${v2 ? taListRow(f) : ''}${taNoteRow(f)}`;
  }
  // bill
  const acc = (ta.accounts || []).find((a) => a.id === f.payFrom);
  const alertText = (TA_BILL_ALERTS.find((a) => a[0] === f.billAlert) || TA_BILL_ALERTS[0])[1];
  return `${title}<div class="ta-pad ta-amount-wrap"><span class="ta-money"><span class="ta-baht" aria-hidden="true">฿</span><input type="text" id="ta-amount" class="ta-amount" inputmode="decimal" placeholder="0" value="${escapeHtml(taMoney(f.amount))}" style="width:${Math.max(1, taMoney(f.amount).length) + 0.3}ch" autocomplete="off" aria-label="Amount"></span><span class="ta-s">Amount</span></div>
    ${taRow({ icon: 'calendar', label: taField('date', 'ta-due-date', f.due, `Due ${taDateLabel(f.due)}`), trailing: taChev })}
    ${taRow({ icon: 'repeat', label: `Monthly on the ${taOrd(Number(f.due.slice(8)))}`, trailing: taChev, first: true })}
    ${taRow({ icon: 'wallet', label: escapeHtml(acc ? acc.account_name : 'No account'), sub: 'Pay from', trailing: taChev, pick: 'account', first: true })}
    ${taRow({ icon: 'bell', label: alertText, trailing: taChev, pick: 'billalert', first: true })}
    ${taRow({ icon: 'checkcircle', label: 'Log the expense when I tap Paid', trailing: taSw(f.logOnPaid, 'ta-logpaid', 'Log the expense when I tap Paid'), first: true })}
    ${taListRow(f)}
    <p class="ta-foot">Shows on the calendar and in Financial › Subscriptions and bills.</p>`;
}

function taPickerOptions() {
  const f = ta.f;
  const p = ta.picker;
  if (p === 'repeat') { const d = ta.type === 'reminder' ? f.rd : f.sd; return { title: 'Repeat', cur: f.repeat, opts: TA_REPEATS.map((k) => [k, taRepeatLabel(k, d)]) }; }
  if (p === 'alert') return { title: 'Alert', cur: f.alert, opts: TA_ALERTS.map((m) => [m, taAlertLabel(m)]) };
  if (p === 'billalert') return { title: 'Alert', cur: f.billAlert, opts: TA_BILL_ALERTS.map((a) => [a[0], a[1]]) };
  if (p === 'account') return { title: 'Pay from', cur: f.payFrom, opts: [['', 'No account'], ...(ta.accounts || []).map((a) => [a.id, a.account_name])] };
  return { title: 'List', cur: f.list, opts: taLists().map((l) => [l, l]), newList: true };
}

function taRender(keepFocus) {
  if (!ta) return;
  const active = document.activeElement;
  if (!keepFocus && active && active.id && taEl.contains(active) && /^(INPUT|TEXTAREA)$/.test(active.tagName)) keepFocus = `#${active.id}`;
  const type = ta.type;
  const editing = !!ta.edit;
  const v2off = (type === 'event' || type === 'bill') && !taV2();
  let inner;
  if (ta.picker) {
    const { title, cur, opts, newList } = taPickerOptions();
    inner = `<div class="ta-bar"><button type="button" class="ta-round" data-ta-back aria-label="Back">${tvSvg('left', 20)}</button><span class="ta-bar-title">${title}</span><span class="ta-bar-gap"></span></div>
      <div class="ta-opts" role="radiogroup" aria-label="${title}">${opts.map(([v, label]) => `<button type="button" role="radio" class="ta-opt${String(cur) === String(v) ? ' is-on' : ''}" aria-checked="${String(cur) === String(v)}" data-ta-val="${escapeHtml(String(v))}">${escapeHtml(label)}${String(cur) === String(v) ? tvSvg('check', 20) : ''}</button>`).join('')}</div>
      ${newList ? `<div class="ta-newlist"><input type="text" id="ta-newlist" maxlength="40" placeholder="New list" autocomplete="off" aria-label="New list"><button type="button" class="ta-save" data-ta-newlist>Use</button></div>` : ''}`;
  } else {
    const disabled = v2off || ta.busy;
    inner = `<div class="ta-bar"><button type="button" class="ta-round" data-ta-close aria-label="Close">${tvSvg('x', 20)}</button><button type="button" class="ta-save" id="ta-save" data-ta-save${disabled ? ' disabled' : ''}>Save</button></div>
      ${editing ? '' : `<div class="ta-types" role="tablist" aria-label="Type">${TA_TYPES.map(([k, label, icon]) => `<button type="button" role="tab" class="ta-chip" data-add-type="${k}" aria-selected="${k === type}">${tvSvg(icon, 16)}${label}</button>`).join('')}<span class="ta-types-end" aria-hidden="true"></span></div>`}
      <div class="ta-body" id="ta-body">${taBody()}<p class="tv-qa-error" id="ta-error" role="alert"${ta.error ? '' : ' hidden'}>${escapeHtml(ta.error)}</p>${editing ? `<button type="button" class="ta-delete" data-ta-delete>Delete</button>` : ''}</div>`;
  }
  taEl.innerHTML = `<button type="button" class="tv-sheet-scrim" data-ta-close aria-label="Close"></button>
  <div class="tv-sheet ta-sheet" role="dialog" aria-label="Add" data-type="${type}"${ta.slot ? ' data-slot' : ''}><span class="tv-handle" aria-hidden="true"></span>${inner}</div>`;
  if (keepFocus) { const inp = taEl.querySelector(keepFocus); if (inp) { inp.focus(); try { inp.setSelectionRange(inp.value.length, inp.value.length); } catch { /* date inputs */ } } }
}

// ---- Saving ----
const taAtIso = (ymd, hm) => toRemindAt(ymd, hm);
function taValidate() {
  const f = ta.f;
  const t = ta.type;
  if (t === 'note') return f.note.trim() ? '' : 'Write something first.';
  if (!f.title.trim()) return t === 'bill' ? 'Add what the bill is for.' : 'Add a title.';
  if (t === 'event') {
    if (!f.sd || (!f.allDay && !f.st)) return 'Pick when it starts.';
    const s = f.allDay ? taAtIso(f.sd, '00:00') : taAtIso(f.sd, f.st);
    const e = f.allDay ? taAtIso(f.ed || f.sd, '00:00') : taAtIso(f.ed, f.et);
    if (new Date(e) < new Date(s)) return 'The end must not be before the start.';
  }
  if (t === 'reminder' && (!f.rd || !f.rt)) return 'Pick a date and time.';
  if (t === 'bill') {
    if (!(Number(String(f.amount).replace(/,/g, '')) > 0)) return 'Enter the amount.';
    if (!f.due) return 'Pick the due date.';
  }
  return '';
}

async function taSave() {
  if (!ta || ta.busy) return;
  const bad = taValidate();
  if (bad) { ta.error = bad; taRender(); return; }
  const f = ta.f;
  const t = ta.type;
  const edit = ta.edit;
  const U = lineUserId;
  const list = taV2() ? { list_name: f.list } : {};
  let toast = '';
  let day = null;
  ta.busy = true;
  ta.error = '';
  const btn = taEl.querySelector('#ta-save');
  if (btn) btn.disabled = true;
  try {
    if (t === 'note') {
      const body = { body: f.note.trim(), note_date: (edit && edit.note && edit.note.note_date) || f.noteDay || tvSel(), pinned: edit && edit.note ? edit.note.pinned : false };
      if (edit) await apiRequest(`/notes/${U}/${edit.note.id}`, { method: 'PUT', body: JSON.stringify(body) });
      else await apiRequest(`/notes/${U}`, { method: 'POST', body: JSON.stringify(body) });
      day = body.note_date;
      toast = 'Note saved';
    } else if (t === 'bill') {
      const lvl = (TA_BILL_ALERTS.find((a) => a[0] === f.billAlert) || TA_BILL_ALERTS[0])[2];
      const body = { amount: Number(String(f.amount).replace(/,/g, '')), description: f.title.trim(), due_date: f.due, log_on_paid: f.logOnPaid, from_account_id: f.payFrom || null, ...list };
      if (!edit || f.alertTouched) body.alert = lvl === null ? null : { importance: lvl };
      if (!edit && !body.from_account_id) delete body.from_account_id;
      if (edit) await apiRequest(`/recurring/${U}/${edit.rule.id}`, { method: 'PUT', body: JSON.stringify(body) });
      else await apiRequest(`/recurring/${U}`, { method: 'POST', body: JSON.stringify(body) });
      tv.moneyFor = null;
      day = f.due;
      toast = `Bill saved: ${f.title.trim()}`;
    } else {
      const body = { title: f.title.trim(), ...list };
      if (t === 'event') {
        const s = f.allDay ? taAtIso(f.sd, '00:00') : taAtIso(f.sd, f.st);
        let e;
        if (f.allDay) e = taAtIso(addDays(f.ed || f.sd, 1), '00:00'); else e = taAtIso(f.ed, f.et);
        Object.assign(body, { kind: 'event', all_day: f.allDay, remind_at: s, end_at: e, repeat: f.repeat, alert_minutes: f.alert, details: f.details.trim() || null });
        day = f.sd;
        toast = `Event saved: ${body.title}`;
      } else if (t === 'reminder') {
        const at = taAtIso(f.rd, f.rt);
        Object.assign(body, { kind: 'reminder', importance: f.importance, repeat: f.repeat });
        const r = edit && edit.r;
        const before = r ? (r.anchor_at || r.remind_at) : null;
        // Only send the time when it changed: re-sending a past time is refused.
        if (!r || !before || new Date(before).toISOString() !== at) body.remind_at = at;
        else if (r.repeat !== f.repeat) body.remind_at = at;
        day = f.rd;
        toast = `Reminder set: ${body.title}, ${f.rd === bangkokYmd() ? 'today' : taDateLabel(f.rd)} ${f.rt}.`;
      } else {
        Object.assign(body, { kind: 'todo', details: f.details.trim() || null, remind_at: f.todoDay ? taAtIso(f.todoDay, '09:00') : null });
        day = f.todoDay || null;
        toast = edit ? `Saved: ${body.title}.` : `Added to your to-do list: ${body.title}.`;
      }
      if (!taV2()) delete body.kind;
      if (edit && edit.r) await apiRequest(`/reminders/${U}/${edit.r.id}`, { method: 'PUT', body: JSON.stringify(body) });
      else await apiRequest(`/reminders/${U}`, { method: 'POST', body: JSON.stringify(body) });
    }
    closeTasksSheet();
    if (day && t !== 'todo') tasks.selected = day;
    showToast({ title: toast });
    await reloadTasks();
  } catch (error) {
    if (!ta) return;
    ta.busy = false;
    ta.error = plainError(error);
    taRender();
  }
}

async function taDelete() {
  const edit = ta && ta.edit;
  if (!edit) return;
  const name = edit.r ? edit.r.title : edit.rule ? edit.rule.description || 'this bill' : 'this note';
  if (!(await confirmAction(`Delete "${name}"?`, 'Delete'))) return;
  try {
    if (edit.r) await apiRequest(`/reminders/${lineUserId}/${edit.r.id}`, { method: 'DELETE' });
    else if (edit.rule) { await apiRequest(`/recurring/${lineUserId}/${edit.rule.id}`, { method: 'DELETE' }); tv.moneyFor = null; } else await apiRequest(`/notes/${lineUserId}/${edit.note.id}`, { method: 'DELETE' });
    closeTasksSheet();
    showToast({ title: `Deleted: ${name}` });
    await reloadTasks();
  } catch (error) {
    ta.error = plainError(error);
    taRender();
  }
}

// ---- Events ----
taEl.addEventListener('click', (e) => {
  if (!ta) return;
  if (e.target.closest('[data-ta-close]')) { closeTasksSheet(); return; }
  if (e.target.closest('[data-ta-back]')) { ta.picker = null; taRender(); return; }
  if (e.target.closest('[data-ta-save]')) { taSave(); return; }
  if (e.target.closest('[data-ta-delete]')) { taDelete(); return; }
  const chip = e.target.closest('[data-add-type]');
  if (chip) {
    ta.type = chip.dataset.addType;
    ta.error = '';
    if (ta.type === 'note' && !ta.f.noteDay) ta.f.noteDay = tvSel();
    taRender(ta.type === 'note' ? '#ta-note' : '#ta-title');
    if (ta.type === 'bill' && !ta.accounts) taLoadAccounts();
    return;
  }
  const pick = e.target.closest('[data-ta-pick]');
  if (pick) { ta.picker = pick.dataset.taPick; taRender(); return; }
  if (e.target.closest('[data-ta-focus-title]')) { const ti = taEl.querySelector('#ta-title'); if (ti) ti.focus(); return; }
  const lv = e.target.closest('[data-ta-level]');
  if (lv) { ta.f.importance = Number(lv.dataset.taLevel); taRender(); return; }
  if (e.target.closest('[data-ta-clearday]')) { ta.f.todoDay = ''; taRender(); return; }
  const sw = e.target.closest('.ta-switch');
  if (sw) {
    if (sw.id === 'ta-allday') ta.f.allDay = !ta.f.allDay;
    else if (sw.id === 'ta-logpaid') ta.f.logOnPaid = !ta.f.logOnPaid;
    taRender();
    return;
  }
  const opt = e.target.closest('[data-ta-val]');
  if (opt) {
    const raw = opt.dataset.taVal;
    const f = ta.f;
    const p = ta.picker;
    if (p === 'repeat') f.repeat = raw;
    else if (p === 'alert') f.alert = raw === 'null' ? null : Number(raw);
    else if (p === 'billalert') { f.billAlert = raw; f.alertTouched = true; } else if (p === 'account') f.payFrom = raw;
    else f.list = raw;
    ta.picker = null;
    taRender();
    return;
  }
  if (e.target.closest('[data-ta-newlist]')) {
    const name = taEl.querySelector('#ta-newlist').value.trim();
    if (!name) return;
    ta.f.list = name.slice(0, 40);
    ta.picker = null;
    taRender();
  }
});
taEl.addEventListener('input', (e) => {
  if (!ta) return;
  const f = ta.f;
  const id = e.target.id;
  if (id === 'ta-title') f.title = e.target.value;
  else if (id === 'ta-details') f.details = e.target.value;
  else if (id === 'ta-note') f.note = e.target.value;
  else if (id === 'ta-amount') {
    f.amount = e.target.value.replace(/[^0-9.]/g, '').replace(/^(\d*\.?\d*).*$/, '$1');
    e.target.value = taMoney(f.amount);
    e.target.style.width = `${Math.max(1, e.target.value.length) + 0.3}ch`;
  }
  if (ta.error) { ta.error = ''; const er = taEl.querySelector('#ta-error'); if (er) er.hidden = true; }
});
taEl.addEventListener('change', (e) => {
  if (!ta) return;
  const f = ta.f;
  const id = e.target.id;
  const val = e.target.value;
  if (!val) return;
  if (id === 'ta-start-date' || id === 'ta-start-time') {
    // Moving the start keeps the length (an hour by default).
    const len = f.allDay ? 0 : Math.max(15, Math.round((new Date(taAtIso(f.ed, f.et)) - new Date(taAtIso(f.sd, f.st))) / 60000)) || 60;
    if (id.endsWith('date')) f.sd = val; else f.st = val;
    if (f.allDay) { if (f.ed < f.sd) f.ed = f.sd; } else { const e2 = taShift(f.sd, f.st, len); f.ed = e2.ymd; f.et = e2.hm; }
  } else if (id === 'ta-end-date') f.ed = val;
  else if (id === 'ta-end-time') f.et = val;
  else if (id === 'ta-rem-date') f.rd = val;
  else if (id === 'ta-rem-time') f.rt = val;
  else if (id === 'ta-todo-date') f.todoDay = val;
  else if (id === 'ta-due-date') f.due = val;
  else return;
  taRender();
});
document.addEventListener('keydown', (e) => {
  if (!ta || taEl.hidden) return;
  if (e.key === 'Escape') { if (ta.picker) { ta.picker = null; taRender(); } else closeTasksSheet(); }
  if (e.key === 'Enter' && e.target.id === 'ta-title' && taEl.contains(e.target)) { e.preventDefault(); taSave(); }
});

// ---- Slot placeholder on the week and day grid (board 1) ----
function tvClearSlot() {
  if (!tv.slot) return;
  tv.slot = null;
  tv.el.week.querySelector('.tv-slot-ph')?.remove();
}
// The Event sheet opened from a slot tap is shorter (CSS data-slot) so the dashed
// placeholder stays visible above it: scroll it just under the sticky header.
function tvShowSlot() {
  const ph = tv.el.week.querySelector('.tv-slot-ph');
  if (!ph || !ta) return;
  const band = tv.el.band.getBoundingClientRect();
  const r = ph.getBoundingClientRect();
  window.scrollBy(0, r.top - band.bottom - 8);
}
function tvSlotHtml(days) {
  const s = tv.slot;
  const n = days.length;
  const ci = s ? days.indexOf(s.ymd) : -1;
  if (ci < 0) return '';
  return `<div class="tv-slot-ph" aria-hidden="true" style="left:calc(${(ci * 100) / n}% + 1px);width:calc(${100 / n}% - 2px);top:${TV_TOP + s.h * TV_PX}px;height:${TV_PX}px"></div>`;
}
tv.el.week.addEventListener('click', (e) => {
  if (tv.swiped || e.target.closest('.tv-block')) return;
  const cols = tv.el.week.querySelector('.tv-cols');
  if (!cols || !cols.contains(e.target)) return;
  const days = tvDays();
  const r = cols.getBoundingClientRect();
  const ci = Math.min(days.length - 1, Math.max(0, Math.floor(((e.clientX - r.left) / r.width) * days.length)));
  const grid = tv.el.week.querySelector('.tv-grid').getBoundingClientRect();
  const h = Math.min(23, Math.max(0, Math.floor((e.clientY - grid.top - TV_TOP) / TV_PX)));
  tv.slot = { ymd: days[ci], h };
  tvRenderGrid(days, tvMoneyDays());
  openTasksSheet({ type: 'event', ymd: days[ci], hm: tvHm(h * 60) });
});

// ---- Hooks: every old entry point now opens this sheet ----
// The + on Tasks: an event on the calendar, a to-do on the To-dos page.
// eslint-disable-next-line no-func-assign
openTasksAddMenu = function openTasksAddMenuSheet() {
  if (tv.mode === 'todos') openTasksSheet({ type: 'todo' });
  else openTasksSheet({ type: 'event', ymd: tvSel() });
};
// eslint-disable-next-line no-func-assign
openTaskModal = function openTaskSheet(reminder = null) {
  if (reminder) openTasksSheet({ reminder });
  else openTasksSheet({ type: 'reminder', ymd: tvSel() });
};
// eslint-disable-next-line no-func-assign
openNoteModal = function openNoteSheet(note = null) {
  if (note) openTasksSheet({ note });
  else openTasksSheet({ type: 'note', ymd: tvSel() });
};
