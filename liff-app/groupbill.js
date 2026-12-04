// New bill from the app (MUEK_REDESIGN_HANDOFF.md 2.12b "Outside the chat"):
// one form with In a group | In a chat; total; split equally (a people
// stepper in a chat); "I'm not in this bill"; Paid to (PromptPay ••last 4);
// Pay by (default 7 days).
//   In a group: "Choose a group" -> Which group? (GET /groups/:u/postable,
//   search, "Group not here?" -> Add Muek to a group) -> POST
//   /groups/:u/:group_id/bills, and the bot posts the normal bill card there.
//   In a chat: "Choose who to send to" -> Check before sending (the exact card
//   friends get, an optional note) -> a shared bill (POST /bills) sent with
//   liff.shareTargetPicker, each friend paying on the public pay page.
// Loaded after financial.js; shares app.js globals.

const gb = { mode: 'group', people: 2, built: false, groups: [], note: '' };

function gbBuild() {
  if (gb.built) return;
  gb.built = true;
  const wrap = document.createElement('div');
  wrap.innerHTML = `<div id="newbill-modal" class="modal modal-full" hidden>
    <div class="modal-content newbill-sheet">
      <h2 class="sheet-title">New bill</h2>
      <div class="seg" role="tablist" aria-label="Where">
        <button type="button" role="tab" data-gb-mode="group" aria-selected="true">In a group</button>
        <button type="button" role="tab" data-gb-mode="chat" aria-selected="false">In a chat</button>
      </div>
      <label class="field">What for<input type="text" id="gb-title" maxlength="100" placeholder="Dinner" autocomplete="off" /></label>
      <label class="field">Total<input type="number" inputmode="decimal" id="gb-total" min="0" step="0.01" placeholder="0" /></label>
      <div class="gb-row" id="gb-people-row" hidden>
        <span class="row-main"><span class="row-title">Split equally</span><span class="row-meta" id="gb-each"></span></span>
        <span class="gb-stepper"><button type="button" class="icon-button" id="gb-minus" aria-label="One person fewer">−</button><span id="gb-people" aria-live="polite">2</span><button type="button" class="icon-button" id="gb-plus" aria-label="One person more">+</button></span>
      </div>
      <p class="group-hint" id="gb-group-hint">Split equally with everyone in the group. Other splits: send it in the group chat, like “+ข้าว 600 @Ann”.</p>
      <label class="toggle-row gb-toggle"><span>I'm not in this bill<span class="toggle-sub">You paid, but don't take a share</span></span><input type="checkbox" role="switch" id="gb-not-me" /></label>
      <div class="gb-row"><span class="row-main"><span class="row-title">Paid to</span><span class="row-meta" id="gb-paid-to"></span></span><button type="button" class="link-button" id="gb-payment-edit">Change</button></div>
      <label class="field">Pay by<input type="date" id="gb-due" /></label>
      <p class="modal-error" id="gb-error" hidden></p>
      <div class="newbill-foot">
        <button type="button" class="btn btn-lg" id="gb-next">Choose a group</button>
        <button type="button" class="btn btn-ghost btn-block" id="gb-cancel">Cancel</button>
      </div>
    </div>
  </div>
  <div id="whichgroup-modal" class="modal modal-full" hidden>
    <div class="modal-content">
      <h2 class="sheet-title">Which group?</h2>
      <label class="search-field"><span class="sr-only">Search groups</span><input type="search" id="gb-group-search" placeholder="Search groups" autocomplete="off" /></label>
      <ul class="card card-flush sheet-card row-list" id="gb-group-list"></ul>
      <button type="button" class="link-button gb-invite" id="gb-invite">Group not here? Invite Muek to a LINE group</button>
      <p class="modal-error" id="gb-group-error" hidden></p>
      <div class="modal-actions"><button type="button" class="secondary-button" id="gb-group-cancel">Back</button></div>
    </div>
  </div>
  <div id="addmuek-modal" class="modal" hidden>
    <div class="modal-content">
      <h2 class="sheet-title">Add Muek to a group</h2>
      <ol class="gb-steps">
        <li><strong>Open the group</strong> in LINE and tap the menu at the top right.</li>
        <li><strong>Invite</strong>, then choose Muek from your friends.</li>
        <li><strong>Send “+ข้าว 600”</strong> in the group, or come back here and pick it.</li>
      </ol>
      <div class="modal-actions">
        <button type="button" class="secondary-button" id="addmuek-close">Close</button>
        <button type="button" class="btn" id="addmuek-done">I've added Muek</button>
      </div>
    </div>
  </div>
  <div id="checksend-modal" class="modal" hidden>
    <div class="modal-content">
      <h2 class="sheet-title">Check before sending</h2>
      <p class="group-hint">This is what each friend gets in LINE.</p>
      <div class="card gb-preview" id="gb-preview"></div>
      <label class="field">Note (optional)<input type="text" id="gb-note" maxlength="80" placeholder="Thanks for lunch" autocomplete="off" /></label>
      <p class="modal-error" id="gb-send-error" hidden></p>
      <div class="modal-actions">
        <button type="button" class="secondary-button" id="gb-send-back">Back</button>
        <button type="button" class="btn" id="gb-send">Choose who to send to</button>
      </div>
    </div>
  </div>`;
  while (wrap.firstElementChild) document.body.appendChild(wrap.firstElementChild);
  if (typeof addSheetCloseButtons === 'function') addSheetCloseButtons();
  for (const b of document.querySelectorAll('[data-gb-mode]')) b.addEventListener('click', () => gbSetMode(b.dataset.gbMode));
  document.getElementById('gb-total').addEventListener('input', gbRender);
  document.getElementById('gb-not-me').addEventListener('change', gbRender);
  document.getElementById('gb-minus').addEventListener('click', () => { gb.people = Math.max(2, gb.people - 1); gbRender(); });
  document.getElementById('gb-plus').addEventListener('click', () => { gb.people = Math.min(50, gb.people + 1); gbRender(); });
  document.getElementById('gb-cancel').addEventListener('click', () => { document.getElementById('newbill-modal').hidden = true; });
  document.getElementById('gb-payment-edit').addEventListener('click', () => { document.getElementById('newbill-modal').hidden = true; openSettingsPage('paydetails'); });
  document.getElementById('gb-next').addEventListener('click', gbNext);
  document.getElementById('gb-group-cancel').addEventListener('click', () => { document.getElementById('whichgroup-modal').hidden = true; });
  document.getElementById('gb-group-search').addEventListener('input', gbRenderGroups);
  document.getElementById('gb-invite').addEventListener('click', () => { document.getElementById('addmuek-modal').hidden = false; });
  document.getElementById('addmuek-close').addEventListener('click', () => { document.getElementById('addmuek-modal').hidden = true; });
  document.getElementById('addmuek-done').addEventListener('click', async () => {
    document.getElementById('addmuek-modal').hidden = true;
    getCache.clear();
    if (!document.getElementById('whichgroup-modal').hidden || !document.getElementById('newbill-modal').hidden) await gbOpenGroups();
    else if (currentTab === 'groups') loadGroupsTab();
  });
  document.getElementById('gb-send-back').addEventListener('click', () => { document.getElementById('checksend-modal').hidden = true; });
  document.getElementById('gb-note').addEventListener('input', gbRenderPreview);
  document.getElementById('gb-send').addEventListener('click', gbSendToChat);
}

