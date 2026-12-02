// Rich menu postbacks (backend/config/richmenu.js): `menu=scan|summary|today`.
// 1:1 chats only (groups never show a rich menu, and lineWebhookController
// sends group events elsewhere first). Replies use the reply token, so they
// cost no OA push quota. They share the bot free-text rate limit.
const { replyText, replyMessages } = require('../services/lineMessagingClient');
const { allow, LIMITS } = require('../services/rateLimit');

const MENU_POSTBACKS = ['scan', 'summary', 'today'];
const { say } = require('../services/voice');

// A rich menu can't open the camera itself: this reply's quick replies can.
// The photo then goes through the normal receipt flow (Confirm card, slip_hash, OCR limit).
const scanMessage = (lang = 'th') => ({
  type: 'text',
  text: say('menu.scan', lang),
  quickReply: {
    items: [
      { type: 'action', action: { type: 'camera', label: say('qr.camera', lang) } },
      { type: 'action', action: { type: 'cameraRoll', label: say('qr.photos', lang) } },
    ],
  },
});
const SCAN_MESSAGE = scanMessage('en');

// -> true when handled. `summary(event, lineUserId)` is the chat "summary" reply.
async function handleMenuPostback(event, menu, { summary }) {
  if (!MENU_POSTBACKS.includes(menu)) return false;
  const lineUserId = event.source && event.source.userId;
  if (!lineUserId) return true;
  if (!allow('text', lineUserId, LIMITS.text.max, LIMITS.text.windowMs)) {
    await replyText(event.replyToken, say('rate.limited', await require('../services/userLanguage').get(lineUserId)));
    return true;
  }
  const lang = await require('../services/userLanguage').get(lineUserId);
  if (menu === 'scan') await replyMessages(event.replyToken, [scanMessage(lang)]);
  else if (menu === 'summary') await summary(event, lineUserId);
  else await require('./lineReminderHandler').handlePersonalText(event, lineUserId, 'today', { lang }); // same as typing "today"
  return true;
}

module.exports = { handleMenuPostback, MENU_POSTBACKS, SCAN_MESSAGE, scanMessage };
