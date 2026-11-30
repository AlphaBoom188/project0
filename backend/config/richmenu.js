// LINE rich menu v2 (board LineAssetsV2; MUEK_REDESIGN_HANDOFF.md 2.12): two
// tabs, Tasks | Financial, switched with rich menu aliases (ids stay
// `tasks` / `money`; Financial opens by default). Deployed by
// `node scripts/richmenu.js deploy` (never at server start). Images:
// backend/assets/richmenu/<key>.png, 2500x1686, under 1 MB, drawn by
// scripts/richmenu-art.js. Layout: a 282 px strip (Tasks · Financial · Open
// Muek on a dark block; 44 px tall on a 390 px phone) over a 3x2 grid of
// equal cells (833/833/834 x 702). The main action sits bottom-right, where
// the right thumb lands. Cut on purpose: Speak (LINE's mic already sends
// voice notes), Import slips (Account › Import), duplicate Open app cells.
const path = require('path');

const WIDTH = 2500;
const HEIGHT = 1686;
const STRIP = 282;
const TAB_W = 750;              // Tasks 0-750, Financial 750-1500
const OPEN_X = 1500;            // Open Muek 1500-2500
const COLS = [[0, 833], [833, 833], [1666, 834]];
const ROWS = [[STRIP, 702], [STRIP + 702, 702]];

const liffUrl = (liffId, query = '') => `https://liff.line.me/${liffId}${query ? `?${query}` : ''}`;
const uri = (label, liffId, query) => ({ type: 'uri', label, uri: liffUrl(liffId, query) });
const postback = (label, menu, displayText) => ({ type: 'postback', label, data: `menu=${menu}`, displayText });

// Cells left to right, top to bottom, with the art's title and hint.
function cells(liffId) {
  return {
    money: [
      { title: 'Scan receipt', hint: 'Receipt or slip', icon: 'camera', action: postback('Scan receipt', 'scan', 'Scan a receipt') },
      { title: 'Summary', hint: 'This cycle', icon: 'chart', action: postback('Summary', 'summary', 'Summary') },
      { title: 'Group bills', hint: 'Who owes whom', icon: 'users', action: uri('Group bills', liffId, 'tab=groups') },
      { title: 'Bills due', hint: 'Next 7 days', icon: 'calendar', action: uri('Bills due', liffId, 'tab=budgets&open=subscriptions') },
      { title: 'History', hint: 'Recent entries', icon: 'list', action: uri('History', liffId, 'tab=transactions') },
      { title: 'Add expense', hint: 'Or type it in chat', icon: 'plus', main: true, action: uri('Add expense', liffId, 'action=add') },
    ],
    tasks: [
      { title: 'Today', hint: 'Due and planned', icon: 'sun', action: postback('Today', 'today', 'Today') },
      { title: 'To-dos', hint: 'Still open', icon: 'check', action: uri('To-dos', liffId, 'tab=tasks&open=todos') },
      { title: 'Calendar', hint: 'This week', icon: 'calendar', action: uri('Calendar', liffId, 'tab=tasks&view=week') },
      { title: 'Note', hint: 'Saved to Tasks', icon: 'note', action: uri('Note', liffId, 'tab=tasks&action=note') },
      { title: 'Search', hint: 'Tasks and notes', icon: 'search', action: uri('Search', liffId, 'tab=tasks&open=search') },
      { title: 'Add reminder', hint: 'Or type it in chat', icon: 'bell', main: true, action: uri('Add reminder', liffId, 'tab=tasks&action=add') },
    ],
  };
}

const MENU_KEYS = ['money', 'tasks']; // money (Financial) is the default
const DEFAULT_MENU = 'money';
const NAME_PREFIX = 'expense-tracker-';
const TAB_LABEL = { tasks: 'Tasks', money: 'Financial' };

// -> [{ key, alias, image, body, cells }] ready for POST /v2/bot/richmenu.
function buildMenus(liffId, stamp) {
  if (!liffId) throw new Error('LIFF_ID is not set');
  const all = cells(liffId);
  return MENU_KEYS.map((key) => {
    const areas = [
      { bounds: { x: 0, y: 0, width: TAB_W, height: STRIP }, action: { type: 'richmenuswitch', label: 'Tasks', richMenuAliasId: 'tasks', data: 'tab=tasks' } },
      { bounds: { x: TAB_W, y: 0, width: TAB_W, height: STRIP }, action: { type: 'richmenuswitch', label: 'Financial', richMenuAliasId: 'money', data: 'tab=money' } },
      { bounds: { x: OPEN_X, y: 0, width: WIDTH - OPEN_X, height: STRIP }, action: uri('Open Muek', liffId) },
    ];
    all[key].forEach((cell, i) => {
      const [x, width] = COLS[i % 3];
      const [y, height] = ROWS[Math.floor(i / 3)];
      areas.push({ bounds: { x, y, width, height }, action: cell.action });
    });
    return {
      key,
      alias: key,
      image: path.join(__dirname, '..', 'assets', 'richmenu', `${key}.png`),
      cells: all[key],
      body: { size: { width: WIDTH, height: HEIGHT }, selected: true, name: `${NAME_PREFIX}${key}-${stamp}`, chatBarText: 'Menu', areas },
    };
  });
}

module.exports = { buildMenus, MENU_KEYS, DEFAULT_MENU, NAME_PREFIX, TAB_LABEL, WIDTH, HEIGHT, STRIP, TAB_W, OPEN_X, COLS, ROWS, liffUrl };
