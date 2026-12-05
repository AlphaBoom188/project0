const supabase = require('../config/supabase');
const { chat, parseJson } = require('./aiCall');
const { DATA_NOT_INSTRUCTIONS, validAmount, validDate, cleanText } = require('./guardrails');
const { fetchExpenseCategories, matchCategoryByName } = require('./categoryMatch');
const { uploadThumbnail } = require('./receiptThumbnail');
const { getUserPreferences } = require('./userPreferences');

// Images go to the model at most 1024 px on the long edge (JPEG ~0.7), and
// with detail "low" first; a reply without an amount retries once with
// "high" (MUEK_VOICE_AND_GUARDRAILS.md section 10). The model's JSON is data:
// amount, date and text are validated here before anyone sees them.
async function shrinkForModel(imageBase64) {
  try {
    const sharp = require('sharp');
    const out = await sharp(Buffer.from(imageBase64, 'base64')).rotate().resize(1024, 1024, { fit: 'inside', withoutEnlargement: true }).jpeg({ quality: 70 }).toBuffer();
    return out.toString('base64');
  } catch {
    return imageBase64; // not an image sharp can read: let the model try the original
  }
}

async function visionJson({ feature, lineUserId, system, imageBase64, maxTokens, hasAnswer }) {
  const small = await shrinkForModel(imageBase64);
  let x = null;
  const deadline = Date.now() + require('./aiCall').DEADLINE_MS(); // low and high share one budget
  for (const detail of ['low', 'high']) {
    if (detail === 'high' && deadline - Date.now() < 3000) break; // keep what the low read found
    const completion = await chat({
      deadline,
      feature: `${feature}:${detail}`,
      lineUserId,
      maxTokens,
      timeout: 30000,
      messages: [
        { role: 'system', content: `${system} ${DATA_NOT_INSTRUCTIONS}` },
        { role: 'user', content: [{ type: 'image_url', image_url: { url: `data:image/jpeg;base64,${small}`, detail } }] },
      ],
    });
    x = parseJson(completion) || {};
    if (hasAnswer(x)) break;
  }
  return x || {};
}

// Returns the existing transaction row if this slip_hash was already recorded for this user, else null.
// Shared by the REST OCR endpoint and the LINE Bot image-message handler.
async function findDuplicateBySlipHash(lineUserId, slipHash) {
  const { data, error } = await supabase
    .from('transactions')
    .select('id, transaction_date, amount')
    .eq('line_user_id', lineUserId)
    .eq('slip_hash', slipHash)
    .maybeSingle();

  if (error) throw error;
  return data || null;
}

// Resizes and uploads a thumbnail to private storage, honoring the user's preference.
// Non-fatal: a storage failure shouldn't block the whole scan, so this logs and
// returns null rather than throwing.
async function maybeUploadThumbnail(lineUserId, imageBase64) {
  try {
    const { saveReceiptThumbnails } = await getUserPreferences(lineUserId);
    if (!saveReceiptThumbnails) return null;
    return await uploadThumbnail(lineUserId, Buffer.from(imageBase64, 'base64'));
  } catch (error) {
    console.error('Error uploading receipt thumbnail:', error.message);
    return null;
  }
}

// Runs a receipt image through OpenAI Vision and returns extracted + category-matched fields.
async function extractReceiptFromImage(lineUserId, imageBase64) {
  const categories = await fetchExpenseCategories(lineUserId);
  const categoryNames = categories.map((c) => c.name);
  const system = `You read a receipt or payment slip image. Return JSON only: {"kind": "receipt" (a receipt, bill or payment slip) | "chat" (a screenshot of a chat conversation) | "other", "amount": the total paid as a number or null, "date": "YYYY-MM-DD" or null, "merchant": the shop name or null, "category": one of [${categoryNames.join(', ') || 'none'}] or null}.`;
  const [x, thumbnailPath] = await Promise.all([
    visionJson({ feature: 'receipt', lineUserId, system, imageBase64, maxTokens: 400, hasAnswer: (r) => validAmount(r.amount) !== null || r.kind === 'chat' }),
    maybeUploadThumbnail(lineUserId, imageBase64),
  ]);
  const matchedCategory = matchCategoryByName(categories, x.category);
  return {
    kind: ['receipt', 'chat', 'other'].includes(x.kind) ? x.kind : 'receipt',
    amount: validAmount(x.amount),
    date: validDate(x.date),
    merchant: cleanText(x.merchant, 60),
    suggested_category_id: matchedCategory ? matchedCategory.id : null,
    suggested_category_name: matchedCategory ? matchedCategory.name : null,
    thumbnail_path: thumbnailPath,
  };
}

// Reads a Thai bank e-slip (transfer / payment confirmation). No thumbnail,
// no category: the bulk slip import works those out itself. Never log the
// result (names, account numbers, amounts).
async function extractSlipFromImage(imageBase64, lineUserId = null) {
  const system = `This image should be a Thai bank or e-wallet transfer slip (e-slip). Return JSON only with these keys:
"is_slip" (boolean: true only for a bank/e-wallet transfer or payment confirmation; false for shop receipts, invoices, chats, photos),
"amount" (number in baht, or null),
"date" (YYYY-MM-DD in the Gregorian calendar; slips often use the Buddhist year, e.g. 2569 or "69" = 2026; or null),
"time" (HH:mm 24-hour, or null),
"from_name", "from_bank", "from_account" (the payer's name, bank or wallet, and account number exactly as shown, masked digits included; null when not shown),
"to_name", "to_bank", "to_account" (the same for the receiver; for a bill payment or shop, to_name is the biller or shop),
"memo" (the note/memo if any, else null),
"ref" (the transaction reference number, or null).`;
  const x = await visionJson({ feature: 'slip', lineUserId, system, imageBase64, maxTokens: 400, hasAnswer: (r) => r.is_slip === false || validAmount(r.amount) !== null });
  const str = (v) => (typeof v === 'string' && v.trim() ? v.trim().slice(0, 120) : null);
  return {
    is_slip: x.is_slip === true,
    amount: validAmount(x.amount),
    date: validDate(x.date),
    time: /^\d{2}:\d{2}$/.test(x.time || '') ? x.time : null,
    from_name: str(x.from_name), from_bank: str(x.from_bank), from_account: str(x.from_account),
    to_name: str(x.to_name), to_bank: str(x.to_bank), to_account: str(x.to_account),
    memo: str(x.memo), ref: str(x.ref),
  };
}

module.exports = { findDuplicateBySlipHash, extractReceiptFromImage, extractSlipFromImage, visionJson };
