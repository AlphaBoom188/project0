// Links the rich menu that matches the app's theme to one user
// (PUT /api/users/:u/theme). The menu id comes from the theme's Financial
// alias (money-light / money-dark), cached in memory for an hour.
const { THEME_NAMES, DEFAULT_MENU, aliasFor } = require('../config/richmenu');

const API = 'https://api.line.me/v2/bot';
const TTL_MS = 60 * 60 * 1000;
const cache = new Map(); // theme -> { id, at }

const headers = () => ({ Authorization: `Bearer ${process.env.LINE_MESSAGING_CHANNEL_ACCESS_TOKEN}` });

async function menuIdFor(theme) {
  const hit = cache.get(theme);
  if (hit && Date.now() - hit.at < TTL_MS) return hit.id;
  const res = await fetch(`${API}/richmenu/alias/${aliasFor(DEFAULT_MENU, theme)}`, { headers: headers(), signal: AbortSignal.timeout(10000) });
  if (!res.ok) throw Object.assign(new Error(`alias lookup ${res.status}`), { lineStatus: res.status });
  const { richMenuId } = await res.json();
  cache.set(theme, { id: richMenuId, at: Date.now() });
  return richMenuId;
}

// -> { linked, reason? }; throws on a LINE failure with .lineStatus (the route: 4xx -> 200 linked:false, else 502).
async function linkThemeMenu(lineUserId, theme) {
  if (!THEME_NAMES.includes(theme)) throw Object.assign(new Error('bad theme'), { status: 400 });
  if (String(lineUserId).startsWith('test_')) return { linked: false, reason: 'test user' };
  const id = await menuIdFor(theme);
  const res = await fetch(`${API}/user/${encodeURIComponent(lineUserId)}/richmenu/${id}`, { method: 'POST', headers: headers(), signal: AbortSignal.timeout(10000) });
  if (!res.ok) {
    cache.delete(theme); // a redeploy changes the id
    throw Object.assign(new Error(`link ${res.status}`), { lineStatus: res.status });
  }
  return { linked: true, theme };
}

module.exports = { linkThemeMenu };
