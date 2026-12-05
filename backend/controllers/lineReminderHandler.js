// Reminders, to-dos and notes in LINE chat (migration 020).
//
// 1:1 chat: "พรุ่งนี้ 9 โมง เตือนประชุม" (typed or spoken) -> a Confirm/Cancel
// card -> saved. "note ..." / "จด ..." saves a note straight away.
// "reminders" lists what's coming up.
// Groups: "เตือน ..." / "remind ..." sets a group reminder at once (with a
// Cancel button), @mentioning whoever the message mentions.
// Pushes carry Done / Snooze / Stop quick replies; their postbacks land here
// from both 1:1 and group chats.
const { replyText, replyMessages, replyConfirmationCard } = require('../services/lineMessagingClient');
const store = require('../services/reminderStore');
const notify = require('../services/reminderNotify');
const pending = require('../services/pendingConfirmations');
const { parseReminderText, looksLikeReminder } = require('../services/reminderParser');
const { formatWhen, repeatLabel } = require('../services/reminderMath');
const { say, langOf } = require('../services/voice');
const userLang = require('../services/userLanguage');
const { getBangkokYmd } = require('../services/bangkokDay');
const { isUuid } = require('../services/uuid');

const TODAY_COMMANDS = new Set(['today', 'วันนี้', 'สรุปวันนี้', 'briefing', 'morning']);
const LIST_COMMANDS = new Set(['reminders', 'reminder', 'todo', 'to-do', 'todos', 'เตือน', 'รายการเตือน', 'เตือนอะไรบ้าง']);
const NOTE_RE = /^(?:note|notes|จด|จดไว้|โน้ต|บันทึก)\s*[:：]?\s+([\s\S]+)$/i;

function log(...args) {
  console.log('[reminders]', ...args);
}

// Upcoming list for a chat reply: overdue, then the next 10, then to-dos.
function listText(reminders, now = new Date(), { heading = null, lang = 'en' } = {}) {
  const open = reminders.filter((r) => r.status === 'open');
  if (!open.length) return say('rem.list.none', lang);
  heading = heading || say('rem.list.heading', lang);
  const timed = open.filter((r) => r.remind_at).sort((a, b) => new Date(a.remind_at) - new Date(b.remind_at)).slice(0, 10);
  const todos = open.filter((r) => !r.remind_at).slice(0, 10);
  const lines = [];
  if (timed.length) lines.push(`${heading}:`, ...timed.map((r) => `- ${formatWhen(r.remind_at, now, lang)}  ${r.title}${new Date(r.remind_at) < now ? ` (${say('rem.list.overdue', lang)})` : ''}`));
  if (todos.length) lines.push(...(lines.length ? [''] : []), `${say('rem.list.todo', lang)}:`, ...todos.map((r) => `- ${r.title}`));
  return lines.join('\n');
}

// 1:1 text (typed, or a voice transcript). -> true when handled here.
async function handlePersonalText(event, lineUserId, text, { heard = null, overLimit = () => false, lang = null } = {}) {
  const trimmed = text.trim();
  lang = lang || langOf(trimmed);
  if (['report', 'รายงาน', 'รายงานเดือน', 'monthly report'].includes(trimmed.toLowerCase())) {
    const { loadReport, reportText } = require('../services/monthlyReport');
    await replyText(event.replyToken, reportText(await loadReport(lineUserId), lang));
    return true;
  }
  if (TODAY_COMMANDS.has(trimmed.toLowerCase())) {
    const { loadBriefing } = require('../services/briefing');
    const { text } = await loadBriefing(lineUserId, new Date(), { lang });
    await replyText(event.replyToken, text || say('today.none', lang));
    return true;
  }
  if (LIST_COMMANDS.has(trimmed.toLowerCase())) {
    const now = new Date();
    const all = await store.listForUser(lineUserId, { fromISO: now.toISOString(), toISO: now.toISOString() });
    await replyText(event.replyToken, listText(all.filter((r) => !r.group_id), now, { lang }));
    return true;
  }
  const note = NOTE_RE.exec(trimmed);
  if (note) {
    const { note: saved, error } = await store.createNote(lineUserId, { body: note[1] }, getBangkokYmd());
    await replyText(event.replyToken, error ? error : say('note.saved', lang));
    if (saved) log('note saved', lineUserId);
    return true;
  }
  if (!looksLikeReminder(trimmed)) return false;
  if (overLimit()) return false; // the caller replies with the rate-limit message
  const now = new Date();
  const parsed = await parseReminderText(trimmed, now);
  if (!parsed.isReminder) return false; // e.g. "นัดกินข้าว 300" is an expense after all
  const token = pending.create({
    kind: 'reminder',
    lineUserId,
    title: parsed.title,
    remindAt: parsed.remindAt ? parsed.remindAt.toISOString() : null,
    repeat: parsed.repeat,
    importance: parsed.importance,
    category: parsed.category,
    lang,
  });
  log('reminder parsed', lineUserId, parsed.remindAt ? 'timed' : 'to-do');
  await replyConfirmationCard(event.replyToken, {
    title: say(parsed.remindAt ? 'rem.ask.timed' : 'rem.ask.todo', lang),
    rows: [
      ...(heard ? [{ label: say('rem.row.heard', lang), value: heard }] : []),
      { label: say('rem.row.remind', lang), value: parsed.title },
      { label: say('rem.row.when', lang), value: parsed.remindAt ? formatWhen(parsed.remindAt, now, lang) : say('rem.notime', lang) },
      ...(parsed.repeat !== 'none' ? [{ label: say('rem.row.repeat', lang), value: repeatLabel(parsed.repeat, lang) }] : []),
      ...(parsed.importance ? [{ label: say('rem.row.level', lang), value: say(`rem.level.${parsed.importance}`, lang) }] : []),
    ],
    lang,
    confirmLabel: say('qr.set_reminder', lang),
    confirmData: `action=confirm&token=${token}`,
    cancelData: `action=cancel&token=${token}`,
  });
  return true;
}

