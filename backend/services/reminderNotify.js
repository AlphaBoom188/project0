// LINE messages for reminders: the push itself (with Done / Snooze / Stop
// quick replies) and the replies to those buttons. Pushes count against the
// Official Account's message quota (a group push: once per member).
const { pushMessages } = require('./lineMessagingClient');
const m = require('./reminderMath');

const { say } = require('./voice');

const postback = (label, action, id) => ({
  type: 'action',
  action: { type: 'postback', label, data: `rem=${action}&id=${id}`, displayText: label },
});

const isEvent = (r) => m.kindOf(r) === 'event';
const hm = (iso) => new Date(new Date(iso).getTime() + 7 * 3600000).toISOString().slice(11, 16);
// "15:00", or "All day" for an all-day event.
const whenOf = (r, lang) => (r.all_day ? say('brief.allday', lang) : hm(r.remind_at));

function quickReply(r, lang = 'en') {
  if (isEvent(r)) return { items: [postback(say('qr.snooze', lang, { min: m.SNOOZE_MIN }), 'snooze', r.id)] }; // events are never ticked done
  const items = [postback(say('qr.done', lang), 'done', r.id), postback(say('qr.snooze', lang, { min: m.SNOOZE_MIN }), 'snooze', r.id)];
  if (r.importance > 0 || r.repeat !== 'none') items.push(postback(say('qr.stop', lang), 'stop', r.id));
  return { items };
}
const levelLabel = (importance, lang) => (importance === 2 || importance === 1 ? say(`rem.level.${importance}`, lang) : null);

// Text of a push. kind: 'first' | 'followup' | 'last' (reminderMath.pushKind).
// Follow-ups count down (MUEK_VOICE_AND_GUARDRAILS.md section 1): each says
// when the next one comes, and the last one says it's the last.
function pushText(r, kind, { lang = 'en', now = new Date() } = {}) {
  if (kind === 'followup') {
    const next = m.nextFollowup(r, now);
    if (next) return say('rem.followup', lang, { title: r.title, next: new Date(next.getTime() + 7 * 3600000).toISOString().slice(11, 16) });
    return say('rem.last', lang, { title: r.title });
  }
  if (kind === 'last') return say('rem.last', lang, { title: r.title });
  if (isEvent(r)) return say('rem.event', lang, { title: r.title, when: whenOf(r, lang) });
  const lines = [say('rem.push', lang, { title: r.title })];
  if (r.details) lines.push(r.details);
  if (m.repeatLabel(r.repeat, lang)) lines.push(m.repeatLabel(r.repeat, lang));
  return lines.join('\n');
}

// The reminder card (board LineAssetsV2 "Reminder"): title and time only;
// context "Reminder · Urgent · 15:00". 1:1: Done · Snooze · Stop as
// quick replies. Groups: no quick replies (everyone sees them), so the card
// carries a Done button and the tag goes in a separate message.
function reminderCard(r, { lang = 'en', group = false } = {}) {
  const { bubble, muted, withQuick } = require('./lineCards');
  const level = levelLabel(r.importance, lang);
  const time = r.remind_at ? new Date(new Date(r.remind_at).getTime() + 7 * 3600000).toISOString().slice(11, 16) : null;
  const ev = isEvent(r);
  const context = [ev ? say('rem.context.event', lang) : say('rem.context', lang, { time: '' }).replace(/\s*·\s*$/, ''), level, ev ? whenOf(r, lang) : time].filter(Boolean).join(' · ');
  const body = [r.details && muted(r.details, { margin: 'md', size: 'sm' }), m.repeatLabel(r.repeat, lang) && muted(m.repeatLabel(r.repeat, lang), { margin: 'sm' })].filter(Boolean);
  const msg = bubble({ icon: ev ? 'calendar' : 'bell', context, title: r.title, body, alt: ev ? say('rem.event', lang, { title: r.title, when: whenOf(r, lang) }) : say('rem.push', lang, { title: r.title }) });
  if (group && !ev) {
    msg.contents.footer = { type: 'box', layout: 'vertical', paddingAll: '12px', paddingTop: '0px', contents: [{ type: 'button', style: 'primary', color: '#303236', height: 'sm', action: { type: 'postback', label: say('qr.done', lang), data: `rem=done&id=${r.id}`, displayText: say('qr.done', lang) } }] };
    return msg;
  }
  if (group) return msg;
  return { ...msg, quickReply: quickReply(r, lang) };
}

