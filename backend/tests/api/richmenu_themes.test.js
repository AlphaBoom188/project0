// Rich menu themes (config/richmenu.js THEMES): one menu pair per theme with
// per-theme aliases and switch targets, same cell bounds, an image per menu.
const fs = require('fs');
const { BASE, BACKEND } = require('../lib');
const cfg = require(`${BACKEND}/config/richmenu.js`);

let failures = 0;
const assert = (c, l) => { console.log(`${c ? 'PASS' : 'FAIL'}: ${l}`); if (!c) failures += 1; };

const menus = cfg.buildMenus('1234567890-abcdefgh', 'x');
assert(cfg.THEME_NAMES.join() === 'light,dark', 'themes: light, dark');
assert(menus.map((m) => m.alias).join() === 'money-light,tasks-light,money-dark,tasks-dark', 'aliases per theme');
const bounds = (m) => JSON.stringify(m.body.areas.map((a) => a.bounds));
for (const theme of cfg.THEME_NAMES) {
  const mine = menus.filter((m) => m.theme === theme);
  assert(mine.length === 2 && mine.every((m) => m.body.areas[0].action.richMenuAliasId === `tasks-${theme}` && m.body.areas[1].action.richMenuAliasId === `money-${theme}`), `${theme}: tab switches stay in the theme`);
  assert(mine.every((m) => m.body.name.includes(`-${theme}-`) && m.body.name.startsWith(cfg.NAME_PREFIX)), `${theme}: menu names carry the theme`);
  assert(mine.every((m) => fs.existsSync(m.image) && m.image.endsWith(`${m.key}-${theme}.png`) && fs.statSync(m.image).size < 1024 * 1024), `${theme}: images exist under 1 MB`);
}
assert(bounds(menus[0]) === bounds(menus[2]) && bounds(menus[1]) === bounds(menus[3]) && menus[0].body.areas.length === 9, 'cell bounds identical across themes');
assert(cfg.aliasFor(cfg.DEFAULT_MENU, cfg.DEFAULT_THEME) === 'money-light', 'default menu is light Financial');
assert(cfg.LEGACY_ALIASES.join() === 'money,tasks', 'legacy aliases are cleaned on deploy');

// Endpoint (no LINE call for test_ users).
const call = (u, body) => fetch(`${BASE}/api/users/${u}/theme`, { method: 'PUT', headers: { 'Content-Type': 'application/json' }, body: JSON.stringify(body) }).then(async (r) => ({ status: r.status, body: await r.json().catch(() => ({})) }));
const U = `test_theme_${Date.now().toString(36)}`;
(async () => {
  try {
    await fetch(`${BASE}/api/users`, { method: 'POST', headers: { 'Content-Type': 'application/json' }, body: JSON.stringify({ line_user_id: U, display_name: 'Theme Test' }) });
    let r = await call(U, { theme: 'blue' });
    assert(r.status === 400, `an unknown theme is refused (got ${r.status})`);
    r = await call(U, {});
    assert(r.status === 400, 'a missing theme is refused');
    r = await call(U, { theme: 'dark' });
    assert(r.status === 200 && r.body.linked === false && r.body.reason === 'test user', 'test_ user: no LINE call');
    assert(/rateLimit\('rich-menu-theme'/.test(fs.readFileSync(`${BACKEND}/routes/userRoutes.js`, 'utf8')), 'endpoint is rate limited');
    let last;
    for (let i = 0; i < 32; i += 1) last = await call(U, { theme: 'light' });
    assert(last.status === 429, `rate limit kicks in (got ${last.status})`);
  } finally {
    await fetch(`${BASE}/api/users/${U}`, { method: 'DELETE', headers: { 'Content-Type': 'application/json' }, body: JSON.stringify({ confirm: 'DELETE' }) }).catch(() => {});
  }
  process.exit(failures ? 1 : 0);
})();
