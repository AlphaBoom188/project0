// LINE profile pictures for the avatar stack on group bill cards
// (services/groupBillFlex.js). Lookup order: in-memory cache (24 h; failed
// lookups 1 h), then line_group_members.picture_url (migration 033), then
// LINE's group/room member profile API. Never blocks a card for more than
// ~2 s in total: whatever arrives later still fills the cache for next time,
// and anyone without a picture gets initials. Only HTTPS LINE CDN URLs are
// kept, so no other domain can reach a Flex image url. Works without the
// column: the first "no such column" error turns the DB part off.
const supabase = require('../config/supabase');
const line = require('./lineMessagingClient');
const { isLinePicture } = require('./groupBillFlex');

const DAY = 86400000;
const FAILED_TTL = 3600000;
const BUDGET_MS = 2000;
const MAX_ENTRIES = 5000;
const cache = new Map(); // `${groupId}:${userId}` -> { url, at, ttl }
let columnMissing = false;

const isMissingColumn = (e) => !!e && (e.code === '42703' || e.code === 'PGRST204' || /picture_url/.test(e.message || ''));
const key = (groupId, userId) => `${groupId}:${userId}`;
// LINE room ids start with R, group ids with C.
const sourceTypeOf = (groupId) => (String(groupId).startsWith('R') ? 'room' : 'group');

function remember(groupId, userId, url, ttl = DAY) {
  if (cache.size >= MAX_ENTRIES) cache.delete(cache.keys().next().value);
  cache.set(key(groupId, userId), { url: isLinePicture(url) ? url : null, at: Date.now(), ttl });
}

async function readStored(groupId, ids) {
  const { data, error } = await supabase.from('line_group_members').select('line_user_id, picture_url').eq('group_id', groupId).in('line_user_id', ids);
  if (error) {
    if (isMissingColumn(error)) columnMissing = true;
    else console.warn(`[group] stored member pictures unavailable (${error.message})`);
    return new Map();
  }
  return new Map((data || []).filter((r) => isLinePicture(r.picture_url)).map((r) => [r.line_user_id, r.picture_url]));
}

function store(groupId, userId, url) {
  if (columnMissing) return;
  supabase.from('line_group_members').update({ picture_url: url }).eq('group_id', groupId).eq('line_user_id', userId)
    .then(({ error }) => { if (error && isMissingColumn(error)) columnMissing = true; }, () => {});
}

async function lookup(groupId, userId) {
  if (typeof line.getGroupMemberProfile !== 'function') return undefined;
  const profile = await line.getGroupMemberProfile(sourceTypeOf(groupId), groupId, userId);
  if (!profile) return undefined; // failed: retry in an hour
  return isLinePicture(profile.pictureUrl) ? profile.pictureUrl : null;
}

// -> Map(userId -> https picture URL), only for those with a picture in time.
async function memberPictures(groupId, userIds, { budgetMs = BUDGET_MS } = {}) {
  const out = new Map();
  const ids = [...new Set(userIds || [])].filter(Boolean);
  if (!groupId || !ids.length) return out;
  const now = Date.now();
  let missing = [];
  for (const id of ids) {
    const hit = cache.get(key(groupId, id));
    if (hit && now - hit.at < hit.ttl) { if (hit.url) out.set(id, hit.url); } else missing.push(id);
  }
  if (!missing.length) return out;
  const work = (async () => {
    if (!columnMissing) {
      const stored = await readStored(groupId, missing);
      for (const [id, url] of stored) { remember(groupId, id, url); out.set(id, url); }
      missing = missing.filter((id) => !stored.has(id));
    }
    await Promise.all(missing.map(async (id) => {
      const url = await lookup(groupId, id);
      if (url === undefined) { remember(groupId, id, null, FAILED_TTL); return; }
      remember(groupId, id, url);
      if (url) { out.set(id, url); store(groupId, id, url); }
    }));
  })().catch((error) => console.warn(`[group] member pictures failed (${error.message})`));
  let timer;
  await Promise.race([work, new Promise((resolve) => { timer = setTimeout(resolve, budgetMs); })]);
  clearTimeout(timer);
  return new Map(out);
}

module.exports = { memberPictures, isLinePicture, _cache: cache, _reset: () => { cache.clear(); columnMissing = false; } };
