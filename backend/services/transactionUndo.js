// Undo for an entry saved from the chat (the Saved card's Undo quick reply)
// and for anything else that must reverse a save: deletes the row (scoped to
// its owner) and puts back the account balance it moved, the way
// transactionCreate moved it. Statement and CSV imports never moved balances,
// so their rows (slip_hash stmt: / csv:) are deleted without a balance change.
// -> the deleted row, or null if it was already gone.
const supabase = require('../config/supabase');
const { adjustAccountBalance } = require('./accountBalance');

async function undoTransaction(lineUserId, transactionId) {
  const { data: row, error } = await supabase.from('transactions')
    .select('id, type, amount, description, slip_hash, from_account_id, to_account_id, category_id')
    .eq('id', transactionId).eq('line_user_id', lineUserId).maybeSingle();
  if (error) throw error;
  if (!row) return null;
  const { error: delError } = await supabase.from('transactions').delete().eq('id', row.id).eq('line_user_id', lineUserId);
  if (delError) throw delError;
  const imported = /^(stmt|csv):/.test(row.slip_hash || '');
  if (!imported) {
    const amount = Number(row.amount);
    const moves = [];
    if (row.type === 'expense' && row.from_account_id) moves.push(adjustAccountBalance(row.from_account_id, amount));
    if (row.type === 'income' && row.to_account_id) moves.push(adjustAccountBalance(row.to_account_id, -amount));
    if (row.type === 'transfer') {
      if (row.from_account_id) moves.push(adjustAccountBalance(row.from_account_id, amount));
      if (row.to_account_id) moves.push(adjustAccountBalance(row.to_account_id, -amount));
    }
    await Promise.all(moves).catch((e) => console.error('[undo] balance not restored:', e.message));
  }
  return row;
}

module.exports = { undoTransaction };
