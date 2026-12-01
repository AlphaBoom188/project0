// Screen states (board MuekStates; MUEK_REDESIGN_HANDOFF.md 2.10):
//   - Offline: adding an entry still works. The entry waits on this phone
//     ("Waiting to sync"), the offline bar counts what's waiting, and it is
//     sent as soon as the phone is back online ("Synced n entries"). Its
//     Undo removes it from the queue. Anything else that needs the network
//     says so when tapped (apiRequest's own error).
//   - Loading: grey skeleton rows in the final layout (History, Tasks
//     Schedule, Home Today) instead of spinners, until the first render.
// Loaded last; shares app.js globals.

const SYNC_KEY = 'pendingSync';
const readQueue = () => { try { return JSON.parse(localStorage.getItem(SYNC_KEY) || '[]'); } catch { return []; } };
const writeQueue = (q) => { try { localStorage.setItem(SYNC_KEY, JSON.stringify(q)); } catch { /* private mode */ } };
const isOfflineError = (e) => navigator.onLine === false || /^Network error/.test(String(e && e.message));
// Only new entries wait: other writes need the server's answer.
const queueable = (path, options) => (options.method || 'GET').toUpperCase() === 'POST' && new RegExp(`^/transactions/${lineUserId}$`).test(path);

function updateSyncBar() {
  const bar = document.getElementById('offline-bar');
  if (!bar) return;
  const n = readQueue().length;
  if (navigator.onLine === false) {
    bar.textContent = n ? `You’re offline. ${n} entr${n === 1 ? 'y is' : 'ies are'} waiting to sync.` : 'You’re offline. New entries are saved on this phone and sync when you’re back.';
  }
}

const baseApiRequest = apiRequest;
// eslint-disable-next-line no-func-assign
apiRequest = async function apiRequestWithOfflineQueue(path, options = {}) {
  // Undo of an entry that never left the phone: drop it from the queue.
  if ((options.method || '').toUpperCase() === 'DELETE' && /\/transactions\/[^/]+\/pending-/.test(path)) {
    const id = path.split('/').pop();
    writeQueue(readQueue().filter((x) => x.id !== id));
    updateSyncBar();
    return { success: true };
  }
  if (!queueable(path, options)) return baseApiRequest(path, options);
  try {
    if (navigator.onLine === false) throw new Error('Network error: offline');
    return await baseApiRequest(path, options);
  } catch (error) {
    if (!isOfflineError(error)) throw error;
    const body = JSON.parse(options.body || '{}');
    const id = `pending-${Date.now().toString(36)}${Math.random().toString(36).slice(2, 6)}`;
    writeQueue([...readQueue(), { id, path, body, at: new Date().toISOString() }]);
    updateSyncBar();
    // Shaped like the server's answer so the Saved toast and Undo work.
    const categories = body.category_id ? (getCache.get(`/categories/${lineUserId}?type=${body.type}`) || {}).categories : null;
    const cat = categories ? categories.find((c) => c.id === body.category_id) : null;
    return { success: true, pending: true, transaction: { ...body, id, amount: Number(body.amount), categories: cat ? { name: cat.name } : null, description: body.description ? `${body.description}` : 'Waiting to sync' } };
  }
};

let syncing = false;
async function flushSyncQueue() {
  if (syncing || navigator.onLine === false) return;
  const queue = readQueue();
  if (!queue.length) return;
  syncing = true;
  let sent = 0;
  const left = [];
  for (const item of queue) {
    try {
      await baseApiRequest(item.path, { method: 'POST', body: JSON.stringify(item.body) });
      sent += 1;
    } catch (error) {
      // Still offline: keep it. A real rejection (e.g. a deleted category) is dropped and reported.
      if (isOfflineError(error)) left.push(item);
      else showToast({ title: 'One waiting entry couldn’t be saved', description: plainError(error), kind: 'warn' });
    }
  }
  writeQueue(left);
  syncing = false;
  updateSyncBar();
  if (sent) {
    getCache.clear();
    showToast({ title: `Synced ${sent} entr${sent === 1 ? 'y' : 'ies'}`, description: 'Saved while you were offline.' });
    TAB_LOADERS[currentTab]().catch(() => {});
  }
}
window.addEventListener('online', () => setTimeout(flushSyncQueue, 500));
window.addEventListener('offline', updateSyncBar);
// Entries left from an earlier visit go out once the app is up.
setTimeout(flushSyncQueue, 4000);
updateSyncBar();

// The Saved toast says when an entry is only on this phone.
const baseToastSavedEntry = toastSavedEntry;
// eslint-disable-next-line no-func-assign
toastSavedEntry = function toastSavedEntryOffline(t, budgetAlert, eventAlerts) {
  if (t && String(t.id).startsWith('pending-')) {
    showToast({ title: `Waiting to sync · ${formatBaht(t.amount)}`, description: 'Saved on this phone. It syncs when you’re back online.', undo: async () => { await apiRequest(`/transactions/${lineUserId}/${t.id}`, { method: 'DELETE' }); showToast({ title: 'Entry removed' }); } });
    return;
  }
  return baseToastSavedEntry(t, budgetAlert, eventAlerts);
};

// ---- Loading skeletons (first render only) ----
function skeletonRows(n, cls = '') {
  return Array.from({ length: n }, () => `<li class="row skeleton-row ${cls}" aria-hidden="true"><span class="skeleton skeleton-tile"></span><span class="row-main"><span class="skeleton skeleton-line"></span><span class="skeleton skeleton-line short"></span></span><span class="skeleton skeleton-amount-sm"></span></li>`).join('');
}
function showSkeleton(id, n) {
  const target = document.getElementById(id);
  if (target && !target.children.length) {
    target.hidden = false;
    target.setAttribute('aria-busy', 'true');
    target.innerHTML = skeletonRows(n);
  }
}
const firstLoads = { transactions: 'txn-full-list', tasks: 'tasks-schedule' };
for (const [tab, id] of Object.entries(firstLoads)) {
  const base = TAB_LOADERS[tab];
  TAB_LOADERS[tab] = async (...args) => {
    showSkeleton(id, 6);
    try { return await base(...args); } finally { document.getElementById(id)?.removeAttribute('aria-busy'); }
  };
}