const gbTotal = () => Math.round((Number(document.getElementById('gb-total').value) || 0) * 100) / 100;
const gbTitle = () => document.getElementById('gb-title').value.trim();
const gbShare = () => {
  const n = gb.people - (document.getElementById('gb-not-me').checked ? 0 : 0);
  return n > 0 ? Math.round((gbTotal() / n) * 100) / 100 : 0;
};
const gbDueLabel = () => {
  const v = document.getElementById('gb-due').value;
  if (!v) return '';
  const d = new Date(`${v}T12:00:00Z`);
  return d.toLocaleDateString('en-US', { weekday: 'short', day: 'numeric', month: 'short', timeZone: 'UTC' });
};

function gbSetMode(mode) {
  gb.mode = mode;
  for (const b of document.querySelectorAll('[data-gb-mode]')) b.setAttribute('aria-selected', String(b.dataset.gbMode === mode));
  gbRender();
}

function gbRender() {
  const chat = gb.mode === 'chat';
  document.getElementById('gb-people-row').hidden = !chat;
  document.getElementById('gb-group-hint').hidden = chat;
  document.getElementById('gb-people').textContent = String(gb.people);
  // In a chat the stepper counts everyone sharing, you included unless "I'm not in this bill".
  const notMe = document.getElementById('gb-not-me').checked;
  const friends = notMe ? gb.people : gb.people - 1;
  document.getElementById('gb-each').textContent = gbTotal() > 0 ? `${formatBaht(gbShare())} each · ${friends} friend${friends === 1 ? '' : 's'} pay` : `${gb.people} people`;
  const pp = currentUser && currentUser.promptpay_id ? String(currentUser.promptpay_id).replace(/\D/g, '') : '';
  const bk = currentUser && currentUser.bank_account_no ? PayKit.findBank(currentUser.bank_name) : null;
  const bankBit = currentUser && currentUser.bank_account_no ? `${bk ? bk.short : 'Bank'} ••${String(currentUser.bank_account_no).slice(-4)}` : '';
  document.getElementById('gb-paid-to').textContent = [pp ? `PromptPay ••${pp.slice(-4)}` : '', bankBit].filter(Boolean).join(' · ') || 'No PromptPay yet: add it so friends can scan to pay';
  document.getElementById('gb-payment-edit').textContent = pp || bankBit ? 'Change' : 'Add';
  document.getElementById('gb-next').textContent = chat ? 'Choose who to send to' : 'Choose a group';
  document.getElementById('gb-next').disabled = !(gbTotal() > 0) || !gbTitle();
}
document.addEventListener('input', (e) => { if (e.target && e.target.id === 'gb-title') gbRender(); });

