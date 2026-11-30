// Erases one account and everything it owns (PDPA delete): private-bucket
// files (receipt thumbnails, payment slips, tax documents), slips others sent
// for bills this user collected, the Google Calendar grant, then the rows.
// Transactions and recurring rules go first because they block deleting the
// categories they use (ON DELETE RESTRICT); the users row then cascades to
// everything else, including group bills this user paid.
// Shared by DELETE /api/users/:u and scripts/test-cleanup.js.
const supabase = require('../config/supabase');

async function removeFolder(bucket, lineUserId) {
  let removed = 0;
  for (;;) {
    const { data: files, error: listError } = await supabase.storage.from(bucket).list(lineUserId, { limit: 1000 });
    if (listError || !files || files.length === 0) break;
    const { error: removeError } = await supabase.storage.from(bucket).remove(files.map((f) => `${lineUserId}/${f.name}`));
    if (removeError) throw removeError;
    removed += files.length;
    if (files.length < 1000) break;
  }
  return removed;
}

// -> { user, transactions, thumbnails } counts
async function eraseAccount(lineUserId) {
  const { BUCKET } = require('./receiptThumbnail');
  const { SLIP_BUCKET } = require('./groupLedger');
  // Revoke Google Calendar access on Google's side before the token goes.
  try {
    await require('./googleCalendar').unlinkCalendar(lineUserId);
  } catch (calendarError) {
    console.warn(`[gcal] unlink on delete failed (${calendarError.message})`);
  }
  const thumbnails = await removeFolder(BUCKET, lineUserId);
  await removeFolder(SLIP_BUCKET, lineUserId);
  await removeFolder(require('./tax/taxDocuments').BUCKET, lineUserId);
  // Slips other members sent for bills this user collected: those bills go
  // with the user row (cascade), so their slips go too.
  const { data: owned } = await supabase.from('group_expenses').select('id').eq('payer_line_user_id', lineUserId);
  if (owned && owned.length) {
    const { data: slips } = await supabase.from('group_expense_shares').select('slip_path').in('expense_id', owned.map((b) => b.id)).not('slip_path', 'is', null);
    if (slips && slips.length) await supabase.storage.from(SLIP_BUCKET).remove(slips.map((x) => x.slip_path));
  }

  const counted = async (table) => {
    const { data, error } = await supabase.from(table).delete().eq('line_user_id', lineUserId).select('line_user_id');
    if (error) throw error;
    return data.length;
  };
  const transactions = await counted('transactions');
  await counted('recurring_transactions');
  const { data: user, error } = await supabase.from('users').delete().eq('line_user_id', lineUserId).select('line_user_id');
  if (error) throw error;
  return { user: user.length, transactions, thumbnails };
}

module.exports = { eraseAccount };
