const crypto = require('crypto');
const supabase = require('../config/supabase');
const { upsertUser } = require('../services/userUpsert');
const { fetchExpenseCategories, matchCategoryByName } = require('../services/categoryMatch');
const { findDuplicateBySlipHash, extractReceiptFromImage } = require('../services/receiptExtraction');
const { parseExpenseText } = require('../services/textExpenseParser');
const { transcribeVoice } = require('../services/voiceTranscription');
const { handleGroupEvent } = require('./lineGroupHandler');
const reminders = require('./lineReminderHandler');
const { handleMenuPostback } = require('./lineMenuHandler');
const { allow, LIMITS } = require('../services/rateLimit');
const { createTransaction, InvalidCategoryError, DuplicateSlipError } = require('../services/transactionCreate');
const { undoTransaction } = require('../services/transactionUndo');
const { categoryBudgetStatus } = require('../services/budgetAlert');
const { signThumbnailPath } = require('../services/signedUrl');
const pending = require('../services/pendingConfirmations');
const lineClient = require('../services/lineMessagingClient');
const { replyText, replyMessages, getImageBuffer, getProfile } = lineClient;
const { say, langOf, normLang, baht } = require('../services/voice');
const cards = require('../services/chatCards');
const { classifyText, GUARD_COPY, needsConfirm } = require('../services/guardrails');
const { AiOffError, AiDeadlineError } = require('../services/aiCall');
const { isUuid } = require('../services/uuid');
const userLang = require('../services/userLanguage');

// 1:1 chat (MUEK_REDESIGN_HANDOFF.md 2.12, MUEK_VOICE_AND_GUARDRAILS.md):
//   - guardrails first (codes, crisis, advice, small talk), one line each;
//   - a clear entry is SAVED at once and answered with the Saved card (budget
//     line, Undo · Change category · Edit); no Save/Cancel step;
//   - unsure category -> "Which category?" (2 best guesses + Other…), nothing
//     saved until a tap; over ฿20,000 or a date more than 7 days away -> ask;
//   - an unreadable photo or voice note -> the "Couldn't read it" card;
//   - every answer uses the reply token (replies don't count against the
//     quota) and the language of the user's message (users.reply_language).
// Never log message text, transcripts or receipt contents.

const overLimit = (kind, lineUserId) => !allow(kind, lineUserId, LIMITS[kind].max, LIMITS[kind].windowMs);
const SUMMARY_COMMANDS = new Set(['summary', 'สรุป', 'สรุปยอด']);
const LANGUAGE_COMMANDS = new Set(['language', 'ภาษา']);

function log(...args) {
  console.log('[line-webhook]', ...args);
}

const { bangkokParts, bangkokMidnight } = require('../services/bangkokDay');

function toTransactionDateISO(dateStr) {
  if (dateStr) {
    const d = new Date(`${dateStr}T12:00:00Z`);
    if (!isNaN(d.getTime())) return d.toISOString();
  }
  return new Date().toISOString();
}

// Current billing-cycle window [start, end) based on the user's configured cycle
// start day, at Bangkok midnights (same as the LIFF app's getBillingCycleRange).
function getBillingCycleRange(billingCycleStartDay, now = new Date()) {
  const day = billingCycleStartDay || 1;
  const { year } = bangkokParts(now);
  let { month } = bangkokParts(now);
  if (bangkokMidnight(year, month, day) > now) month -= 1;
  return { startISO: bangkokMidnight(year, month, day).toISOString(), endISO: bangkokMidnight(year, month + 1, day).toISOString() };
}

// follow only fires the first time someone adds the bot; a user friended
// before the webhook existed has no row yet. Idempotent.
async function ensureUserExists(lineUserId) {
  const { data: existing } = await supabase.from('users').select('line_user_id').eq('line_user_id', lineUserId).maybeSingle();
  if (existing) return;
  log('provisioning previously-unseen user on first message', lineUserId);
  await upsertUser({ lineUserId, displayName: null, pictureUrl: null });
}

// Voice messages being timed (webhook receipt -> reply); counts only.
const voiceTimers = new WeakMap(); // event -> { lineUserId, t0, replied }

async function reply(event, messages) {
  const list = (Array.isArray(messages) ? messages : [messages]).map((m) => (typeof m === 'string' ? { type: 'text', text: m } : m));
  const timer = voiceTimers.get(event);
  const r0 = Date.now();
  try {
    await replyMessages(event.replyToken, list);
  } finally {
    if (timer && !timer.replied) {
      timer.replied = true;
      require('../services/aiCall').recordTiming('reply', { lineUserId: timer.lineUserId, ms: Date.now() - r0 });
    }
  }
}

