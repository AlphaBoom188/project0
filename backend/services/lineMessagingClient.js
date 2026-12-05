const line = require('@line/bot-sdk');

const client = new line.messagingApi.MessagingApiClient({
  channelAccessToken: process.env.LINE_MESSAGING_CHANNEL_ACCESS_TOKEN,
});

const blobClient = new line.messagingApi.MessagingApiBlobClient({
  channelAccessToken: process.env.LINE_MESSAGING_CHANNEL_ACCESS_TOKEN,
});

// The SDK's HTTP client exposes no timeout option, so a hung upstream call could
// otherwise block a webhook request indefinitely. Bound every outbound call here.
function withTimeout(promise, ms, label) {
  let timer;
  const timeout = new Promise((_, reject) => {
    timer = setTimeout(() => reject(new Error(`${label} timed out after ${ms}ms`)), ms);
  });
  return Promise.race([promise, timeout]).finally(() => clearTimeout(timer));
}

async function replyText(replyToken, text) {
  await withTimeout(client.replyMessage({ replyToken, messages: [{ type: 'text', text }] }), 10000, 'replyMessage');
}

async function pushText(to, text) {
  await withTimeout(client.pushMessage({ to, messages: [{ type: 'text', text }] }), 10000, 'pushMessage');
}

// Up to 5 messages of any kind (flex cards, textV2 mentions) in one reply/push.
async function replyMessages(replyToken, messages) {
  await withTimeout(client.replyMessage({ replyToken, messages }), 10000, 'replyMessage');
}

// silent: deliver without a sound/vibration (LINE notificationDisabled), used
// for pushes the user asked for that land in quiet hours (22:00-07:00).
async function pushMessages(to, messages, { silent = false } = {}) {
  await withTimeout(client.pushMessage({ to, messages, ...(silent ? { notificationDisabled: true } : {}) }), 10000, 'pushMessage');
  try { require('./pushCounter').count(to, messages.length); } catch { /* counting is best effort */ }
}

// Confirm/Cancel card for a parsed-but-unsaved transaction.
// Confirm card (reminders set by chat): the LineAssetsV2 recipe (lineCards):
// tile, "not saved" context, title, label/value rows, one dark pill
// (Set it / Save) and Cancel as a quick reply. Labels follow `lang`.
function buildConfirmationFlex({ title, rows, confirmData, cancelData, heroImageUrl, lang = 'en', icon = 'bell', confirmLabel }) {
  const { bubble, row, pill, withQuick } = require('./lineCards');
  const { say } = require('./voice');
  const time = new Date(Date.now() + 7 * 3600000).toISOString().slice(11, 16);
  const msg = bubble({
    icon, context: say('notsaved.context', lang, { time }), title, heroUrl: heroImageUrl,
    body: rows.map((r) => row(r.label, String(r.value || ''), {})),
    button: pill(confirmLabel || say('qr.save', lang), { type: 'postback', data: confirmData, displayText: confirmLabel || say('qr.save', lang) }),
    alt: title,
  });
  return withQuick(msg, [{ label: say('qr.cancel', lang), data: cancelData, display: say('qr.cancel', lang) }]);
}

async function replyConfirmationCard(replyToken, options) {
  await withTimeout(client.replyMessage({ replyToken, messages: [buildConfirmationFlex(options)] }), 10000, 'replyMessage');
}

async function getImageBuffer(messageId) {
  const stream = await withTimeout(blobClient.getMessageContent(messageId), 10000, 'getMessageContent');
  const chunks = [];
  for await (const chunk of stream) {
    chunks.push(chunk);
  }
  return Buffer.concat(chunks);
}

// Group/room member display name (works for members who never friended the
// Official Account). Null on any failure -- a name is nice-to-have.
async function getGroupMemberName(sourceType, groupId, userId) {
  try {
    const profile = await withTimeout(
      sourceType === 'room' ? client.getRoomMemberProfile(groupId, userId) : client.getGroupMemberProfile(groupId, userId),
      10000, 'getMemberProfile');
    return profile.displayName || null;
  } catch (error) {
    console.warn(`[line] member profile unavailable (${error.message})`);
    return null;
  }
}

// Group/room member profile for the avatar stack on bill cards:
// { displayName, pictureUrl } (pictureUrl null when unset), or null on any failure.
async function getGroupMemberProfile(sourceType, groupId, userId) {
  try {
    const profile = await withTimeout(
      sourceType === 'room' ? client.getRoomMemberProfile(groupId, userId) : client.getGroupMemberProfile(groupId, userId),
      10000, 'getMemberProfile');
    return { displayName: profile.displayName || null, pictureUrl: profile.pictureUrl || null };
  } catch (error) {
    console.warn(`[line] member profile unavailable (${error.message})`);
    return null;
  }
}

async function getGroupName(groupId) {
  try {
    return (await withTimeout(client.getGroupSummary(groupId), 10000, 'getGroupSummary')).groupName || null;
  } catch (error) {
    console.warn(`[line] group summary unavailable (${error.message})`);
    return null;
  }
}

// A friend's LINE profile (display name, picture); null on any failure.
async function getProfile(userId) {
  try {
    return await withTimeout(client.getProfile(userId), 10000, 'getProfile');
  } catch (error) {
    console.warn(`[line] profile unavailable (${error.message})`);
    return null;
  }
}

// The "typing" dots in a 1:1 chat while a voice message or photo is being read
// (LINE loading animation, 5-60 s in steps of 5). Fire and forget: never throws,
// a failure is only a warning. Never call it for a group (LINE rejects it).
function startLoading(userId, seconds = 20) {
  if (!userId || !process.env.LINE_MESSAGING_CHANNEL_ACCESS_TOKEN) return Promise.resolve(false);
  return fetch('https://api.line.me/v2/bot/chat/loading/start', {
    method: 'POST',
    headers: { 'Content-Type': 'application/json', Authorization: `Bearer ${process.env.LINE_MESSAGING_CHANNEL_ACCESS_TOKEN}` },
    body: JSON.stringify({ chatId: userId, loadingSeconds: seconds }),
    signal: AbortSignal.timeout(5000),
  }).then((res) => {
    if (!res.ok) console.warn(`[line] loading animation not shown (${res.status})`);
    return res.ok;
  }, (error) => {
    console.warn(`[line] loading animation not shown (${error.message})`);
    return false;
  });
}

module.exports = { startLoading, buildConfirmationFlex, getProfile, replyText, pushText, replyMessages, pushMessages, replyConfirmationCard, getImageBuffer, getGroupMemberName, getGroupMemberProfile, getGroupName };
