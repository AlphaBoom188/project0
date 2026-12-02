// LINE group / room events for group bills (migrations 016 + 019).
// lineWebhookController.js routes every event whose source is a group or room
// here, so group chatter never reaches the 1:1 expense parser.
//
// The bot stays quiet unless addressed: exact command words, or an expense
// starting with "+" / @mentioning the bot (services/groupSplitMath.js).
// Anyone who sends any message joins the group's member list silently.
//
// Each expense is a bill (owner decision 2026-11-19, KhunThong-style): the
// person who paid asks everyone else for their share; people pay through the
// LIFF app (PromptPay QR / bank transfer + slip) and the owner confirms.
const { replyText, replyMessages } = require('../services/lineMessagingClient');
const ledger = require('../services/groupLedger');
const notify = require('../services/groupBillNotify');
const { parseGroupMessage, stripMentions } = require('../services/groupSplitMath');
const reminders = require('./lineReminderHandler');
const { allow, LIMITS } = require('../services/rateLimit');
const { cancelledCard, welcomeCard } = require('../services/groupBillFlex');
const { say, langOf } = require('../services/voice');

const baht = (n) => `฿${Number(n).toLocaleString('en-US', { minimumFractionDigits: 2, maximumFractionDigits: 2 })}`;

const HELP = [
  'I collect shared bills in this group.',
  'Paid for everyone? Send "+ข้าว 600" (split with everyone here) or "+taxi 300 @Ann @Bo" (only those mentioned). I post a bill card; each person taps Pay, transfers by PromptPay or bank, and sends the slip. You confirm it in the app.',
  'Reminders: "เตือน พรุ่งนี้ 9 โมง ประชุม @Ann" (or "remind ...") and I\'ll remind the people you mention here.',
  'Commands: "bills" (who still owes), "reminders" (what\'s set here), "rank" (fastest payers this month), "undo" (cancel your last open bill), "members", "join".',
  'Everyone who sends a message here is included in new bills.',
].join('\n');

const groupCache = new Map();
async function getGroup(groupId, sourceType) {
  const cached = groupCache.get(groupId);
  if (cached && Date.now() - cached.at < 10 * 60 * 1000) return cached.group;
  const group = await ledger.ensureGroup(groupId, sourceType);
  groupCache.set(groupId, { group, at: Date.now() });
  return group;
}

const groupIdOf = (source) => source.groupId || source.roomId;

// Mentioned people (not the bot). LINE only includes userId when the person
// allows it; otherwise match the mention text against known members' names.
// -> { ids, unresolved: [text] }
async function resolveMentions(event, group, sourceType) {
  const text = event.message.text || '';
  const mentionees = (event.message.mention && event.message.mention.mentionees) || [];
  const ids = [];
  const unresolved = [];
  let members = null;
  for (const m of mentionees) {
    if (m.isSelf || m.type === 'all') continue;
    if (m.userId) {
      await ledger.ensureMember(group.group_id, sourceType, m.userId);
      ids.push(m.userId);
      continue;
    }
    const label = text.slice(m.index, m.index + m.length).replace(/^@/, '').trim().toLowerCase();
    members ||= await ledger.listMembers(group.group_id);
    const match = members.find((mem) => (mem.display_name || '').toLowerCase() === label);
    if (match) ids.push(match.line_user_id);
    else unresolved.push(`@${label}`);
  }
  return { ids: [...new Set(ids)], unresolved };
}

async function handleExpense(event, group, sourceType, userId, parsed) {
  const { ids, unresolved } = await resolveMentions(event, group, sourceType);
  if (unresolved.length) {
    return replyText(event.replyToken, say('group.unknown', langOf(event.message.text), { names: unresolved.join(', ') }));
  }
  const members = await ledger.listMembers(group.group_id);
  const participantIds = ids.length ? [userId, ...ids] : members.map((m) => m.line_user_id);
  if (!participantIds.includes(userId)) participantIds.push(userId);
  const { bill } = await ledger.addBill({ group, payerId: userId, amount: parsed.amount, description: parsed.description, participantIds });
  if (participantIds.length === 1) {
    return replyText(event.replyToken, say('group.nobody', langOf(event.message.text)));
  }
  const names = await ledger.memberNames(group.group_id);
  const fresh = await ledger.getBill(bill.id);
  return replyMessages(event.replyToken, await notify.billMessages(fresh, names));
}