function openNewGroupBill({ amount = null, title = '', mode = 'group' } = {}) {
  gbBuild();
  document.getElementById('gb-title').value = title || '';
  document.getElementById('gb-total').value = amount || '';
  document.getElementById('gb-not-me').checked = false;
  document.getElementById('gb-error').hidden = true;
  const due = new Date(Date.now() + 7 * 86400000 + 7 * 3600000).toISOString().slice(0, 10);
  document.getElementById('gb-due').value = due;
  document.getElementById('gb-due').min = bangkokYmd();
  gb.people = 2;
  gbSetMode(mode);
  document.getElementById('newbill-modal').hidden = false;
}

async function gbNext() {
  if (gb.mode === 'chat') {
    gbRenderPreview();
    document.getElementById('checksend-modal').hidden = false;
    return;
  }
  await gbOpenGroups();
}

async function gbOpenGroups() {
  const modal = document.getElementById('whichgroup-modal');
  const err = document.getElementById('gb-group-error');
  err.hidden = true;
  try {
    const r = await apiRequest(`/groups/${lineUserId}/postable`);
    gb.groups = r.groups || [];
  } catch (error) {
    err.textContent = plainError(error);
    err.hidden = false;
    gb.groups = [];
  }
  if (!gb.groups.length && err.hidden) {
    document.getElementById('addmuek-modal').hidden = false;
    return;
  }
  document.getElementById('gb-group-search').value = '';
  gbRenderGroups();
  modal.hidden = false;
}

function gbRenderGroups() {
  const q = document.getElementById('gb-group-search').value.trim().toLowerCase();
  const list = gb.groups.filter((g) => !q || (g.name || '').toLowerCase().includes(q));
  const ul = document.getElementById('gb-group-list');
  ul.innerHTML = list.map((g) => `<li><button type="button" class="row" data-gb-group="${escapeHtml(g.group_id)}"><span class="cat-tile" aria-hidden="true">${lucide('users', 18)}</span><span class="row-main"><span class="row-title">${escapeHtml(g.name || 'LINE group')}</span><span class="row-meta">${g.member_count} member${g.member_count === 1 ? '' : 's'}</span></span><span class="row-chev" aria-hidden="true">${lucide('chevron-right', 18)}</span></button></li>`).join('') || '<li class="row"><span class="row-meta">No group matches.</span></li>';
  ul.querySelectorAll('[data-gb-group]').forEach((b) => b.addEventListener('click', () => gbPostToGroup(b.dataset.gbGroup)));
}

async function gbPostToGroup(groupId) {
  const g = gb.groups.find((x) => x.group_id === groupId);
  const err = document.getElementById('gb-group-error');
  err.hidden = true;
  try {
    await apiRequest(`/groups/${lineUserId}/${groupId}/bills`, {
      method: 'POST',
      body: JSON.stringify({ description: gbTitle(), amount: gbTotal(), split: 'equal', include_me: !document.getElementById('gb-not-me').checked, due_date: document.getElementById('gb-due').value || undefined }),
    });
    document.getElementById('whichgroup-modal').hidden = true;
    document.getElementById('newbill-modal').hidden = true;
    getCache.clear();
    showToast({ title: `Posted in ${g ? g.name : 'the group'}`, description: `${gbTitle()} · ${formatBaht(gbTotal())}. Muek tags who owes.` });
    if (currentTab === 'groups') loadGroupsTab();
  } catch (error) {
    err.textContent = plainError(error);
    err.hidden = false;
  }
}

function gbRenderPreview() {
  const name = (currentUser && currentUser.display_name) || 'You';
  const note = document.getElementById('gb-note')?.value.trim() || '';
  const due = gbDueLabel();
  document.getElementById('gb-preview').innerHTML = `<p class="row-meta">From ${escapeHtml(name.split(/\s+/)[0])}${due ? ` · by ${escapeHtml(due)}` : ''}</p>
    <p class="gb-preview-title">${escapeHtml(gbTitle() || 'Bill')} · ${formatBaht(gbShare())}</p>
    ${note ? `<p class="gb-preview-note">“${escapeHtml(note)}”</p>` : ''}
    <span class="btn btn-sm gb-preview-pay">Pay ${formatBaht(gbShare())} · PromptPay</span>`;
}

