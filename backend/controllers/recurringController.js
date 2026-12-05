const supabase = require('../config/supabase');
const { hasPayWindow, payStatus } = require('../services/payWindow');
const bills = require('../services/bills');

// pay_status (current period's window, paid, overdue) is derived on read, never stored.
const withPayStatus = (rule) => ({ ...rule, pay_status: payStatus(rule) });

const FREQUENCIES = ['daily', 'weekly', 'monthly', 'yearly'];

function validatePayWindow(payStartDay, payEndDay) {
  for (const [label, value] of [['pay_start_day', payStartDay], ['pay_end_day', payEndDay]]) {
    if (value !== undefined && value !== null && (value < 1 || value > 31)) {
      return `${label} must be between 1 and 31`;
    }
  }
  return null;
}

const recurringController = {
  // Mark (or un-mark) the rule's CURRENT pay period as paid. The period is
  // computed here, not sent by the client, so a stale screen can't mark the
  // wrong month.
  async setPaid(req, res) {
    try {
      const { line_user_id, recurring_id } = req.params;
      const { paid } = req.body;
      if (typeof paid !== 'boolean') return res.status(400).json({ error: 'paid must be true or false' });

      const { data: rule, error: ruleError } = await supabase
        .from('recurring_transactions')
        .select('*')
        .eq('id', recurring_id)
        .eq('line_user_id', line_user_id)
        .maybeSingle();
      if (ruleError) throw ruleError;
      if (!rule) return res.status(404).json({ error: 'Recurring rule not found' });
      if (!hasPayWindow(rule)) return res.status(400).json({ error: 'Only monthly rules with a pay window can be marked paid' });

      let transactionId = null;
      let restore = null;
      let updated;
      if (paid) {
        const res2 = await bills.markBillPaid(line_user_id, recurring_id, { channel: 'liff' });
        updated = res2.rule;
        transactionId = res2.transaction_id;
        restore = res2.restore || null;
      } else {
        const tid = typeof req.body.transaction_id === 'string' ? req.body.transaction_id : null;
        const out = await bills.unmarkBillPaid(line_user_id, recurring_id, { transactionId: tid, restore: req.body.restore });
        if (out && out.error) return res.status(out.status || 400).json({ error: out.error });
        updated = out;
      }
      res.json({ success: true, recurring: withPayStatus(updated), transaction_id: transactionId, restore });
    } catch (error) {
      console.error('Error in setPaid:', error);
      res.status(500).json({ error: error.message });
    }
  },

  // List a user's recurring rules
  async getRecurring(req, res) {
    try {
      const { line_user_id } = req.params;

      const { data: recurring, error } = await supabase
        .from('recurring_transactions')
        .select('*, categories ( id, name, type )')
        .eq('line_user_id', line_user_id)
        .order('next_run_date', { ascending: true })
        .order('created_at', { ascending: true }); // stable order for rules due the same day

      if (error) throw error;

      res.json({ success: true, recurring: (recurring || []).map(withPayStatus) });
    } catch (error) {
      console.error('Error in getRecurring:', error);
      res.status(500).json({ error: error.message });
    }
  },

  // Create a recurring rule. next_run_date is the first occurrence (defaults to now).
  async createRecurring(req, res) {
    try {
      const { line_user_id } = req.params;
      const { amount, description, start_date, due_date, alert, list_name, log_on_paid, from_account_id } = req.body;
      let { category_id, type, frequency, pay_start_day, pay_end_day } = req.body;
      const isBill = due_date !== undefined && due_date !== null;
      if (isBill) {
        // A bill: monthly, due on one day, track-only; category picked when not given.
        if (!bills.validYmd(due_date)) return res.status(400).json({ error: 'due_date must be YYYY-MM-DD' });
        type = 'expense';
        frequency = 'monthly';
        pay_start_day = pay_end_day = bills.dueDay(due_date);
        if (!category_id) category_id = await bills.pickBillCategory(line_user_id);
        if (!category_id) return res.status(400).json({ error: 'Add an expense category first' });
      }
      if (log_on_paid !== undefined && typeof log_on_paid !== 'boolean') return res.status(400).json({ error: 'log_on_paid must be true or false' });
      if (from_account_id && !(await bills.accountIsOwn(line_user_id, from_account_id))) return res.status(400).json({ error: 'Invalid account or account does not belong to user' });
      if (list_name !== undefined && (typeof list_name !== 'string' || !list_name.trim() || list_name.trim().length > 40)) return res.status(400).json({ error: 'List name must be 1 to 40 characters' });

      if (!category_id || !amount || !type || !frequency) {
        return res.status(400).json({ error: 'category_id, amount, type, and frequency are required' });
      }
      if (!['income', 'expense'].includes(type)) {
        return res.status(400).json({ error: 'type must be either income or expense' });
      }
      if (!FREQUENCIES.includes(frequency)) {
        return res.status(400).json({ error: `frequency must be one of: ${FREQUENCIES.join(', ')}` });
      }
      const payWindowError = validatePayWindow(pay_start_day, pay_end_day);
      if (payWindowError) {
        return res.status(400).json({ error: payWindowError });
      }

      const { data: category, error: categoryError } = await supabase
        .from('categories')
        .select('id')
        .eq('id', category_id)
        .eq('line_user_id', line_user_id)
        .single();

      if (categoryError || !category) {
        return res.status(400).json({ error: 'Invalid category or category does not belong to user' });
      }

      const { data: rule, error } = await supabase
        .from('recurring_transactions')
        .insert({
          line_user_id,
          category_id,
          amount,
          type,
          description: description || null,
          frequency,
          next_run_date: isBill ? `${due_date}T12:00:00Z` : (start_date || new Date().toISOString()),
          is_active: true,
          pay_start_day: pay_start_day || null,
          pay_end_day: pay_end_day || null,
          ...(isBill ? { track_only: true } : {}),
          ...(log_on_paid !== undefined ? { log_on_paid } : {}),
          ...(from_account_id ? { from_account_id } : {}),
        })
        .select('*, categories ( id, name, type )')
        .single();

      if (error) {
        if (error.code === 'PGRST204') return res.status(503).json({ error: 'Bills need a database update first (migration 039).', code: 'migration_needed' });
        throw error;
      }

      let billReminder = null;
      if (isBill && alert !== null) {
        const out = await bills.syncAlert(line_user_id, rule, { alert, dueYmd: due_date, listName: list_name && list_name.trim() });
        if (out.error) {
          await supabase.from('recurring_transactions').delete().eq('id', rule.id).eq('line_user_id', line_user_id);
          return res.status(out.status || 400).json(out.code ? { error: out.error, code: out.code } : { error: out.error });
        }
        billReminder = out.reminder || null;
      }

      res.status(201).json({ success: true, recurring: withPayStatus(rule), bill_reminder: billReminder });
    } catch (error) {
      console.error('Error in createRecurring:', error);
      res.status(500).json({ error: error.message });
    }
  },

  // Update a rule's fields, or toggle is_active to pause/resume it without deleting.
  async updateRecurring(req, res) {
    try {
      const { line_user_id, recurring_id } = req.params;
      const { category_id, amount, description, frequency, is_active, pay_start_day, pay_end_day, next_run_date, track_only, due_date, alert, list_name, log_on_paid, from_account_id } = req.body;

      const updateData = {};
      if (log_on_paid !== undefined) {
        if (typeof log_on_paid !== 'boolean') return res.status(400).json({ error: 'log_on_paid must be true or false' });
        updateData.log_on_paid = log_on_paid;
      }
      if (from_account_id !== undefined) {
        if (from_account_id !== null && !(await bills.accountIsOwn(line_user_id, from_account_id))) return res.status(400).json({ error: 'Invalid account or account does not belong to user' });
        updateData.from_account_id = from_account_id;
      }
      if (list_name !== undefined && (typeof list_name !== 'string' || !list_name.trim() || list_name.trim().length > 40)) return res.status(400).json({ error: 'List name must be 1 to 40 characters' });
      if (due_date !== undefined && due_date !== null) {
        if (!bills.validYmd(due_date)) return res.status(400).json({ error: 'due_date must be YYYY-MM-DD' });
        updateData.next_run_date = `${due_date}T12:00:00Z`;
        updateData.pay_start_day = updateData.pay_end_day = bills.dueDay(due_date);
      }
      if (category_id !== undefined) {
        // Only one of the user's own categories (the bare id would otherwise attach someone else's).
        const { data: category } = await supabase.from('categories').select('id').eq('id', category_id).eq('line_user_id', line_user_id).maybeSingle();
        if (!category) return res.status(400).json({ error: 'Invalid category or category does not belong to user' });
        updateData.category_id = category_id;
      }
      if (amount !== undefined) {
        const n = Number(amount);
        if (!Number.isFinite(n) || n <= 0) return res.status(400).json({ error: 'amount must be a number above 0' });
        updateData.amount = n;
      }
      if (next_run_date !== undefined && !(due_date)) {
        const d = new Date(/^\d{4}-\d{2}-\d{2}$/.test(String(next_run_date)) ? `${next_run_date}T12:00:00Z` : next_run_date);
        if (Number.isNaN(d.getTime())) return res.status(400).json({ error: 'next_run_date must be a date' });
        updateData.next_run_date = d.toISOString();
      }
      if (description !== undefined) updateData.description = description;
      if (frequency !== undefined) {
        if (!FREQUENCIES.includes(frequency)) {
          return res.status(400).json({ error: `frequency must be one of: ${FREQUENCIES.join(', ')}` });
        }
        updateData.frequency = frequency;
      }
      if (is_active !== undefined) updateData.is_active = Boolean(is_active);
      if (track_only !== undefined) updateData.track_only = Boolean(track_only);
      if (pay_start_day !== undefined || pay_end_day !== undefined) {
        const payWindowError = validatePayWindow(pay_start_day, pay_end_day);
        if (payWindowError) {
          return res.status(400).json({ error: payWindowError });
        }
        if (!due_date) {
          if (pay_start_day !== undefined) updateData.pay_start_day = pay_start_day;
          if (pay_end_day !== undefined) updateData.pay_end_day = pay_end_day;
        }
      }

      const base = supabase.from('recurring_transactions');
      const { data: rule, error } = await (Object.keys(updateData).length ? base.update(updateData) : base.select())
        .eq('id', recurring_id)
        .eq('line_user_id', line_user_id)
        .select('*, categories ( id, name, type )')
        .single();

      if (error) {
        // .single() on zero matched rows (unknown id, or not this user's) -> PGRST116
        if (error.code === 'PGRST116') return res.status(404).json({ error: 'Recurring rule not found' });
        if (error.code === 'PGRST204') return res.status(503).json({ error: 'Tracking needs a database update first (migration 026).' });
        throw error;
      }

      // The bill's alert reminder follows the rule (title, due day, list) or is set / removed by `alert`.
      let billReminder;
      const linked = await bills.linkedReminders(line_user_id, recurring_id);
      if (alert !== undefined || (linked.length && (due_date || list_name !== undefined || description !== undefined))) {
        const out = await bills.syncAlert(line_user_id, rule, { alert, dueYmd: due_date || undefined, listName: list_name && list_name.trim() });
        if (out.error) return res.status(out.status || 400).json(out.code ? { error: out.error, code: out.code } : { error: out.error });
        billReminder = out.reminder;
      }

      res.json({ success: true, recurring: withPayStatus(rule), ...(billReminder ? { bill_reminder: billReminder } : {}) });
    } catch (error) {
      console.error('Error in updateRecurring:', error);
      res.status(500).json({ error: error.message });
    }
  },

  async deleteRecurring(req, res) {
    try {
      const { line_user_id, recurring_id } = req.params;

      const { error } = await supabase
        .from('recurring_transactions')
        .delete()
        .eq('id', recurring_id)
        .eq('line_user_id', line_user_id);

      if (error) throw error;

      res.json({ success: true, message: 'Recurring rule deleted' });
    } catch (error) {
      console.error('Error in deleteRecurring:', error);
      res.status(500).json({ error: error.message });
    }
  },
};

module.exports = recurringController;
