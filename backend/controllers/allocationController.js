// Allocate (MUEK_REDESIGN_HANDOFF.md 2.5, migration 028): split money from one
// account to several places in one go, saved as ONE record.
//   POST   /api/allocations/:u { from_account_id, total, mode, parts: [{ kind: 'account'|'goal', id, amount }] }
//   GET    /api/allocations/:u            recent allocations (History shows one row each)
//   GET    /api/allocations/:u/:id        one, with its transfers
//   DELETE /api/allocations/:u/:id        Undo: reverses every transfer and its balances, and goal adds
//   GET|POST /api/allocations/:u/templates, DELETE /api/allocations/:u/templates/:template_id
// Account parts are transfers through transactionCreate (balances move the
// usual way); a manual savings goal gets its amount added; a goal linked to an
// account is a transfer to that account. Blocked: parts over the amount, or
// the amount over the source account's balance. Before migration 028 every
// call answers 503 code "migration_needed".
const supabase = require('../config/supabase');
const { createTransaction } = require('../services/transactionCreate');
const { undoTransaction } = require('../services/transactionUndo');
const { isUuid } = require('../services/uuid');

const missingTable = (e) => e && /allocation|schema cache|does not exist|PGRST205|42P01|column/i.test(`${e.code} ${e.message}`);
const needMigration = (res) => res.status(503).json({ error: 'Allocate needs database migration 028', code: 'migration_needed' });
const round2 = (n) => Math.round(Number(n) * 100) / 100;
const bad = (res, error) => res.status(400).json({ error });

function handle(name, fn) {
  return async (req, res) => {
    try { await fn(req, res); } catch (error) {
      if (missingTable(error)) return needMigration(res);
      console.error(`Error in ${name}:`, error.message);
      res.status(500).json({ error: error.message });
    }
  };
}

async function loadAllocation(u, id) {
  const { data, error } = await supabase.from('allocations').select('*').eq('id', id).eq('line_user_id', u).maybeSingle();
  if (error) throw error;
  if (!data) return null;
  const { data: txns, error: tErr } = await supabase.from('transactions').select('id, amount, description, to_account_id, from_account_id, transaction_date').eq('allocation_id', id).eq('line_user_id', u);
  if (tErr) throw tErr;
  return { ...data, transactions: txns || [] };
}

