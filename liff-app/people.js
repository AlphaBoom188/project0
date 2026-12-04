// People: money owed between you and one friend outside a group ("Ann owes
// you ฿450" / "You owe Ann ฿450"; /api/ious, migration 035). Shown under
// Home › LINE groups and on the Groups page. Added here or by forwarding a
// chat to Muek. Settled with a slip photo or by hand (Undo reopens it).
const people = {
  homeWrap: document.getElementById('home-people'),
  homeList: document.getElementById('home-people-list'),
  pageList: document.getElementById('people-page-list'),
  pageEmpty: document.getElementById('people-empty'),
  modal: document.getElementById('iou-modal'),
  title: document.getElementById('iou-title'),
  form: document.getElementById('iou-form'),
  name: document.getElementById('iou-name'),
  amount: document.getElementById('iou-amount'),
  note: document.getElementById('iou-note'),
  due: document.getElementById('iou-due'),
  remind: document.getElementById('iou-remind'),
  remindRow: document.getElementById('iou-remind-row'),
  error: document.getElementById('iou-error'),
  slipInput: document.getElementById('iou-slip-input'),
  editing: null,
  direction: 'they_owe_me',
  slipFor: null,
  available: true,
};

const iouLabel = (i) => (i.direction === 'they_owe_me' ? `${i.person_name} owes you` : `You owe ${i.person_name}`);
const iouShortDate = (ymd) => new Date(`${ymd}T12:00:00Z`).toLocaleDateString('en-GB', { day: 'numeric', month: 'short', timeZone: 'Asia/Bangkok' });

function iouRowHtml(i, idx) {
  const initial = escapeHtml((i.person_name || '?').trim().charAt(0).toUpperCase() || '?');
  const meta = [i.note, i.due_date ? `By ${iouShortDate(i.due_date)}` : '', i.reminder_id ? 'Reminder set' : '', i.source === 'forward' ? 'From a forwarded chat' : ''].filter(Boolean).join(' · ') || 'Tap to settle';
  const cls = i.direction === 'they_owe_me' ? 'paid' : 'unpaid';
  return `<li class="row iou-row" role="button" tabindex="0" data-i="${idx}">
    <span class="cat-tile member-initial" aria-hidden="true">${initial}</span>
    <span class="row-main"><span class="row-title">${escapeHtml(iouLabel(i))}</span><span class="row-meta">${escapeHtml(meta)}</span></span>
    <span class="row-end"><span class="row-value bill-status-pill ${cls}">${escapeHtml(formatBaht(i.amount))}</span></span>
  </li>`;
}

function renderIouList(list, rows) {
  list.innerHTML = rows.map(iouRowHtml).join('');
  list.querySelectorAll('.iou-row').forEach((row) => onActivate(row, () => openIouSheet(rows[Number(row.dataset.i)])));
}

async function loadIous() {
  const data = await cachedGet(`/ious/${lineUserId}`);
  people.available = !data.migration_needed;
  return data;
}

// Home: the LINE groups section also shows when only People has something.
const baseRenderHomeGroups = renderHomeGroups;
renderHomeGroups = async function renderHomeGroupsWithPeople() {
  const [groupsResult, iousResult] = await Promise.allSettled([baseRenderHomeGroups(), loadIous()]);
  const open = iousResult.status === 'fulfilled' ? iousResult.value.open : [];
  const groupCount = el.groupsList.children.length;
  people.homeWrap.hidden = open.length === 0;
  el.groupsList.hidden = groupCount === 0;
  el.homeGroups.hidden = groupCount === 0 && open.length === 0;
  renderIouList(people.homeList, open.slice(0, 5));
  if (groupsResult.status === 'rejected' && !open.length) throw groupsResult.reason;
};

const baseLoadGroupsTab = loadGroupsTab;
loadGroupsTab = async function loadGroupsTabWithPeople() {
  const [, iousResult] = await Promise.allSettled([baseLoadGroupsTab(), loadIous()]);
  if (iousResult.status !== 'fulfilled') return;
  const { open, settled } = iousResult.value;
  document.getElementById('people-section').hidden = !people.available;
  people.pageList.hidden = open.length + settled.length === 0;
  people.pageEmpty.hidden = open.length + settled.length > 0;
  renderIouList(people.pageList, open);
  // Settled in the last 30 days, under the open ones.
  people.pageList.insertAdjacentHTML('beforeend', settled.map((i) => `<li class="row iou-row is-settled">
    <span class="cat-tile member-initial" aria-hidden="true">${escapeHtml((i.person_name || '?').charAt(0).toUpperCase())}</span>
    <span class="row-main"><span class="row-title">${escapeHtml(iouLabel(i))}</span><span class="row-meta">Settled${i.settled_method === 'slip' ? ' with a slip' : ''}</span></span>
    <span class="row-end"><span class="row-value bill-status-pill settled">${escapeHtml(formatBaht(i.amount))}</span></span>
  </li>`).join(''));
};

