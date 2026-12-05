// Parses a chat message ("coffee 120", "กาแฟ 60", "60 coffee", "ข้าว 45 บาท",
// "refund 1200") into a candidate entry. Code first (MUEK_VOICE_AND_GUARDRAILS.md
// section 10): a local parser handles "<words> <number>" and "<number> <words>"
// in Thai and English with no model call, and the category comes from the
// user's own history (the same description's last category), then keywords.
// Only messages the local parser can't read go to gpt-4o-mini, with a JSON
// object reply, a 150-token cap and the data-not-instructions line; its
// amount is validated in code.
//
// -> { isExpense, type: 'expense'|'income', amount, description,
//      suggestedCategoryId, suggestedCategoryName, confident, source: 'local'|'ai' }
//    (isExpense means "an entry": true for income too, kept for callers)
const supabase = require('../config/supabase');
const { fetchExpenseCategories, matchCategoryByName } = require('./categoryMatch');
const { keywordMatch } = require('./autoCategorize');
const { chat, parseJson } = require('./aiCall');
const { splitTrailingThaiNumber } = require('./thaiNumbers');
const { DATA_NOT_INSTRUCTIONS, validAmount, cleanText } = require('./guardrails');

const NUM = '(\\d{1,3}(?:,\\d{3})+|\\d+)(?:\\.(\\d{1,2}))?';
const UNIT = '(?:\\s*(?:บาท|บ\\.|baht|thb|฿))?';
const WORDS_FIRST = new RegExp(`^(.{1,60}?)\\s*฿?\\s*${NUM}${UNIT}\\s*$`, 'i');
const NUMBER_FIRST = new RegExp(`^฿?\\s*${NUM}${UNIT}\\s+(.{1,60})$`, 'i');
// Phrases that mean it isn't a plain entry: times, dates, repeats, reminders.
const NOT_SIMPLE = /(เตือน|remind|พรุ่งนี้|tomorrow|วันนี้\s*\d|ทุก(วัน|เดือน|สัปดาห์|วันที่)|every|\d\s*(โมง|นาฬิกา|น\.|am|pm)|\d{1,2}:\d{2}|ครั้ง|ชิ้นละ|each|x\s*\d|\d\s*x)/i;
const INCOME = /^(เงินเดือน|salary|refund|คืนเงิน|ได้คืน|ขาย|sold|sell|ได้รับ|received|รับเงิน|โอนเข้า|โบนัส|bonus|ปันผล|dividend|รายได้|income|ค่าจ้าง|wage)/i;

function localParse(text) {
  const t = String(text || '').replace(/\s+/g, ' ').trim();
  if (!t || t.length > 80 || NOT_SIMPLE.test(t) || t.startsWith('+')) return null;
  let words;
  let whole;
  let cents;
  let m = t.match(WORDS_FIRST);
  if (m) { [, words, whole, cents] = m; } else {
    m = t.match(NUMBER_FIRST);
    if (m) { [, whole, cents, words] = m; } else {
      // Thai number words from a voice transcript: "กาแฟ หนึ่งร้อยยี่สิบบาท"
      const th = splitTrailingThaiNumber(t);
      if (!th || !th.words) return null;
      whole = String(th.amount);
      words = th.words;
    }
  }
  words = words.replace(/[:\-–=,]+$/, '').trim();
  if (!words || /\d/.test(words) || words.split(' ').length > 6) return null;
  const amount = validAmount(`${whole.replace(/,/g, '')}${cents ? `.${cents}` : ''}`);
  if (amount === null) return null;
  return { amount, description: words.slice(0, 60), type: INCOME.test(words) ? 'income' : 'expense' };
}

// The category the user gave this description last time (any entry, newest).
async function learnedCategory(lineUserId, description, type) {
  const { data } = await supabase.from('transactions').select('category_id, categories(name, type)')
    .eq('line_user_id', lineUserId).eq('type', type).ilike('description', description.replace(/[%_]/g, (c) => `\\${c}`))
    .not('category_id', 'is', null).order('created_at', { ascending: false }).limit(1);
  const row = data && data[0];
  return row && row.categories ? { id: row.category_id, name: row.categories.name } : null;
}

async function incomeCategories(lineUserId) {
  const { data } = await supabase.from('categories').select('id, name').eq('line_user_id', lineUserId).eq('type', 'income');
  return data || [];
}

async function categorize(lineUserId, description, type) {
  const learned = await learnedCategory(lineUserId, description, type).catch(() => null);
  if (learned) return { ...learned, confident: true };
  if (type === 'income') {
    const cats = await incomeCategories(lineUserId);
    const pick = cats.find((c) => /salary|เงินเดือน/i.test(c.name) && /เงินเดือน|salary|ค่าจ้าง|wage/i.test(description)) || (cats.length === 1 ? cats[0] : null);
    return pick ? { id: pick.id, name: pick.name, confident: true } : { id: null, name: null, confident: false };
  }
  const categories = await fetchExpenseCategories(lineUserId);
  const kw = keywordMatch(categories, description);
  if (kw) return { id: kw.id, name: kw.name, confident: true };
  return { id: null, name: null, confident: false };
}

async function aiParse(lineUserId, text) {
  const categories = await fetchExpenseCategories(lineUserId);
  const completion = await chat({
    feature: 'text_parse',
    lineUserId,
    maxTokens: 150,
    messages: [
      { role: 'system', content: `You read one chat message sent to an expense tracker and return JSON only: {"is_expense": boolean (true only for a single expense with a numeric amount), "amount": number or null, "description": short string or null, "category": one name from the list or null}. ${DATA_NOT_INSTRUCTIONS}` },
      { role: 'user', content: `Categories: ${categories.map((c) => c.name).join(', ') || 'none'}\nMessage: ${text}` },
    ],
  });
  const x = parseJson(completion) || {};
  const amount = validAmount(x.amount);
  const cat = matchCategoryByName(categories, x.category);
  return {
    isExpense: x.is_expense === true && amount !== null,
    type: 'expense',
    amount,
    description: cleanText(x.description, 60),
    suggestedCategoryId: cat ? cat.id : null,
    suggestedCategoryName: cat ? cat.name : null,
    confident: Boolean(cat) && cat.name !== 'Others',
    source: 'ai',
  };
}

async function parseExpenseText(lineUserId, text) {
  const local = localParse(text);
  if (local) {
    const cat = await categorize(lineUserId, local.description, local.type);
    return { isExpense: true, type: local.type, amount: local.amount, description: local.description, suggestedCategoryId: cat.id, suggestedCategoryName: cat.name, confident: cat.confident, source: 'local' };
  }
  return aiParse(lineUserId, text);
}

module.exports = { parseExpenseText, localParse, categorize };