const allocationController = {
  create: handle('createAllocation', async (req, res) => {
    const u = req.params.line_user_id;
    const { from_account_id: fromId, mode = 'amount' } = req.body || {};
    const total = round2(req.body && req.body.total);
    const parts = Array.isArray(req.body && req.body.parts) ? req.body.parts : [];
    if (!isUuid(fromId)) return bad(res, 'Choose the account to move money from');
    if (!(total > 0) || total > 1e9) return bad(res, 'Enter the amount to split');
    if (!['amount', 'percent'].includes(mode)) return bad(res, 'mode must be amount or percent');
    if (!parts.length || parts.length > 20) return bad(res, 'Add at least one place to move money to');
    const clean = [];
    for (const p of parts) {
      const amount = round2(p && p.amount);
      if (!(amount > 0)) continue;
      if (!p || !['account', 'goal'].includes(p.kind) || !isUuid(p.id)) return bad(res, 'Every place needs a kind (account or goal) and an id');
      if (p.kind === 'account' && p.id === fromId) return bad(res, 'Money can’t move to the account it comes from');
      clean.push({ kind: p.kind, id: p.id, amount });
    }
    if (!clean.length) return bad(res, 'Put an amount on at least one place');
    const sum = round2(clean.reduce((s, p) => s + p.amount, 0));
    if (sum > total) return bad(res, `That’s ${sum - total} more than the amount to split`);

    const { data: from } = await supabase.from('accounts').select('id, account_name, balance, account_type').eq('id', fromId).eq('line_user_id', u).maybeSingle();
    if (!from) return res.status(404).json({ error: 'Account not found' });
    if (from.account_type !== 'credit_card' && Number(from.balance) < sum) return bad(res, `${from.account_name} only has ${round2(from.balance)}`);
    const accountIds = clean.filter((p) => p.kind === 'account').map((p) => p.id);
    const goalIds = clean.filter((p) => p.kind === 'goal').map((p) => p.id);
    const [{ data: accts }, { data: goals }] = await Promise.all([
      accountIds.length ? supabase.from('accounts').select('id, account_name').eq('line_user_id', u).in('id', accountIds) : { data: [] },
      goalIds.length ? supabase.from('savings_goals').select('id, name, account_id, saved_amount, target_amount, achieved_at').eq('line_user_id', u).in('id', goalIds) : { data: [] },
    ]);
    if ((accts || []).length !== new Set(accountIds).size || (goals || []).length !== new Set(goalIds).size) return res.status(404).json({ error: 'One of the places was not found' });

    const { data: allocation, error } = await supabase.from('allocations').insert({ line_user_id: u, from_account_id: fromId, total, mode, parts: clean }).select('*').single();
    if (error) throw error;
    const date = new Date().toISOString();
    const made = [];
    try {
      for (const p of clean) {
        const goal = p.kind === 'goal' ? goals.find((g) => g.id === p.id) : null;
        const toId = p.kind === 'account' ? p.id : goal.account_id;
        if (toId) {
          const name = p.kind === 'account' ? accts.find((a) => a.id === p.id).account_name : goal.name;
          made.push(await createTransaction({ lineUserId: u, amount: p.amount, type: 'transfer', description: `Allocated · ${from.account_name} → ${name}`, transactionDate: date, fromAccountId: fromId, toAccountId: toId, allocationId: allocation.id, channel: 'liff' }));
        } else {
          const saved = round2(Number(goal.saved_amount) + p.amount);
          await supabase.from('savings_goals').update({ saved_amount: saved, achieved_at: saved >= Number(goal.target_amount) ? goal.achieved_at || date : null }).eq('id', goal.id).eq('line_user_id', u);
        }
      }
    } catch (e) {
      for (const t of made) await undoTransaction(u, t.id).catch(() => {});
      await supabase.from('allocations').delete().eq('id', allocation.id);
      throw e;
    }
    res.status(201).json({ success: true, allocation: await loadAllocation(u, allocation.id), stays: round2(total - sum) });
  }),

  list: handle('listAllocations', async (req, res) => {
    const { data, error } = await supabase.from('allocations').select('*').eq('line_user_id', req.params.line_user_id).order('created_at', { ascending: false }).limit(50);
    if (error) throw error;
    res.json({ success: true, allocations: data });
  }),

  get: handle('getAllocation', async (req, res) => {
    const a = await loadAllocation(req.params.line_user_id, req.params.allocation_id);
    if (!a) return res.status(404).json({ error: 'Allocation not found' });
    res.json({ success: true, allocation: a });
  }),

  remove: handle('undoAllocation', async (req, res) => {
    const u = req.params.line_user_id;
    const a = await loadAllocation(u, req.params.allocation_id);
    if (!a) return res.json({ success: true }); // unknown id: already gone
    for (const t of a.transactions) await undoTransaction(u, t.id);
    for (const p of a.parts || []) {
      if (p.kind !== 'goal') continue;
      const { data: g } = await supabase.from('savings_goals').select('id, account_id, saved_amount, target_amount').eq('id', p.id).eq('line_user_id', u).maybeSingle();
      if (g && !g.account_id) {
        const saved = Math.max(0, round2(Number(g.saved_amount) - p.amount));
        await supabase.from('savings_goals').update({ saved_amount: saved, achieved_at: saved >= Number(g.target_amount) ? undefined : null }).eq('id', g.id).eq('line_user_id', u);
      }
    }
    await supabase.from('allocations').delete().eq('id', a.id).eq('line_user_id', u);
    res.json({ success: true, undone: a.transactions.length });
  }),

  listTemplates: handle('listAllocationTemplates', async (req, res) => {
    const { data, error } = await supabase.from('allocation_templates').select('*').eq('line_user_id', req.params.line_user_id).order('created_at');
    if (error) throw error;
    res.json({ success: true, templates: data });
  }),

  saveTemplate: handle('saveAllocationTemplate', async (req, res) => {
    const u = req.params.line_user_id;
    const name = String((req.body && req.body.name) || '').trim().slice(0, 40);
    const mode = req.body && req.body.mode === 'percent' ? 'percent' : 'amount';
    const rows = Array.isArray(req.body && req.body.rows) ? req.body.rows.filter((r) => r && ['account', 'goal'].includes(r.kind) && isUuid(r.id)).slice(0, 20).map((r) => ({ kind: r.kind, id: r.id, value: round2(r.value) })) : [];
    if (!name) return bad(res, 'Name the split');
    if (!rows.length) return bad(res, 'Add at least one place');
    const { count } = await supabase.from('allocation_templates').select('id', { count: 'exact', head: true }).eq('line_user_id', u);
    if ((count || 0) >= 20) return bad(res, 'You can keep up to 20 saved splits');
    const { data, error } = await supabase.from('allocation_templates').insert({ line_user_id: u, name, mode, rows }).select('*').single();
    if (error) throw error;
    res.status(201).json({ success: true, template: data });
  }),

  deleteTemplate: handle('deleteAllocationTemplate', async (req, res) => {
    await supabase.from('allocation_templates').delete().eq('id', req.params.template_id).eq('line_user_id', req.params.line_user_id);
    res.json({ success: true });
  }),
};

module.exports = allocationController;