// The chat "typing" dots while a voice message or photo is read (1:1 only).
function showLoading(lineUserId) {
  if (typeof lineClient.startLoading === 'function') lineClient.startLoading(lineUserId, 20);
}

// The user's two most used expense categories (for "Which category?").
async function topCategories(lineUserId, exclude = []) {
  const cats = await fetchExpenseCategories(lineUserId);
  const since = new Date(Date.now() - 90 * 86400000).toISOString();
  const { data } = await supabase.from('transactions').select('category_id').eq('line_user_id', lineUserId).eq('type', 'expense').gte('transaction_date', since).limit(500);
  const counts = new Map();
  for (const r of data || []) counts.set(r.category_id, (counts.get(r.category_id) || 0) + 1);
  const ranked = cats.filter((c) => !exclude.includes(c.id) && c.name !== 'Others').sort((a, b) => (counts.get(b.id) || 0) - (counts.get(a.id) || 0));
  return ranked;
}

async function fallbackCategory(lineUserId, type) {
  if (type === 'income') {
    const { data } = await supabase.from('categories').select('id, name').eq('line_user_id', lineUserId).eq('type', 'income').limit(1);
    return data && data[0];
  }
  return matchCategoryByName(await fetchExpenseCategories(lineUserId), 'Others');
}

async function handleFollow(event) {
  const lineUserId = event.source?.userId;
  if (!lineUserId) return;
  log('follow: start', lineUserId);
  const profile = await getProfile(lineUserId);
  await upsertUser({ lineUserId, displayName: profile?.displayName || null, pictureUrl: profile?.pictureUrl || null });
  const lang = profile?.language && /^th/.test(profile.language) ? 'th' : profile?.language ? 'en' : 'th';
  userLang.remember(lineUserId, lang);
  await reply(event, cards.welcomeCard({ lang, name: profile?.displayName ? profile.displayName.split(/\s+/)[0] : null }));
  log('follow: welcome sent', lineUserId);
}

async function handleSummaryCommand(event, lineUserId, lang = null) {
  lang = normLang(lang || (await userLang.get(lineUserId)));
  const { data: user } = await supabase.from('users').select('billing_cycle_start_day').eq('line_user_id', lineUserId).single();
  const { startISO, endISO } = getBillingCycleRange(user?.billing_cycle_start_day);
  const [{ data: transactions, error }, { data: cats }] = await Promise.all([
    supabase.from('transactions').select('amount, type').eq('line_user_id', lineUserId).gte('transaction_date', startISO).lt('transaction_date', endISO),
    supabase.from('categories').select('budget_amount, budget_period').eq('line_user_id', lineUserId).eq('type', 'expense'),
  ]);
  if (error) throw error;
  const totals = (transactions || []).reduce((acc, t) => { acc[t.type] = (acc[t.type] || 0) + parseFloat(t.amount); return acc; }, { income: 0, expense: 0 });
  const budget = (cats || []).filter((c) => c.budget_period === 'monthly' && c.budget_amount).reduce((s, c) => s + Number(c.budget_amount), 0);
  let bills = null;
  try {
    const subs = require('../services/subscriptions');
    bills = subs.due7Line(await subs.loadOverview(lineUserId));
  } catch (err) {
    console.warn(`[summary] bills line skipped (${err.message})`); // never block the summary
  }
  const endShown = new Date(new Date(endISO).getTime() - 86400000);
  const range = `${cards.dayLabel(startISO, lang)} – ${cards.dayLabel(endShown, lang)}`;
  await reply(event, cards.summaryCard({ lang, range, spent: totals.expense, income: totals.income, budget: budget || null, bills }));
}

// "language" / "ภาษา": the bot-language card (migration 038 setting), answered in the current language.
async function handleLanguageCommand(event, lineUserId) {
  const lang = normLang(await userLang.get(lineUserId));
  const { bubble, withQuick } = require('../services/lineCards');
  const title = say('lang.title', lang);
  const card = bubble({ icon: 'repeat', context: say('lang.context', lang), title, sub: say('lang.sub', lang), alt: title });
  return reply(event, withQuick(card, ['en', 'th', 'auto'].map((v) => ({ label: say(`lang.opt.${v}`, lang), data: `act=lang&v=${v}` }))));
}