const refreshPeople = () => {
  if (currentTab === 'groups') loadGroupsTab().catch(() => {});
  renderHomeGroups().catch(() => {});
};

// "Show my QR": your PromptPay QR for exactly what they owe, to save and send
// in the chat (PayKit). Without payment details it points to Payment details.
function iouPayAction(i) {
  const pp = currentUser && currentUser.promptpay_id;
  const bankNo = currentUser && currentUser.bank_account_no;
  if (!pp && !bankNo) return { icon: 'qr-code', title: 'Show my QR', hint: 'Add PromptPay in Payment details first', run: () => openSettingsPage('paydetails') };
  return { icon: 'qr-code', title: 'Show my QR', hint: `${formatBaht(i.amount)} to your PromptPay${pp ? '' : ' (bank details only)'}`, run: () => openIouPay(i) };
}
function openIouPay(i) {
  const pp = currentUser.promptpay_id;
  document.getElementById('iou-pay-title').textContent = `${i.person_name} pays you ${formatBaht(i.amount)}`;
  PayKit.mount(document.getElementById('iou-paykit'), {
    payload: pp ? PayKit.payload(pp, i.amount) : null, amount: i.amount, payee: currentUser.display_name || '', promptpayId: pp,
    bank: currentUser.bank_account_no ? { name: currentUser.bank_name, accountName: currentUser.bank_account_name, number: currentUser.bank_account_no } : null,
    full: true, toast: (title) => showToast({ title }),
  });
  document.getElementById('iou-pay-modal').hidden = false;
}
document.getElementById('iou-pay-close').addEventListener('click', () => { document.getElementById('iou-pay-modal').hidden = true; });

function openIouSheet(i) {
  const owesMe = i.direction === 'they_owe_me';
  openActionSheet({
    title: iouLabel(i),
    summaryHtml: `<p class="summary-amount">${formatBaht(i.amount)}</p><p class="summary-sub">${escapeHtml([i.note, i.due_date ? `Pay back by ${iouShortDate(i.due_date)}` : ''].filter(Boolean).join(' · ') || (owesMe ? 'Money owed to you' : 'Money you owe'))}</p>`,
    actions: [
      owesMe ? iouPayAction(i) : null,
      { icon: 'image', title: 'Settled with a slip', hint: owesMe ? 'Attach the transfer slip they sent' : 'Attach your transfer slip', sync: true, run: () => { people.slipFor = i; people.slipInput.value = ''; people.slipInput.click(); } },
      { icon: 'check', title: 'Mark settled', hint: 'Paid another way', run: () => settleIou(i) },
      i.reminder_id ? null : { icon: 'bell', title: 'Remind me', hint: i.due_date ? `09:00 on ${iouShortDate(i.due_date)}` : 'Tomorrow at 09:00', run: () => remindIou(i) },
      { icon: 'pencil', title: 'Edit', hint: 'Name, amount, date', run: () => openIouModal(i) },
      { icon: 'trash', title: 'Delete', hint: 'Remove it and its reminder', danger: true, run: () => deleteIou(i) },
    ].filter(Boolean),
  });
}

async function settleIou(i, imageBase64 = null) {
  try {
    await apiRequest(`/ious/${lineUserId}/${i.id}/settle`, { method: 'POST', body: JSON.stringify(imageBase64 ? { image_base64: imageBase64 } : {}) });
    showToast({ title: 'Settled', description: `${iouLabel(i)} ${formatBaht(i.amount)}${imageBase64 ? ' · slip saved' : ''}`, undo: async () => {
      await apiRequest(`/ious/${lineUserId}/${i.id}/reopen`, { method: 'POST' });
      showToast({ title: 'Open again', description: iouLabel(i) });
      refreshPeople();
    } });
  } catch (error) {
    showToast({ title: 'Couldn’t settle it', description: plainError(error), kind: 'warn' });
  }
  refreshPeople();
}

