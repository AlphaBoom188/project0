// GET /api/search/:u?q= -- "Search everything" on Home (MUEK_REDESIGN_HANDOFF.md
// 2.3, section 3): entries (description), reminders and notes, recurring rules,
// holdings and tax suggestions, at most 20 per group, newest first. Everything
// is scoped to the user; the query is a plain substring (no operators).
const supabase = require('../config/supabase');

const LIMIT = 20;
const like = (q) => `%${q.replace(/[%_\\]/g, (c) => `\\${c}`)}%`;

async function search(req, res) {
  try {
    const u = req.params.line_user_id;
    const q = String(req.query.q || '').trim().slice(0, 60);
    if (q.length < 2) return res.json({ success: true, q, groups: [] });
    const pattern = like(q);
    const [entries, reminders, notes, recurring, holdings] = await Promise.all([
      supabase.from('transactions').select('id, amount, type, description, transaction_date, categories(name)').eq('line_user_id', u).ilike('description', pattern).order('transaction_date', { ascending: false }).limit(LIMIT),
      supabase.from('reminders').select('id, title, remind_at, status').eq('line_user_id', u).ilike('title', pattern).order('created_at', { ascending: false }).limit(LIMIT),
      supabase.from('notes').select('id, body, note_date').eq('line_user_id', u).ilike('body', pattern).order('note_date', { ascending: false }).limit(LIMIT),
      supabase.from('recurring_transactions').select('id, description, amount, frequency, is_active').eq('line_user_id', u).ilike('description', pattern).limit(LIMIT),
      supabase.from('asset_holdings').select('id, name, symbol, asset_type').eq('line_user_id', u).or(`name.ilike.${pattern},symbol.ilike.${pattern}`).limit(LIMIT),
    ]);
    const groups = [
      { key: 'entries', title: 'Entries', tab: 'transactions', items: (entries.data || []).map((t) => ({ id: t.id, title: t.description, meta: `${t.categories?.name || t.type} · ${String(t.transaction_date).slice(0, 10)}`, amount: Number(t.amount), type: t.type })) },
      { key: 'tasks', title: 'Tasks', tab: 'tasks', items: [...(reminders.data || []).map((r) => ({ id: r.id, title: r.title, meta: r.remind_at ? String(r.remind_at).slice(0, 10) : 'To-do', kind: 'reminder' })), ...(notes.data || []).map((n) => ({ id: n.id, title: n.body.slice(0, 80), meta: `Note · ${n.note_date}`, kind: 'note' }))].slice(0, LIMIT) },
      { key: 'bills', title: 'Bills and subscriptions', tab: 'budgets', items: (recurring.data || []).map((r) => ({ id: r.id, title: r.description || 'Repeat payment', meta: `${r.frequency}${r.is_active ? '' : ' · paused'}`, amount: Number(r.amount) })) },
      { key: 'investments', title: 'Investments', tab: 'networth', items: (holdings.data || []).map((h) => ({ id: h.id, title: h.name || h.symbol, meta: [h.symbol, h.asset_type].filter(Boolean).join(' · ') })) },
    ].filter((g) => g.items.length);
    res.json({ success: true, q, groups });
  } catch (error) {
    console.error('Error in search:', error.message);
    res.status(500).json({ error: error.message });
  }
}

module.exports = { search };