async function handleTextMessage(event) {
  const lineUserId = event.source?.userId;
  const text = event.message.text?.trim() || '';
  if (!lineUserId) return;
  log('text: start', lineUserId, `${text.length} chars`); // never the message itself: logs persist on disk
  const lang = langOf(text);
  userLang.remember(lineUserId, lang);
  return handleEntryText(event, lineUserId, text, { lang });
}

const MAX_VOICE_MS = 60 * 1000;

// A LINE voice message: transcribe it (Typhoon, else OpenAI), then treat the
// transcript like a typed message; the Saved card shows what was heard.
async function handleAudioMessage(event) {
  const lineUserId = event.source?.userId;
  if (!lineUserId) return;
  showLoading(lineUserId);
  const timer = { lineUserId, t0: Date.now(), replied: false };
  voiceTimers.set(event, timer);
  try {
    return await handleAudioTimed(event, lineUserId);
  } finally {
    require('../services/aiCall').recordTiming('total', { lineUserId, ms: Date.now() - timer.t0 });
  }
}

async function handleAudioTimed(event, lineUserId) {
  const lang = normLang(await userLang.get(lineUserId));
  const durationMs = event.message.duration || 0;
  log('audio: start', lineUserId, `${durationMs}ms`);
  if (overLimit('voice', lineUserId)) return reply(event, say('rate.limited', lang));
  if (durationMs > MAX_VOICE_MS) return reply(event, say('err.voice.long', lang));

  let transcript;
  try {
    const d0 = Date.now();
    const audio = await getImageBuffer(event.message.id); // generic content download, despite the name
    require('../services/aiCall').recordTiming('download', { lineUserId, ms: Date.now() - d0 });
    const result = await transcribeVoice(audio, { lineUserId, seconds: durationMs / 1000, trace: true });
    transcript = (result.text || '').trim();
    log('audio: transcribed', lineUserId, result.provider, `${transcript.length} chars`);
  } catch (error) {
    if (error instanceof AiOffError) return reply(event, say('ai.off', lang));
    console.error('[line-webhook] audio: transcription failed:', error.message);
    return reply(event, cards.couldntReadCard({ lang, kind: 'voice' }));
  }
  if (!transcript) return reply(event, cards.couldntReadCard({ lang, kind: 'voice' }));
  return handleEntryText(event, lineUserId, transcript, { heard: transcript.slice(0, 200), lang: langOf(transcript) || lang });
}

// Shared by typed and voice messages.
async function handleEntryText(event, lineUserId, text, { heard = null, lang = 'th' } = {}) {
  const guard = classifyText(text);
  if (guard) {
    log('text: guard', lineUserId, guard); // the kind only, never the text
    return reply(event, say(GUARD_COPY[guard], lang));
  }
  if (SUMMARY_COMMANDS.has(text.toLowerCase())) return handleSummaryCommand(event, lineUserId, lang);
  if (!heard && LANGUAGE_COMMANDS.has(text.toLowerCase())) return handleLanguageCommand(event, lineUserId);

  await ensureUserExists(lineUserId);
  if (!heard && overLimit('text', lineUserId)) return reply(event, say('rate.limited', lang));
  // A forwarded or pasted chat ("Name: text" lines): Forward to Muek.
  if (!heard) {
    try {
      if (await require('./lineForwardHandler').handleForwardText(event, lineUserId, text, { lang })) return;
    } catch (error) {
      if (error instanceof AiOffError || error instanceof AiDeadlineError) return reply(event, say('err.text', lang));
      throw error;
    }
  }
  // Reminders, to-dos and notes first; anything else carries on as an entry.
  try {
    if (await reminders.handlePersonalText(event, lineUserId, text, { heard, lang })) return;
  } catch (error) {
    if (error instanceof AiOffError || error instanceof AiDeadlineError) return reply(event, say('rem.retry', lang));
    throw error;
  }

  let parsed;
  const p0 = Date.now();
  try {
    parsed = await parseExpenseText(lineUserId, text);
    if (heard) require('../services/aiCall').recordTiming('parse', { lineUserId, ms: Date.now() - p0, provider: parsed.source === 'ai' ? 'openai' : 'local' });
  } catch (error) {
    if (error instanceof AiOffError || error instanceof AiDeadlineError) return reply(event, say('err.text', lang)); // too slow reads as "couldn't read it"
    throw error;
  }
  log('text: parsed', lineUserId, parsed.isExpense ? `${parsed.type} (${parsed.source})` : 'not an entry');
  if (!parsed.isExpense) {
    const persona = await require('../services/personaReply').maybeReply({ lineUserId, text, lang }).catch(() => null);
    return reply(event, persona || say('err.text', lang));
  }
  const entry = { lineUserId, type: parsed.type, amount: parsed.amount, description: parsed.description, transactionDate: toTransactionDateISO(null), slipHash: null, heard };
  return saveOrAsk(event, entry, { categoryId: parsed.suggestedCategoryId, categoryName: parsed.suggestedCategoryName, confident: parsed.confident, lang });
}