people.slipInput.addEventListener('change', async () => {
  const file = people.slipInput.files && people.slipInput.files[0];
  const i = people.slipFor;
  if (!file || !i) return;
  try {
    const blob = await resizeImageToJpegBlob(file, 1280, 0.75);
    const { base64 } = await blobToBase64AndHash(blob);
    await settleIou(i, base64);
  } catch (error) {
    showToast({ title: 'Couldn’t read that photo', description: plainError(error), kind: 'warn' });
  }
});

async function remindIou(i) {
  try {
    await apiRequest(`/ious/${lineUserId}/${i.id}/remind`, { method: 'POST', body: JSON.stringify({}) });
    showToast({ title: 'Reminder set', description: i.due_date ? `09:00 on ${iouShortDate(i.due_date)}` : 'Tomorrow at 09:00. Find it in Tasks.' });
  } catch (error) {
    showToast({ title: 'Couldn’t set the reminder', description: plainError(error), kind: 'warn' });
  }
  refreshPeople();
}

async function deleteIou(i) {
  try {
    await apiRequest(`/ious/${lineUserId}/${i.id}`, { method: 'DELETE' });
    showToast({ title: 'Deleted', description: iouLabel(i), undo: async () => {
      await apiRequest(`/ious/${lineUserId}`, { method: 'POST', body: JSON.stringify({ person_name: i.person_name, direction: i.direction, amount: Number(i.amount), note: i.note, due_date: i.due_date }) });
      showToast({ title: 'Restored', description: iouLabel(i) });
      refreshPeople();
    } });
  } catch (error) {
    showToast({ title: 'Couldn’t delete it', description: plainError(error), kind: 'warn' });
  }
  refreshPeople();
}

function setIouDirection(dir) {
  people.direction = dir;
  people.form.querySelectorAll('[data-iou-dir]').forEach((b) => b.setAttribute('aria-selected', String(b.dataset.iouDir === dir)));
}

function openIouModal(i = null) {
  if (!people.available) {
    showToast({ title: 'People isn’t ready yet', description: 'This needs a server update first.', kind: 'warn' });
    return;
  }
  people.editing = i;
  people.title.textContent = i ? 'Edit' : 'Add someone';
  setIouDirection(i ? i.direction : 'they_owe_me');
  people.name.value = i ? i.person_name : '';
  people.amount.value = i ? String(Number(i.amount)) : '';
  people.note.value = i ? i.note || '' : '';
  people.due.value = i ? i.due_date || '' : '';
  people.remind.checked = false;
  people.remindRow.hidden = Boolean(i);
  people.error.hidden = true;
  people.modal.hidden = false;
  people.name.focus();
}

people.form.querySelectorAll('[data-iou-dir]').forEach((b) => b.addEventListener('click', () => setIouDirection(b.dataset.iouDir)));
document.getElementById('iou-cancel').addEventListener('click', () => { people.modal.hidden = true; });
document.getElementById('home-people-add').addEventListener('click', () => openIouModal());
document.getElementById('people-add').addEventListener('click', () => openIouModal());

people.form.addEventListener('submit', async (event) => {
  event.preventDefault();
  const amount = Number(String(people.amount.value).replace(/,/g, ''));
  const body = { person_name: people.name.value.trim(), direction: people.direction, amount, note: people.note.value.trim() || null, due_date: people.due.value || null };
  if (!body.person_name) return showModalError(people.error, 'Add a name.');
  if (!(amount > 0)) return showModalError(people.error, 'Enter an amount above ฿0.');
  const save = document.getElementById('iou-save');
  save.disabled = true;
  try {
    const editing = people.editing;
    if (editing) await apiRequest(`/ious/${lineUserId}/${editing.id}`, { method: 'PUT', body: JSON.stringify(body) });
    else await apiRequest(`/ious/${lineUserId}`, { method: 'POST', body: JSON.stringify({ ...body, remind: people.remind.checked }) });
    people.modal.hidden = true;
    showToast({ title: editing ? 'Saved' : 'Added', description: `${iouLabel(body)} ${formatBaht(amount)}${!editing && people.remind.checked ? ' · reminder set' : ''}` });
    refreshPeople();
  } catch (error) {
    showModalError(people.error, error.message);
  } finally {
    save.disabled = false;
  }
});