async function handleRemind(event, group) {
  const messages = await notify.digestMessages(group.group_id);
  if (!messages) return replyText(event.replyToken, say('group.square', langOf(event.message.text)));
  return replyMessages(event.replyToken, messages);
}

async function handleUndo(event, group, userId) {
  const bill = await ledger.lastOpenBillBy(group.group_id, userId);
  if (!bill) return replyText(event.replyToken, say('group.undo.nothing', langOf(event.message.text)));
  const names = await ledger.memberNames(group.group_id);
  const unpaid = bill.shares.filter((s) => s.line_user_id !== userId && !s.paid_at).reduce((sum, s) => sum + s.share, 0);
  const paidCount = bill.shares.filter((s) => s.line_user_id !== userId && s.paid_at).length;
  await ledger.cancelBill(bill);
  if (!paidCount) return replyText(event.replyToken, say('group.undo.none', langOf(bill.description), { title: bill.description || '', amount: baht(bill.amount).replace('.00', '') }));
  return replyMessages(event.replyToken, [cancelledCard({ bill, byName: notify.nameOf(names, userId), unpaid, paidCount })]);
}

async function handleGroupMessage(event) {
  const sourceType = event.source.type;
  const groupId = groupIdOf(event.source);
  const userId = event.source.userId;
  const group = await getGroup(groupId, sourceType);
  if (!userId) return; // LINE omits userId for some users; nothing to attribute
  const name = await ledger.ensureMember(groupId, sourceType, userId);
  if (event.message.type !== 'text') return;

  const mentionees = (event.message.mention && event.message.mention.mentionees) || [];
  const plain = stripMentions(event.message.text || '', mentionees);
  if (reminders.isGroupReminder(plain)) {
    const { ids } = await resolveMentions(event, group, sourceType);
    return reminders.handleGroupReminder(event, {
      groupId, userId, plain, mentionIds: ids,
      overLimit: () => !allow('text', userId, LIMITS.text.max, LIMITS.text.windowMs),
    });
  }
  const parsed = parseGroupMessage(event.message.text, mentionees);
  if (!parsed) return;
  if (parsed.kind === 'invalid') {
    return replyText(event.replyToken, say('group.no_amount', langOf(event.message.text)));
  }
  if (parsed.kind === 'expense') return handleExpense(event, group, sourceType, userId, parsed);

  switch (parsed.command) {
    case 'remind': return handleRemind(event, group);
    case 'reminders': return reminders.handleGroupList(event, groupId, langOf(event.message.text));
    case 'leaderboard': return replyMessages(event.replyToken, [await notify.leaderboardMessage(group.group_id)]);
    case 'paid': return replyText(event.replyToken, say('group.howpay', langOf(event.message.text)));
    case 'undo': return handleUndo(event, group, userId);
    case 'members': {
      const members = await ledger.listMembers(groupId);
      const lang = langOf(event.message.text);
      return replyText(event.replyToken, say('group.members', lang, { n: members.length, names: members.map((m) => m.display_name || say('group.member', lang, { id: m.line_user_id.slice(-4) })).join(', ') }));
    }
    case 'join':
      await ledger.ensureMember(groupId, sourceType, userId, { force: true });
      return replyText(event.replyToken, say('group.joined.me', langOf(event.message.text), { name: name || say('group.you', langOf(event.message.text)) }));
    default:
      return replyMessages(event.replyToken, [welcomeCard({ groupId, lang: langOf(event.message.text) === 'en' && /help/i.test(event.message.text) ? 'en' : 'th' })]);
  }
}

async function handleGroupEvent(event) {
  const groupId = groupIdOf(event.source);
  switch (event.type) {
    case 'join':
      groupCache.delete(groupId);
      await getGroup(groupId, event.source.type);
      return replyMessages(event.replyToken, [welcomeCard({ groupId, lang: 'th' })]);
    case 'leave':
      groupCache.delete(groupId);
      return ledger.deactivateGroup(groupId);
    case 'memberLeft':
      return Promise.all(((event.left && event.left.members) || []).filter((m) => m.userId).map((m) => ledger.markMemberLeft(groupId, m.userId)));
    case 'message':
      return handleGroupMessage(event);
    default:
      return; // memberJoined (they join by talking), postback, etc.
  }
}

module.exports = { handleGroupEvent, HELP, _groupCache: groupCache };