// Saves at once when sure; otherwise asks (category, big amount, far date).
async function saveOrAsk(event, entry, { categoryId, categoryName, confident, lang, receiptHero = null }) {
  const ask = needsConfirm({ amount: entry.amount, transactionDate: entry.transactionDate });
  if (!categoryId && entry.type === 'expense' && !ask) {
    const guesses = await topCategories(entry.lineUserId);
    if (guesses.length >= 1) {
      const token = pending.create({ ...entry, kind: 'pick', lang });
      return reply(event, cards.whichCategoryCard({ token, lang, entry, guesses }));
    }
  }
  if (!categoryId) {
    const fb = await fallbackCategory(entry.lineUserId, entry.type);
    if (!fb) return reply(event, say('no.category', lang));
    categoryId = fb.id;
    categoryName = fb.name;
  }
  if (ask) {
    const token = pending.create({ ...entry, categoryId, kind: 'confirm', lang, receiptHero });
    return reply(event, cards.confirmCard({ token, lang, entry, reason: ask, categoryName }));
  }
  return saveEntry(event, { ...entry, categoryId }, { lang, receiptHero, confident });
}

async function saveEntry(event, entry, { lang, receiptHero = null }) {
  let t;
  try {
    t = await createTransaction({
      lineUserId: entry.lineUserId,
      categoryId: entry.categoryId,
      amount: entry.amount,
      type: entry.type || 'expense',
      description: entry.description,
      slipHash: entry.slipHash,
      thumbnailUrl: entry.thumbnailPath,
      transactionDate: entry.transactionDate,
      channel: 'line_chat',
    });
  } catch (error) {
    if (error instanceof DuplicateSlipError) return reply(event, say('dup.receipt', lang));
    if (error instanceof InvalidCategoryError) return reply(event, say('category.gone', lang));
    throw error;
  }
  const status = t.type === 'expense' ? await categoryBudgetStatus(entry.lineUserId, t.category_id).catch(() => null) : null;
  log('entry: saved', entry.lineUserId, t.id);
  return reply(event, cards.savedCard({ t, lang, status, heard: entry.heard, receipt: Boolean(entry.slipHash), heroUrl: receiptHero }));
}

async function handleImageMessage(event) {
  const lineUserId = event.source?.userId;
  if (!lineUserId) return;
  showLoading(lineUserId);
  const lang = normLang(await userLang.get(lineUserId));
  log('image: start', lineUserId, event.message.id);
  await ensureUserExists(lineUserId);
  if (overLimit('ocr', lineUserId)) return reply(event, say('rate.limited', lang));
  const imageBuffer = await getImageBuffer(event.message.id);
  log('image: downloaded', lineUserId, `${imageBuffer.length} bytes`);
  const slipHash = crypto.createHash('sha256').update(imageBuffer).digest('hex');

  // Dedupe before any model call (the slip QR key when the LIFF scanned it, else the image hash).
  if (await findDuplicateBySlipHash(lineUserId, slipHash)) return reply(event, say('dup.receipt', lang));

  let extracted;
  try {
    extracted = await extractReceiptFromImage(lineUserId, imageBuffer.toString('base64'));
  } catch (error) {
    if (error instanceof AiOffError) return reply(event, say('ai.off', lang));
    console.error('[line-webhook] image: extraction failed:', error.message);
    return reply(event, cards.couldntReadCard({ lang, kind: 'photo' }));
  }
  log('image: extracted', lineUserId, extracted.kind, extracted.amount != null ? 'amount found' : 'no amount');
  // A chat screenshot: Forward to Muek. Its thumbnail is a picture of the
  // chat, so it's deleted at once (only extracted fields are ever kept).
  if (extracted.kind === 'chat') {
    if (extracted.thumbnail_path) {
      const { BUCKET } = require('../services/receiptThumbnail');
      await supabase.storage.from(BUCKET).remove([extracted.thumbnail_path]).catch(() => {});
    }
    try {
      return await require('./lineForwardHandler').handleForwardImage(event, lineUserId, imageBuffer.toString('base64'), { lang });
    } catch (error) {
      if (error instanceof AiOffError) return reply(event, say('ai.off', lang));
      console.error('[line-webhook] image: chat read failed:', error.message);
      return reply(event, cards.couldntReadCard({ lang, kind: 'photo' }));
    }
  }
  if (extracted.amount == null) return reply(event, cards.couldntReadCard({ lang, kind: 'photo' }));

  const heroUrl = await signThumbnailPath(extracted.thumbnail_path).catch(() => null);
  const entry = { lineUserId, type: 'expense', amount: extracted.amount, description: extracted.merchant, transactionDate: toTransactionDateISO(extracted.date), slipHash, thumbnailPath: extracted.thumbnail_path };
  return saveOrAsk(event, entry, { categoryId: extracted.suggested_category_id, categoryName: extracted.suggested_category_name, confident: Boolean(extracted.suggested_category_id), lang, receiptHero: heroUrl });
}