// Confirm tapped on a pending reminder card.
async function confirmPending(event, token, data) {
  const { reminder, error } = await store.createReminder(data.lineUserId, {
    title: data.title, remind_at: data.remindAt, repeat: data.repeat, importance: data.importance, category: data.category,
  });
  pending.remove(token);
  const lang = data.lang || (await userLang.get(data.lineUserId));
  if (error) return replyText(event.replyToken, say('rem.retry', lang));
  return replyText(event.replyToken, notify.setReply(reminder, new Date(), lang));
}

// Done / Snooze / Stop / Cancel buttons (data "rem=<action>&id=<uuid>").
async function handlePostback(event, params) {
  const action = params.get('rem');
  const id = params.get('id');
  const userId = event.source && event.source.userId;
  if (!isUuid(id) || !userId) return;
  const r = await store.getReminder(id);
  const inGroup = event.source && (event.source.type === 'group' || event.source.type === 'room');
  const lang = r && (inGroup || r.group_id) ? langOf(r.title) : await userLang.get(userId);
  if (!r) return replyText(event.replyToken, say('rem.deleted', lang));
  if (!store.canAct(r, userId)) return replyText(event.replyToken, say('rem.notyours', lang));
  if (action === 'cancel') {
    if (r.line_user_id !== userId) return replyText(event.replyToken, say('rem.cancel.notyours', lang));
    await store.deleteReminder(r.id);
    return replyText(event.replyToken, say('rem.cancelled', lang, { title: r.title }));
  }
  if (!['done', 'snooze', 'stop'].includes(action)) return;
  if (r.status === 'done') return replyText(event.replyToken, say('rem.already', lang, { title: r.title }));
  if (action === 'done' && r.kind === 'bill' && r.recurring_id && r.line_user_id === userId) {
    const paid = await require('../services/bills').markBillPaid(userId, r.recurring_id, { channel: 'line_chat' }).catch(() => null);
    if (paid) {
      if (paid.already) await store.act(r, 'done');
      return replyText(event.replyToken, say('billdue.paid', lang, { title: r.title }));
    }
  }
  const { reminder, error } = await store.act(r, action);
  if (error) return replyText(event.replyToken, error);
  return replyText(event.replyToken, notify.actionReply(action, reminder, new Date(), lang));
}

// Group: "เตือน ..." / "remind ..." (or the bot @mentioned with เตือน).
const GROUP_PREFIX = /^(?:เตือน|remind(?:\s+us|\s+me)?)(?=\s|$)\s*/i; // no \b: Thai letters are not \w
const isGroupReminder = (plain) => GROUP_PREFIX.test(plain) && plain.replace(GROUP_PREFIX, '').trim().length > 0;

async function handleGroupReminder(event, { groupId, userId, plain, mentionIds, overLimit = () => false }) {
  const lang = langOf(plain);
  if (overLimit()) return replyText(event.replyToken, say('rate.limited', lang));
  const now = new Date();
  const parsed = await parseReminderText(plain, now);
  if (!parsed.isReminder || !parsed.remindAt) {
    return replyText(event.replyToken, say('rem.group.when', lang));
  }
  const { reminder, error } = await store.createReminder(userId, {
    title: parsed.title, remind_at: parsed.remindAt.toISOString(), repeat: parsed.repeat, importance: parsed.importance, category: parsed.category,
  }, { groupId, mentionIds });
  if (error) return replyText(event.replyToken, say('rem.retry', lang));
  log('group reminder set', groupId);
  return replyMessages(event.replyToken, [{
    type: 'text',
    text: `${notify.setReply(reminder, now, lang)}${mentionIds.length ? `\n${say('rem.group.for', lang, { n: mentionIds.length })}` : ''}`,
    quickReply: { items: [{ type: 'action', action: { type: 'postback', label: say('qr.cancel_short', lang), data: `rem=cancel&id=${reminder.id}`, displayText: say('qr.cancel_reminder', lang) } }] },
  }]);
}

async function handleGroupList(event, groupId, lang = 'th') {
  const list = await store.listForGroup(groupId);
  return replyText(event.replyToken, list.length ? listText(list, new Date(), { heading: say('rem.list.group', lang), lang }) : say('rem.group.none', lang));
}

module.exports = { handlePersonalText, confirmPending, handlePostback, handleGroupReminder, handleGroupList, isGroupReminder, listText, NOTE_RE };
