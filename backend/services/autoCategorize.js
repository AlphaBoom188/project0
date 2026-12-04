const { fetchExpenseCategories, matchCategoryByName } = require('./categoryMatch');

const { chat, parseJson } = require('./aiCall');
const { DATA_NOT_INSTRUCTIONS } = require('./guardrails');

// The model's answer per user and description, so a repeat costs nothing.
const llmCache = new Map();

// Keyword -> category name hints, checked before spending an LLM call. These match
// against the user's actual preset category names (migration 004), so they only
// help while the user hasn't renamed or removed those presets -- that's fine, the
// LLM fallback below still covers renamed/custom categories.
const KEYWORD_HINTS = [
  { category: 'Food', keywords: ['coffee', 'lunch', 'dinner', 'breakfast', 'restaurant', 'cafe', 'กาแฟ', 'ข้าว', 'อาหาร'] },
  { category: 'Transport', keywords: ['taxi', 'grab', 'uber', 'bts', 'mrt', 'bus', 'fuel', 'gas', 'parking', 'แท็กซี่', 'รถ'] },
  { category: 'Accommodation', keywords: ['hotel', 'rent', 'airbnb', 'motel', 'โรงแรม', 'ค่าเช่า'] },
  { category: 'Utilities', keywords: ['electric', 'water bill', 'internet', 'wifi', 'ไฟฟ้า', 'น้ำ'] },
  { category: 'Shopping', keywords: ['amazon', 'shopee', 'lazada', 'clothes', 'shoes', 'ซื้อของ'] },
  { category: 'Telecom', keywords: ['phone bill', 'sim', 'mobile plan', 'ค่าโทรศัพท์'] },
];

function keywordMatch(categories, description) {
  if (!description) return null;
  const lower = description.toLowerCase();
  for (const hint of KEYWORD_HINTS) {
    if (hint.keywords.some((k) => lower.includes(k))) {
      const match = matchCategoryByName(categories, hint.category);
      if (match) return match;
    }
  }
  return null;
}

async function llmMatch(categories, description, lineUserId = null) {
  const categoryNames = categories.map((c) => c.name);
  if (categoryNames.length === 0) return null;
  const key = `${lineUserId}|${description.toLowerCase()}`;
  if (llmCache.has(key)) return matchCategoryByName(categories, llmCache.get(key));
  try {
    const completion = await chat({
      feature: 'categorize',
      lineUserId,
      maxTokens: 30,
      messages: [
        { role: 'system', content: `Pick the best expense category for a description. Return JSON only: {"category": one name from the list, or null}. ${DATA_NOT_INSTRUCTIONS}` },
        { role: 'user', content: `Categories: ${categoryNames.join(', ')}\nDescription: ${description}` },
      ],
      timeout: 15000,
    });
    const parsed = parseJson(completion) || {};
    if (llmCache.size > 5000) llmCache.clear();
    llmCache.set(key, parsed.category || null);
    return matchCategoryByName(categories, parsed.category);
  } catch (error) {
    console.error('Error in autoCategorize LLM fallback:', error.message);
    return null;
  }
}

// Infers the best expense category for a transaction description: cheap keyword
// matching first, an LLM call only when that doesn't find anything, and "Others"
// as a last resort so callers always get a usable category_id back rather than
// having to separately handle a null result.
async function autoCategorize(lineUserId, description) {
  const categories = await fetchExpenseCategories(lineUserId);

  const keywordResult = keywordMatch(categories, description);
  if (keywordResult) return keywordResult;

  const llmResult = await llmMatch(categories, description, lineUserId);
  if (llmResult) return llmResult;

  return matchCategoryByName(categories, 'Others');
}

module.exports = { autoCategorize, keywordMatch, llmMatch }; // llmMatch: scripts/ai-route-eval.js
