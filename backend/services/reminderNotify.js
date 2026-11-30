// LINE messages for reminders: the push itself (with Done / Snooze / Stop
// quick replies) and the replies to those buttons. Pushes count against the
// Official Account's message quota (a group push: once per member).
const { pushMessages } = require('./lineMessagingClient');
const m = require('./reminderMath');

const postback = (label, action, id) => ({
  type: 'action',
  action: { type: 'postback', label, data: `rem=${action}&id=${id}`, displayText: label },
});

function quickReply(r) {
  const items = [postback('Done', 'done', r.id), postback(`Snooze ${m.SNOOZE_MIN} min`, 'snooze', r.id)];
  if (r.importance > 0 || r.repeat !== 'none') items.push(postback('Stop reminding', 'stop', r.id));
  return { items };
}

// Text of a push. kind: 'first' | 'followup' | 'last' (reminderMath.pushKind).
// Follow-ups count down (MUEK_VOICE_AND_GUARDRAILS.md section 1): each says
// when the next one comes, and the last one says it's the last.
function pushText(r, kind, { lang = 'en', now = new Date() } = {}) {
  const { say } = require('./voice');
  if (kind === 'followup') {
    const next = m.nextFollowup(r, now);
    if (next) return say('rem.followup', lang, { title: r.title, next: new Date(next.getTime() + 7 * 3600000).toISOString().slice(11, 16) });
    return say('rem.last', lang, { title: r.title });
  }
  if (kind === 'last') return say('rem.last', lang, { title: r.title });
  const lines = [`Reminder: ${r.title}`];
  if (r.details) lines.push(r.details);
  if (m.REPEAT_LABEL[r.repeat]) lines.push(m.REPEAT_LABEL[r.repeat]);
  return lines.join('\n');
}

// The reminder card (board LineAssetsV2 "Reminder"): title and time only;
// context "Reminder · Must not miss · 15:00". 1:1: Done · Snooze · Stop as
// quick replies. Groups: no quick replies (everyone sees them), so the card
// carries a Done button and the tag goes in a separate message.
function reminderCard(r, { lang = 'en', group = false } = {}) {
  const { bubble, muted, withQuick } = require('./lineCards');
  const { say } = require('./voice');
  const level = r.importance === 2 ? (lang === 'en' ? 'Must not miss' : 'ห้ามพลาด') : r.importance === 1 ? (lang === 'en' ? 'Important' : 'สำคัญ') : null;
  const time = r.remind_at ? new Date(new Date(r.remind_at).getTime() + 7 * 3600000).toISOString().slice(11, 16) : null;
  const context = [say('rem.context', lang, { time: '' }).replace(/\s*·\s*$/, ''), level, time].filter(Boolean).join(' · ');
  const body = [r.details && muted(r.details, { margin: 'md', size: 'sm' }), m.REPEAT_LABEL[r.repeat] && muted(m.REPEAT_LABEL[r.repeat], { margin: 'sm' })].filter(Boolean);
  const msg = bubble({ icon: 'bell', context, title: r.title, body, alt: `Reminder: ${r.title}` });
  if (group) {
    msg.contents.footer = { type: 'box', layout: 'vertical', paddingAll: '12px', paddingTop: '0px', contents: [{ type: 'button', style: 'primary', color: '#303236', height: 'sm', action: { type: 'postback', label: lang === 'en' ? 'Done' : 'เสร็จแล้ว', data: `rem=done&id=${r.id}`, displayText: lang === 'en' ? 'Done' : 'เสร็จแล้ว' } }] };
    return msg;
  }
  return { ...msg, quickReply: quickReply(r) };
}

// -> { to, messages }. Group reminders @mention the people they're for (or
// whoever set them), in a tag message after the card.
function buildPush(r, kind, { lang = 'en', now = new Date() } = {}) {
  if (!r.group_id) {
    if (kind === 'first') return { to: r.line_user_id, messages: [reminderCard(r, { lang })] };
    return { to: r.line_user_id, messages: [{ type: 'text', text: pushText(r, kind, { lang, now }), quickReply: quickReply(r) }] };
  }
  const ids = [...new Set(r.mention_ids.length ? r.mention_ids : [r.line_user_id])].slice(0, 20);
  const substitution = {};
  ids.forEach((id, i) => { substitution[`m${i}`] = { type: 'mention', mentionee: { type: 'user', userId: id } }; });
  const prefix = ids.map((_, i) => `{m${i}}`).join(' ');
  const text = pushText(r, kind, { lang, now });
  const tag = { type: 'textV2', text: `${prefix} ${text.replace(/[{}]/g, '')}`, substitution };
  return { to: r.group_id, messages: kind === 'first' ? [reminderCard(r, { lang, group: true }), tag] : [tag] };
}

async function push(r, kind, now = new Date()) {
  const lang = r.group_id ? (require('./voice').langOf(r.title)) : await require('./userLanguage').get(r.line_user_id);
  const { to, messages } = buildPush(r, kind, { lang, now });
  await pushMessages(to, messages);
}

// Reply after a button tap or an app action.
function actionReply(action, r, now = new Date()) {
  const next = r.repeat !== 'none' && r.remind_at ? ` Next: ${m.formatWhen(r.remind_at, now)}.` : '';
  switch (action) {
    case 'done': return `Done: ${r.title}.${next}`;
    case 'stop': return `Okay, no more reminders for "${r.title}" this time.${next}`;
    case 'snooze': {
      // "at 09:25", "tomorrow at 00:10" (a snooze late at night), "on Fri 27 Nov at 09:00"
      const when = m.formatWhen(r.next_fire_at, now);
      const at = when.replace(/^(Today|Tomorrow) /, '');
      return `Okay, I'll remind you again ${when.startsWith('Today') ? `at ${at}` : when.startsWith('Tomorrow') ? `tomorrow at ${at}` : `on ${when.replace(/ (\d{2}:\d{2})$/, ' at $1')}`}.`;
    }
    default: return 'Okay.';
  }
}

// "Reminder set" confirmation line.
function setReply(r, now = new Date()) {
  const when = r.remind_at ? m.formatWhen(r.remind_at, now) : 'no time (on your to-do list)';
  const extra = [m.REPEAT_LABEL[r.repeat], r.importance === 2 ? 'Must not miss' : r.importance === 1 ? 'Important' : null].filter(Boolean);
  return `Reminder set: ${r.title}\n${when}${extra.length ? ` · ${extra.join(' · ')}` : ''}`;
}

module.exports = { buildPush, push, pushText, reminderCard, actionReply, setReply, quickReply };
