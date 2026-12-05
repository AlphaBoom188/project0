// Morning briefing (migration 023): today's reminders, calendar events,
// overdue items and open to-dos in one LINE message. buildBriefing is pure;
// loadBriefing gathers the rows for one user. Used by the 07:30 job
// (jobs/morningBriefing.js, opt-in) and the "today" chat command (a free reply).
const store = require('./reminderStore');
const { occurrencesBetween, kindOf } = require('./reminderMath');
const { bangkokParts, bangkokMidnight } = require('./bangkokDay');

const OFFSET = 7 * 3600 * 1000;
const hm = (iso) => new Date(new Date(iso).getTime() + OFFSET).toISOString().slice(11, 16);
const WD = ['Sunday', 'Monday', 'Tuesday', 'Wednesday', 'Thursday', 'Friday', 'Saturday'];
const MO = ['Jan', 'Feb', 'Mar', 'Apr', 'May', 'Jun', 'Jul', 'Aug', 'Sep', 'Oct', 'Nov', 'Dec'];
const WD_TH = ['วันอาทิตย์', 'วันจันทร์', 'วันอังคาร', 'วันพุธ', 'วันพฤหัสบดี', 'วันศุกร์', 'วันเสาร์'];
const MO_TH = ['ม.ค.', 'ก.พ.', 'มี.ค.', 'เม.ย.', 'พ.ค.', 'มิ.ย.', 'ก.ค.', 'ส.ค.', 'ก.ย.', 'ต.ค.', 'พ.ย.', 'ธ.ค.'];
const { say } = require('./voice');

// items: { timed: [{ at, title, importance, kind: 'reminder'|'event' }], allDay: [title],
//          overdue: [{ title, at }], todos: [title], bills: ['Netflix ฿419'] } -> text, or null when nothing's on.
function buildBriefing({ now, timed = [], allDay = [], overdue = [], todos = [], bills = [], lang = 'en' }) {
  if (!timed.length && !allDay.length && !overdue.length && !todos.length && !bills.length) return null;
  const { weekday, day, month } = bangkokParts(now);
  const date = lang === 'th' ? `${WD_TH[weekday]} ${day} ${MO_TH[month]}` : `${WD[weekday]} ${day} ${MO[month]}:`;
  const lines = [say('brief.hello', lang, { date })];
  const more = (n) => `- ${say('brief.more', lang, { n })}`;
  const level = (i) => (i === 2 || i === 1 ? ` (${say(`rem.level.${i}`, lang).toLowerCase()})` : '');
  if (timed.length || allDay.length) {
    lines.push('', say('brief.today', lang));
    allDay.slice(0, 5).forEach((t) => lines.push(`- ${say('brief.allday', lang)}  ${t}`));
    [...timed].sort((a, b) => new Date(a.at) - new Date(b.at)).slice(0, 10)
      .forEach((t) => lines.push(`- ${hm(t.at)}  ${t.title}${level(t.importance)}${t.kind === 'event' ? ` · ${say('brief.calendar', lang)}` : ''}`));
  }
  if (bills.length) {
    lines.push('', say('brief.bills', lang));
    bills.slice(0, 5).forEach((b) => lines.push(`- ${b}`));
    if (bills.length > 5) lines.push(more(bills.length - 5));
  }
  if (overdue.length) {
    lines.push('', say('brief.open', lang));
    overdue.slice(0, 5).forEach((o) => lines.push(`- ${o.title}`));
    if (overdue.length > 5) lines.push(more(overdue.length - 5));
  }
  if (todos.length) {
    lines.push('', say('brief.todo', lang, { n: todos.length }));
    todos.slice(0, 5).forEach((t) => lines.push(`- ${t}`));
    if (todos.length > 5) lines.push(more(todos.length - 5));
  }
  return lines.join('\n');
}

// -> { text, counts } for one user today (Bangkok). Calendar events only when
// connected; a calendar failure just leaves them out.
async function loadBriefing(lineUserId, now = new Date(), { withCalendar = true, lang = 'en' } = {}) {
  const { year, month, day } = bangkokParts(now);
  const from = bangkokMidnight(year, month, day);
  const to = bangkokMidnight(year, month, day + 1);
  const all = await store.listForUser(lineUserId, { fromISO: from.toISOString(), toISO: from.toISOString() });
  const open = all.filter((r) => r.status === 'open');
  const allDay = [];
  const timed = [];
  // Timed list: reminders and events (bills are in the bills list). A Muek all-day event goes to the all-day strip.
  open.filter((r) => ['reminder', 'event'].includes(kindOf(r))).forEach((r) => {
    if (kindOf(r) === 'event' && r.all_day) {
      const spans = r.repeat === 'none' ? r.remind_at && new Date(r.remind_at) < to && new Date(r.end_at || r.remind_at) > from : occurrencesBetween(r, from, to).length;
      if (spans) allDay.push(r.title);
      return;
    }
    occurrencesBetween(r, from, to).forEach((at) => timed.push({ at: at.toISOString(), title: r.title, importance: r.importance, kind: 'reminder' }));
  });
  // Overdue: reminders and dated to-dos only (never events or bills).
  const isOverdue = (r) => ['reminder', 'todo'].includes(kindOf(r)) && r.repeat === 'none' && r.remind_at && new Date(r.remind_at) < from;
  const overdue = open.filter(isOverdue).map((r) => ({ title: r.title, at: r.remind_at }));
  const todos = open.filter((r) => kindOf(r) === 'todo' && !isOverdue(r)).map((r) => r.title);
  if (withCalendar) {
    try {
      const gcal = require('./googleCalendar');
      if (await gcal.loadLink(lineUserId)) {
        const events = await gcal.listEvents(lineUserId, from.toISOString(), to.toISOString());
        events.forEach((e) => (e.all_day ? allDay.push(e.title) : timed.push({ at: e.start, title: e.title, kind: 'event' })));
      }
    } catch (error) {
      console.warn(`[briefing] calendar skipped (${error.message})`);
    }
  }
  let bills = [];
  try {
    const subs = require('./subscriptions');
    bills = subs.dueToday(await subs.loadOverview(lineUserId, now));
  } catch (error) {
    console.warn(`[briefing] bills skipped (${error.message})`);
  }
  return { text: buildBriefing({ now, timed, allDay, overdue, todos, bills, lang }), parts: { timed, allDay, overdue, todos, bills }, counts: { timed: timed.length, allDay: allDay.length, overdue: overdue.length, todos: todos.length, bills: bills.length } };
}

module.exports = { buildBriefing, loadBriefing };