async function handlePostback(event) {
  const params = new URLSearchParams(event.postback.data);
  if (params.get('menu')) { // rich menu cells (controllers/lineMenuHandler.js); unknown values are ignored
    await handleMenuPostback(event, params.get('menu'), { summary: handleSummaryCommand });
    return;
  }
  if (params.get('rem')) return reminders.handlePostback(event, params);
  const lineUserId = event.source?.userId;
  const lang = normLang(await userLang.get(lineUserId));
  const act = params.get('act');
  if (act) return handleCardAction(event, lineUserId, act, params, lang);

  // Confirm / Cancel (asked-before-saving entries and reminders).
  const action = params.get('action');
  const token = params.get('token');
  log('postback: start', action, token);
  if (!token) return;
  const data = pending.get(token);
  if (action === 'cancel') {
    pending.remove(token);
    return reply(event, say('cancelled', data?.lang || lang));
  }
  if (action !== 'confirm') return;
  if (!data || data.lineUserId !== lineUserId) return reply(event, say('ask.expired', lang));
  if (data.kind === 'reminder') return reminders.confirmPending(event, token, data);
  pending.remove(token);
  return saveEntry(event, data, { lang: data.lang || lang, receiptHero: data.receiptHero });
}

// Quick replies on the cards (act=...). Every id is checked against the tapper.
async function handleCardAction(event, lineUserId, act, params, lang) {
  const id = params.get('id');
  if (/^fwd(save|remind|ignore)$/.test(act)) return require('./lineForwardHandler').handleForwardAction(event, lineUserId, act, params, lang);
  switch (act) {
    case 'lang': {
      const v = params.get('v');
      if (!['en', 'th', 'auto'].includes(v)) return;
      const r = await userLang.setSetting(lineUserId, v);
      if (r.error) return reply(event, say(r.error === 'migration_needed' ? 'lang.migration' : 'err.text', lang));
      return reply(event, say(`lang.set.${v}`, normLang(await userLang.get(lineUserId))));
    }
    case 'undo': {
      if (!isUuid(id)) return;
      const row = await undoTransaction(lineUserId, id);
      return reply(event, row ? say('undo.done', lang, { title: row.description || '', amount: baht(row.amount) }) : say('undo.gone', lang));
    }
    case 'chcat': {
      if (!isUuid(id)) return;
      const { data: t } = await supabase.from('transactions').select('id, category_id, amount, description').eq('id', id).eq('line_user_id', lineUserId).maybeSingle();
      if (!t) return reply(event, say('undo.gone', lang));
      const options = (await topCategories(lineUserId, [t.category_id])).slice(0, 2);
      const edit = require('../services/lineCards').liffUrl(`entry=${t.id}`);
      const { withQuick } = require('../services/lineCards');
      return reply(event, withQuick({ type: 'text', text: say('ask.category', lang) }, [
        ...options.map((c) => ({ label: c.name, data: `act=setcat&id=${t.id}&c=${c.id}`, display: c.name })),
        edit && { label: say('qr.other', lang), uri: edit },
      ].filter(Boolean)));
    }
    case 'setcat': {
      const c = params.get('c');
      if (!isUuid(id) || !isUuid(c)) return;
      const { data: cat } = await supabase.from('categories').select('id, name').eq('id', c).eq('line_user_id', lineUserId).maybeSingle();
      if (!cat) return reply(event, say('category.gone', lang));
      const { data: updated } = await supabase.from('transactions').update({ category_id: cat.id }).eq('id', id).eq('line_user_id', lineUserId).select('id');
      return reply(event, updated && updated.length ? say('category.changed', lang, { category: cat.name }) : say('undo.gone', lang));
    }
    case 'pick': {
      const token = params.get('token');
      const data = pending.get(token);
      if (!data || data.lineUserId !== lineUserId) return reply(event, say('ask.expired', lang));
      const c = params.get('c');
      let categoryId = null;
      if (isUuid(c)) {
        const { data: cat } = await supabase.from('categories').select('id').eq('id', c).eq('line_user_id', lineUserId).maybeSingle();
        categoryId = cat && cat.id;
      }
      if (!categoryId) categoryId = (await fallbackCategory(lineUserId, 'expense'))?.id;
      if (!categoryId) return reply(event, say('no.category', lang));
      pending.remove(token);
      return saveEntry(event, { ...data, categoryId }, { lang: data.lang || lang });
    }
    case 'typehint':
      return reply(event, say('err.text', lang));
    case 'nothing':
      require('../services/pushPolicy').nudgeAnswered(lineUserId).catch(() => {});
      return reply(event, say('nudge.nothing.ack', lang));
    case 'later':
      return reply(event, say('billdue.later', lang));
    case 'paid': {
      if (!isUuid(id)) return;
      const { markBillPaid } = require('../services/bills');
      const rule = (await markBillPaid(lineUserId, id, { channel: 'line_chat' }).catch(() => null))?.rule;
      return reply(event, rule ? say('billdue.paid', lang, { title: rule.description || '' }) : say('undo.gone', lang));
    }
    case 'stoprule': {
      if (!isUuid(id)) return;
      const { data } = await supabase.from('recurring_transactions').update({ is_active: false }).eq('id', id).eq('line_user_id', lineUserId).select('id, description');
      return reply(event, data && data.length ? say('undo.done', lang, { title: data[0].description || '', amount: '' }) : say('undo.gone', lang));
    }
    case 'goaladd': {
      const amount = Number(params.get('a'));
      if (!isUuid(id) || !(amount > 0)) return;
      const goals = require('../services/savingsGoals');
      const goal = await goals.addToGoal(lineUserId, id, amount).catch(() => null);
      return reply(event, goal ? say('goal.added', lang, { amount: baht(amount), name: goal.name }) : say('undo.gone', lang));
    }
    case 'goalskip':
      return reply(event, say('goal.skipped', lang));
    default:
      return undefined;
  }
}