// In a chat: a shared bill with one place per friend, sent as a card to the
// chats the user picks; each friend opens the public pay page.
async function gbSendToChat() {
  const err = document.getElementById('gb-send-error');
  err.hidden = true;
  const notMe = document.getElementById('gb-not-me').checked;
  const friends = notMe ? gb.people : gb.people - 1;
  if (friends < 1) { err.textContent = 'Add at least one friend.'; err.hidden = false; return; }
  if (!liff.isApiAvailable || !liff.isApiAvailable('shareTargetPicker')) { err.textContent = 'Sending to chats works inside LINE. Open Muek from LINE and try again.'; err.hidden = false; return; }
  const share = gbShare();
  try {
    const participants = Array.from({ length: friends }, (_, i) => ({ display_name: `Friend ${i + 1}` }));
    if (!notMe) participants.unshift({ display_name: (currentUser && currentUser.display_name) || 'Me' });
    const r = await apiRequest(`/bills/${lineUserId}`, { method: 'POST', body: JSON.stringify({ title: gbTitle(), total_amount: gbTotal(), split_type: 'equal', participants }) });
    const bill = r.bill;
    // One shared link: /b/ shows the preview, then the pay page lists who's on it.
    const url = `${location.origin}/b/${encodeURIComponent(bill.id)}`;
    const note = document.getElementById('gb-note').value.trim();
    const name = ((currentUser && currentUser.display_name) || 'A friend').split(/\s+/)[0];
    const due = gbDueLabel();
    const card = {
      type: 'flex',
      altText: `${gbTitle()} · ${formatBaht(share)}`.slice(0, 400),
      contents: { type: 'bubble', size: 'kilo', body: { type: 'box', layout: 'vertical', paddingAll: '16px', spacing: 'sm', contents: [
        { type: 'text', text: `From ${name}${due ? ` · by ${due}` : ''}`, size: 'xs', color: '#5C5F64' },
        { type: 'text', text: `${gbTitle()} · ${formatBaht(share)}`, weight: 'bold', size: 'md', color: '#303236', wrap: true },
        ...(note ? [{ type: 'text', text: `“${note}”`, size: 'sm', color: '#5C5F64', wrap: true }] : []),
      ] }, footer: { type: 'box', layout: 'vertical', paddingAll: '12px', paddingTop: '0px', contents: [{ type: 'button', style: 'primary', color: '#303236', height: 'sm', action: { type: 'uri', label: `Pay ${formatBaht(share)} · PromptPay`.slice(0, 40), uri: url } }] } },
    };
    const res = await liff.shareTargetPicker([card]);
    document.getElementById('checksend-modal').hidden = true;
    document.getElementById('newbill-modal').hidden = true;
    if (res) showToast({ title: 'Bill sent', description: `${gbTitle()} · ${formatBaht(share)} each` });
    else showToast({ title: 'Saved, not sent', description: 'Find it in Account › Shared bills to send later.', kind: 'warn' });
    getCache.clear();
  } catch (error) {
    err.textContent = plainError(error);
    err.hidden = false;
  }
}

// Entry points: Split a bill offers it first; the Groups page empty state.
const baseOpenSplitSheet = openSplitSheet;
// eslint-disable-next-line no-func-assign
openSplitSheet = function openSplitSheetWithGroups({ amount = null, title = '' } = {}) {
  baseOpenSplitSheet({ amount, title });
  const list = document.getElementById('action-sheet-list');
  const mk = (icon, t, hint, mode) => {
    const b = document.createElement('button');
    b.type = 'button';
    b.className = 'row';
    b.innerHTML = `<span class="cat-tile" aria-hidden="true">${lucide(icon, 20)}</span><span class="row-main"><span class="row-title">${escapeHtml(t)}</span><span class="row-meta">${escapeHtml(hint)}</span></span>`;
    b.addEventListener('click', () => { document.getElementById('action-sheet').hidden = true; openNewGroupBill({ amount, title, mode }); });
    return b;
  };
  list.prepend(mk('split', 'Send to friends in a chat', 'Each friend gets a card with their share', 'chat'));
  list.prepend(mk('users', 'In a LINE group', 'Muek posts it and tags who owes', 'group'));
};
const groupsEmpty = document.getElementById('groups-empty');
if (groupsEmpty) {
  const b = document.createElement('button');
  b.type = 'button';
  b.className = 'btn btn-sm';
  b.id = 'groups-add-muek';
  b.textContent = 'Add Muek to a group';
  b.addEventListener('click', () => { gbBuild(); document.getElementById('addmuek-modal').hidden = false; });
  groupsEmpty.appendChild(b);
}