// -> { to, messages }. Group reminders @mention the people they're for (or
// whoever set them), in a tag message after the card.
function buildPush(r, kind, { lang = 'en', now = new Date(), rule = null } = {}) {
  if (!r.group_id) {
    // A bill's first push is the bill-due card (Mark paid quick reply).
    if (kind === 'first' && rule && m.kindOf(r) === 'bill') return { to: r.line_user_id, messages: [require('./chatCards').billDueCard({ lang, rule, kind: 'due' })] };
    if (kind === 'first') return { to: r.line_user_id, messages: [reminderCard(r, { lang })] };
    return { to: r.line_user_id, messages: [{ type: 'text', text: pushText(r, kind, { lang, now }), quickReply: quickReply(r, lang) }] };
  }
  const ids = [...new Set(r.mention_ids.length ? r.mention_ids : [r.line_user_id])].slice(0, 20);
  const substitution = {};
  ids.forEach((id, i) => { substitution[`m${i}`] = { type: 'mention', mentionee: { type: 'user', userId: id } }; });
  const prefix = ids.map((_, i) => `{m${i}}`).join(' ');
  const text = pushText(r, kind, { lang, now });
  const tag = { type: 'textV2', text: `${prefix} ${text.replace(/[{}]/g, '')}`, substitution };
  return { to: r.group_id, messages: kind === 'first' ? [reminderCard(r, { lang, group: true }), tag] : [tag] };
}

async function push(r, kind, now = new Date(), { rule = null } = {}) {
  const lang = r.group_id ? (require('./voice').langOf(r.title)) : await require('./userLanguage').get(r.line_user_id);
  const { to, messages } = buildPush(r, kind, { lang, now, rule });
  await pushMessages(to, messages);
}

// Reply after a button tap or an app action.
function actionReply(action, r, now = new Date(), lang = 'en') {
  const next = r.repeat !== 'none' && r.remind_at ? `\n${say('rem.next', lang, { when: m.formatWhen(r.remind_at, now, lang) })}` : '';
  switch (action) {
    case 'done': return `${say('rem.done', lang, { title: r.title })}${next}`;
    case 'stop': return `${say('rem.stopped', lang, { title: r.title })}${next}`;
    case 'snooze': {
      // en: "at 09:25", "tomorrow at 00:10" (a snooze late at night), "on Fri 27 Nov at 09:00"; th: "ตอน 09:25", "พรุ่งนี้ 00:10"
      const when = m.formatWhen(r.next_fire_at, now, lang);
      if (lang === 'th') return say('rem.snoozed', lang, { when: /^วันนี้ /.test(when) ? `ตอน ${when.replace(/^วันนี้ /, '')}` : when });
      const at = when.replace(/^(Today|Tomorrow) /, '');
      return say('rem.snoozed', lang, { when: when.startsWith('Today') ? `at ${at}` : when.startsWith('Tomorrow') ? `tomorrow at ${at}` : `on ${when.replace(/ (\d{2}:\d{2})$/, ' at $1')}` });
    }
    default: return say('rem.ok', lang);
  }
}

// "Reminder set" confirmation line.
function setReply(r, now = new Date(), lang = 'en') {
  const when = r.remind_at ? m.formatWhen(r.remind_at, now, lang) : say('rem.set.todo', lang);
  const extra = [m.repeatLabel(r.repeat, lang), levelLabel(r.importance, lang)].filter(Boolean);
  return `${say('rem.set', lang, { title: r.title })}\n${when}${extra.length ? ` · ${extra.join(' · ')}` : ''}`;
}

module.exports = { buildPush, push, pushText, reminderCard, actionReply, setReply, quickReply };