async function handleEvent(event) {
  // Group and room chats are the split tracker's; never the 1:1 flows below.
  const sourceType = event.source && event.source.type;
  // Reminder buttons (Done / Snooze / Stop / Cancel) work in any chat.
  if (event.type === 'postback' && /(^|&)rem=/.test(event.postback.data || '')) {
    return reminders.handlePostback(event, new URLSearchParams(event.postback.data));
  }
  if (sourceType === 'group' || sourceType === 'room') return handleGroupEvent(event);
  switch (event.type) {
    case 'follow':
      return handleFollow(event);
    case 'message':
      if (event.message.type === 'text') return handleTextMessage(event);
      if (event.message.type === 'image') return handleImageMessage(event);
      if (event.message.type === 'audio') return handleAudioMessage(event);
      return; // ignore other message types (sticker, video, location, file)
    case 'postback':
      return handlePostback(event);
    default:
      return; // ignore unfollow, join, leave, etc.
  }
}

const lineWebhookController = {
  async webhook(req, res) {
    const events = req.body.events || [];
    log('received', events.length, 'event(s):', events.map((e) => e.type).join(', ') || '(none)');
    // Errors in one event must not block the others or crash the request.
    await Promise.all(
      events.map((event) =>
        handleEvent(event)
          .then(() => log('event handled OK:', event.type))
          .catch((error) => {
            console.error('[line-webhook] event FAILED:', event.type, error);
          })
      )
    );
    res.status(200).end();
    log('responded 200');
  },
};

module.exports = lineWebhookController;
