const supabase = require('../config/supabase');
const { getUserPreferences } = require('./userPreferences');
const { pushMessages } = require('./lineMessagingClient');
const { bangkokParts, bangkokMidnight } = require('./bangkokDay');

const WARN_RATIO = 0.8;

// Budget periods start at Bangkok midnight (weeks on Sunday), not UTC midnight --
// otherwise a "daily" budget would reset at 07:00 and spending between midnight
// and 7am would count toward the previous day/month.
function getPeriodStartISO(period, now = new Date()) {
  const { year, month, day, weekday } = bangkokParts(now);
  switch (period) {
    case 'daily':
      return bangkokMidnight(year, month, day).toISOString();
    case 'weekly':
      return bangkokMidnight(year, month, day - weekday).toISOString();
    case 'monthly':
      return bangkokMidnight(year, month, 1).toISOString();
    case 'yearly':
      return bangkokMidnight(year, 0, 1).toISOString();
    default:
      return null;
  }
}

// Pure check, no delivery: does the just-created transaction push its category
// over budget (or past 80% with alert_at_80 on) for the current period, for the first time (not re-flagged on
// every subsequent transaction while still over budget)? Split out from
// delivery so the caller can decide HOW to surface it -- a LINE push for the
// bot/webhook channel (the only way to reach someone who isn't looking at a
// screen), or an immediate in-app banner for the LIFF channel, built from this
// same result, with no server push at all (see transactionCreate.js).
// `prefetched` is the category row (name, budget_amount, budget_period) when the
// caller already has it (transactionCreate reads it while validating): one
// round trip fewer on every save.
async function evaluateBudgetAlert(lineUserId, categoryId, amount, prefetched = null) {
  let category = prefetched;
  if (!category) {
    const { data, error: catError } = await supabase
      .from('categories')
      .select('*')
      .eq('id', categoryId)
      .single();
    if (catError) return null;
    category = data;
  }
  if (!category || !category.budget_amount || !category.budget_period) return null;

  const startISO = getPeriodStartISO(category.budget_period);
  if (!startISO) return null;

  const { data: transactions, error: txError } = await supabase
    .from('transactions')
    .select('amount')
    .eq('line_user_id', lineUserId)
    .eq('category_id', categoryId)
    .eq('type', 'expense')
    .gte('transaction_date', startISO);
  if (txError) return null;

  const totalSpent = (transactions || []).reduce((sum, t) => sum + parseFloat(t.amount), 0);
  const budgetAmount = parseFloat(category.budget_amount);
  const totalBeforeThisOne = totalSpent - parseFloat(amount);

  const crossed = (line) => totalSpent >= line && totalBeforeThisOne < line;
  // 100% always alerts; 80% only when the category's "Alert me at 80%" is on
  // (migration 034). One expense jumping past both says "over" only.
  let level = null;
  if (crossed(budgetAmount)) level = 'over';
  else if (category.alert_at_80 === true && crossed(budgetAmount * WARN_RATIO)) level = 'warning';
  if (!level) return null;

  return { level, categoryName: category.name, budgetPeriod: category.budget_period, budgetAmount, totalSpent };
}

// Delivery for the bot/webhook channel -- fire-and-forget, never throws, and
// respects notifications_enabled (a LINE push is an interruption; the LIFF
// in-app banner this skips for is not, so that path never checks this).
async function pushBudgetAlertIfEnabled(lineUserId, alert) {
  try {
    const { notificationsEnabled } = await getUserPreferences(lineUserId);
    if (!notificationsEnabled) return;
    if (!(await require('./notifyPrefs').wants(lineUserId, 'budget'))) return;

    if (!(await require('./pushPolicy').allowUnrequested(lineUserId))) return;
    const lang = await require('./userLanguage').get(lineUserId);
    await pushMessages(lineUserId, [require('./chatCards').budgetPushCard({ lang, category: alert.categoryName, spent: alert.totalSpent, budget: alert.budgetAmount })]);
  } catch (error) {
    console.error('Error pushing budget alert:', error.message);
  }
}

// The category's budget this period, for the Saved card's budget line:
// -> { name, budget, spent, period } or null when it has no budget.
async function categoryBudgetStatus(lineUserId, categoryId) {
  if (!categoryId) return null;
  const { data: category } = await supabase.from('categories').select('name, budget_amount, budget_period').eq('id', categoryId).eq('line_user_id', lineUserId).maybeSingle();
  if (!category || !category.budget_amount || !category.budget_period) return null;
  const startISO = getPeriodStartISO(category.budget_period);
  if (!startISO) return null;
  const { data: rows } = await supabase.from('transactions').select('amount').eq('line_user_id', lineUserId).eq('category_id', categoryId).eq('type', 'expense').gte('transaction_date', startISO);
  const spent = (rows || []).reduce((sum, t) => sum + parseFloat(t.amount), 0);
  return { name: category.name, budget: parseFloat(category.budget_amount), spent, period: category.budget_period };
}

module.exports = { evaluateBudgetAlert, pushBudgetAlertIfEnabled, getPeriodStartISO, categoryBudgetStatus };
