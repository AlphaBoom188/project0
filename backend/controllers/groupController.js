// LIFF side of LINE group bills (migrations 016 + 019, 031). Bills are created in
// the group chat (controllers/lineGroupHandler.js) or from the app (createBill);
// here members see them, pay (PromptPay QR / bank details + slip upload), and the owner confirms, marks
// paid or cancels. Every change is announced back in the group chat.
const supabase = require('../config/supabase');
const ledger = require('../services/groupLedger');
const notify = require('../services/groupBillNotify');
const { memberStatus, paidPositions, unpaidShares, unpaidTotal, owesOn, memberBalances, leaderboard } = require('../services/groupBillMath');
const { bangkokParts, bangkokMidnight, getBangkokYmd } = require('../services/bangkokDay');
const { promptPayPayload, formatPromptPayId } = require('../services/promptpay');
const { fromCents, toCents } = require('../services/billSplit');
const { equalShares } = require('../services/groupSplitMath');
const flex = require('../services/groupBillFlex');
const { say, langOf } = require('../services/voice');

const nameOf = (names, id) => names.get(id) || `Member ${String(id).slice(-4)}`;

async function groupsFor(lineUserId) {
  const { data, error } = await supabase
    .from('line_group_members')
    .select('group_id, left_at, line_groups ( group_id, name, source_type, is_active )')
    .eq('line_user_id', lineUserId);
  if (error) throw error;
  return data;
}

const sumCents = (list) => list.reduce((sum, s) => sum + toCents(s.share), 0);

// What I owe on others' open bills, and what's still owed to me on mine.
function myTotals(bills, me) {
  let owe = 0;
  let owed = 0;
  for (const b of bills) {
    if (b.status !== 'open') continue;
    if (b.payer_line_user_id === me) owed += sumCents(unpaidShares(b));
    else owe += sumCents(unpaidShares(b).filter((s) => s.line_user_id === me));
  }
  return { my_owe: fromCents(owe), my_owed: fromCents(owed) };
}

// Who is behind the totals, for the Home rows ("Ann and Bo owe you · 2 of 4
// paid", "Slip sent · waiting for Ann"): names in order of first open bill.
function whoOwes(bills, me, names) {
  const owesMe = [];
  const iOwe = [];
  const waitingOn = [];
  let paid = 0;
  let shares = 0;
  const add = (list, id) => { const n = nameOf(names, id); if (!list.includes(n)) list.push(n); };
  for (const b of bills) {
    if (b.status !== 'open') continue;
    if (b.payer_line_user_id === me) {
      const owing = owesOn(b);
      shares += owing.length;
      paid += owing.filter((s) => s.paid_at).length;
      unpaidShares(b).forEach((s) => add(owesMe, s.line_user_id));
    } else {
      const mine = unpaidShares(b).find((s) => s.line_user_id === me);
      if (!mine) continue;
      add(mine.slip_status === 'pending' ? waitingOn : iOwe, b.payer_line_user_id);
    }
  }
  return { owes_me: owesMe, i_owe: iOwe, slip_waiting_on: waitingOn, my_bills_paid: paid, my_bills_shares: shares };
}

function billSummary(b, names, me) {
  const owing = owesOn(b);
  const mine = b.shares.find((s) => s.line_user_id === me);
  return {
    id: b.id,
    description: b.description,
    amount: b.amount,
    status: b.status,
    created_at: b.created_at,
    owner_name: nameOf(names, b.payer_line_user_id),
    is_owner: b.payer_line_user_id === me,
    my_status: memberStatus(b, me),
    my_share: mine ? mine.share : null,
    paid_count: owing.filter((s) => s.paid_at).length,
    owe_count: owing.length,
    pending_slips: b.payer_line_user_id === me ? owing.filter((s) => !s.paid_at && s.slip_status === 'pending').length : 0,
  };
}

// Loads a bill the user may see (member of its group) or sends 404.
async function loadBill(req, res) {
  const { line_user_id, bill_id } = req.params;
  const bill = await ledger.getBill(bill_id);
  if (!bill || !(await ledger.isMember(bill.group_id, line_user_id))) {
    res.status(404).json({ error: 'Bill not found' });
    return null;
  }
  return bill;
}

async function loadOwnedOpenBill(req, res) {
  const bill = await loadBill(req, res);
  if (!bill) return null;
  if (bill.payer_line_user_id !== req.params.line_user_id) {
    res.status(403).json({ error: 'Only the person who paid can do this', code: 'forbidden' });
    return null;
  }
  if (bill.status !== 'open') {
    res.status(409).json({ error: `This bill is already ${bill.status === 'paid' ? 'fully paid' : 'cancelled'}` });
    return null;
  }
  return bill;
}

const fail = (res, label) => (error) => {
  console.error(`Error in ${label}:`, error);
  res.status(500).json({ error: error.message });
};


// The Groups page's member list (current members; ids stay server-side):
// open-bill balances from the viewer's side, plus this Bangkok month's
// fastest-payer counts (same window and math as the chat "rank").
function groupMembers(bills, members, names, me, now = new Date()) {
  const { year, month } = bangkokParts(now);
  const board = leaderboard(bills, bangkokMidnight(year, month, 1).toISOString(), bangkokMidnight(year, month + 1, 1).toISOString());
  const ranks = new Map(board.rows.map((r, i) => [r.line_user_id, { ...r, rank: i + 1 }]));
  const rows = memberBalances(bills, me, members.map((m) => m.line_user_id)).map((r) => {
    const rk = ranks.get(r.line_user_id);
    return {
      name: nameOf(names, r.line_user_id),
      is_me: r.line_user_id === me,
      owes_me: r.owes_me,
      i_owe: r.i_owe,
      unpaid_total: r.unpaid_total,
      unpaid_bills: r.unpaid_bills,
      rank: rk ? rk.rank : null,
      firsts: rk ? rk.first : 0,
    };
  });
  // Me first, then whoever owes the most, then by name.
  rows.sort((a, b) => Number(b.is_me) - Number(a.is_me) || Number(b.unpaid_total) - Number(a.unpaid_total) || a.name.localeCompare(b.name));
  return {
    members: rows,
    top_host: board.topHost ? { name: nameOf(names, board.topHost.line_user_id), bills: board.topHost.bills } : null,
  };
}

// ---- Bills created and reminded from the app ----

const MAX_BILL = 1000000;
const REMIND_EVERY_MS = 6 * 60 * 60 * 1000;
const isYmd = (v) => /^\d{4}-\d{2}-\d{2}$/.test(v) && new Date(`${v}T00:00:00Z`).toISOString().slice(0, 10) === v;

// Validates a create-bill body against the group's current members.
// -> { error } | { amount, description, shares, dueDate, split }
function billFromBody(body, me, memberIds) {
  const b = body || {};
  const description = typeof b.description === 'string' ? b.description.trim() : '';
  if (!description) return { error: 'description is required' };
  if (description.length > 100) return { error: 'description must be at most 100 characters' };
  const amount = Number(b.amount);
  if (!Number.isFinite(amount) || amount <= 0) return { error: 'amount must be more than 0' };
  if (amount > MAX_BILL) return { error: 'amount must be at most 1,000,000' };
  const cents = toCents(amount);
  if (Math.abs(cents - amount * 100) > 1e-6) return { error: 'amount can have at most 2 decimals' };
  const split = b.split === undefined || b.split === null ? 'equal' : b.split;
  if (split !== 'equal' && split !== 'amounts') return { error: "split must be 'equal' or 'amounts'" };
  if (b.include_me !== undefined && typeof b.include_me !== 'boolean') return { error: 'include_me must be true or false' };
  const includeMe = b.include_me !== false;
  let dueDate = null;
  if (b.due_date !== undefined && b.due_date !== null && b.due_date !== '') {
    if (typeof b.due_date !== 'string' || !isYmd(b.due_date)) return { error: 'due_date must be YYYY-MM-DD' };
    if (b.due_date < getBangkokYmd()) return { error: 'due_date is in the past' };
    dueDate = b.due_date;
  }
  const members = new Set(memberIds);
  let shares;
  if (split === 'equal') {
    let ids;
    if (b.participant_ids !== undefined && b.participant_ids !== null) {
      if (!Array.isArray(b.participant_ids) || b.participant_ids.some((id) => typeof id !== 'string')) return { error: 'participant_ids must be a list of member ids' };
      ids = [...new Set(b.participant_ids)];
      if (ids.some((id) => !members.has(id))) return { error: 'Everyone on the bill must be a member of this group' };
    } else {
      ids = [...members];
    }
    ids = ids.filter((id) => id !== me);
    if (!ids.length) return { error: 'Pick at least one other member' };
    shares = equalShares(amount, includeMe ? [me, ...ids] : ids, me);
  } else {
    const a = b.amounts;
    if (!a || typeof a !== 'object' || Array.isArray(a)) return { error: 'amounts must be an object of member id -> amount' };
    const entries = Object.entries(a);
    if (entries.some(([id]) => !members.has(id))) return { error: 'Everyone on the bill must be a member of this group' };
    if (!includeMe && entries.some(([id]) => id === me)) return { error: "amounts includes you, but include_me is false" };
    let total = 0;
    shares = [];
    for (const [id, v] of entries) {
      const n = Number(v);
      if (!Number.isFinite(n) || n <= 0 || Math.abs(toCents(n) - n * 100) > 1e-6) return { error: 'Each amount must be more than 0, with at most 2 decimals' };
      total += toCents(n);
      shares.push({ line_user_id: id, share: fromCents(toCents(n)) });
    }
    if (!shares.some((x) => x.line_user_id !== me)) return { error: 'Pick at least one other member' };
    if (total !== cents) return { error: `The amounts add up to ${fromCents(total)}, not ${fromCents(cents)}` };
  }
  return { amount: fromCents(cents), description, shares, dueDate, split };
}

function createdBillJson(bill, names, groupName, dueDate, me) {
  return {
    id: bill.id,
    group_id: bill.group_id,
    group_name: groupName,
    description: bill.description,
    amount: bill.amount,
    status: bill.status,
    created_at: bill.created_at,
    due_date: dueDate,
    is_owner: bill.payer_line_user_id === me,
    unpaid_total: unpaidTotal(bill),
    shares: bill.shares.map((s) => ({
      line_user_id: s.line_user_id,
      name: nameOf(names, s.line_user_id),
      share: s.share,
      status: memberStatus(bill, s.line_user_id),
      is_me: s.line_user_id === me,
    })),
  };
}

const groupController = {
  // GET /api/groups/:line_user_id/postable -- groups a bill can be posted to
  // from the app: the user is a current member and the bot is still in it.
  // Members (with ids) feed the "Who's in?" picker.
  async postableGroups(req, res) {
    try {
      const { line_user_id } = req.params;
      const memberships = (await groupsFor(line_user_id)).filter((m) => !m.left_at && m.line_groups && m.line_groups.is_active);
      const groups = await Promise.all(memberships.map(async (m) => {
        const members = await ledger.listMembers(m.group_id);
        return {
          group_id: m.group_id,
          name: m.line_groups.name,
          source_type: m.line_groups.source_type,
          member_count: members.length,
          members: members.map((x) => ({ line_user_id: x.line_user_id, name: x.display_name || `Member ${String(x.line_user_id).slice(-4)}`, is_me: x.line_user_id === line_user_id })),
        };
      }));
      groups.sort((a, b) => String(a.name || '').localeCompare(String(b.name || '')));
      res.json({ success: true, groups });
    } catch (error) {
      fail(res, 'postableGroups')(error);
    }
  },

  // POST /api/groups/:line_user_id/:group_id/bills -- the user paid; a bill
  // split equally or by amount among members, posted to the group like
  // "+ข้าว 600" (bill card + tag line; a push, so it uses the OA quota).
  async createBill(req, res) {
    try {
      const { line_user_id, group_id } = req.params;
      const { data: group, error } = await supabase.from('line_groups').select('group_id, name, is_active').eq('group_id', group_id).maybeSingle();
      if (error) throw error;
      if (!group) return res.status(404).json({ error: 'Group not found' });
      const members = await ledger.listMembers(group_id);
      const memberIds = members.map((m) => m.line_user_id);
      if (!memberIds.includes(line_user_id)) return res.status(403).json({ error: "You're not in this group", code: 'forbidden' });
      if (!group.is_active) return res.status(409).json({ error: 'Muek is no longer in this group', code: 'group_inactive' });
      const parsed = billFromBody(req.body, line_user_id, memberIds);
      if (parsed.error) return res.status(400).json({ error: parsed.error });
      const { bill: created } = await ledger.addBill({
        group, payerId: line_user_id, amount: parsed.amount, description: parsed.description, shares: parsed.shares, dueDate: parsed.dueDate,
      });
      const dueDate = parsed.dueDate ? created.due_date || null : null;
      const [bill, names] = await Promise.all([ledger.getBill(created.id), ledger.memberNames(group_id)]);
      bill.due_date = dueDate;
      const posted = await notify.pushToGroup(group_id, await notify.billMessages(bill, names));
      res.status(201).json({ success: true, posted, split: parsed.split, bill: createdBillJson(bill, names, group.name, dueDate, line_user_id) });
    } catch (error) {
      fail(res, 'createBill')(error);
    }
  },

  // POST /api/groups/:line_user_id/bills/:bill_id/remind -- the owner tags
  // everyone who still owes on this bill in the group. Once per bill per 6 h.
  async remindBill(req, res) {
    try {
      const bill = await loadOwnedOpenBill(req, res);
      if (!bill) return;
      const owing = unpaidShares(bill).map((s) => s.line_user_id);
      if (!owing.length) return res.json({ success: true, sent: 0 });
      const last = await ledger.lastRemindedAt(bill.id);
      const wait = last + REMIND_EVERY_MS - Date.now();
      if (wait > 0) {
        res.set('Retry-After', String(Math.ceil(wait / 1000)));
        return res.status(429).json({ error: 'You already reminded everyone about this bill. Try again later.', code: 'remind_throttled', retry_after: Math.ceil(wait / 1000), next_at: new Date(last + REMIND_EVERY_MS).toISOString() });
      }
      const lang = langOf(bill.description);
      const message = flex.mentionMessage(owing, say('group.digest.tag', lang, { tags: '' }), { max: 20, lang });
      const posted = await notify.pushToGroup(bill.group_id, [message]);
      if (!posted) return res.status(502).json({ error: "Couldn't post in the group. Is Muek still in it?", code: 'push_failed' });
      await ledger.markReminded(bill.id);
      res.json({ success: true, sent: owing.length });
    } catch (error) {
      fail(res, 'remindBill')(error);
    }
  },
  // GET /api/groups/:line_user_id -- every group the user is (or was) in, with
  // open-bill totals. Newest activity first.
  async listGroups(req, res) {
    try {
      const { line_user_id } = req.params;
      const memberships = await groupsFor(line_user_id);
      const groups = await Promise.all(memberships.map(async (m) => {
        const [bills, members, names] = await Promise.all([ledger.listBills(m.group_id, { limit: 200 }), ledger.listMembers(m.group_id), ledger.memberNames(m.group_id)]);
        return {
          group_id: m.group_id,
          name: m.line_groups.name,
          source_type: m.line_groups.source_type,
          is_active: m.line_groups.is_active,
          member_count: members.length,
          i_left: !!m.left_at,
          open_bills: bills.filter((b) => b.status === 'open').length,
          ...myTotals(bills, line_user_id),
          ...whoOwes(bills, line_user_id, names),
          last_activity: bills.length ? bills[0].created_at : null,
        };
      }));
      groups.sort((a, b) => String(b.last_activity || '').localeCompare(String(a.last_activity || '')));
      res.json({ success: true, groups });
    } catch (error) {
      fail(res, 'listGroups')(error);
    }
  },

  // GET /api/groups/:line_user_id/:group_id -- one group: open bills first,
  // then the 20 most recent closed ones. 404 unless the user is (or was) a member.
  async getGroup(req, res) {
    try {
      const { line_user_id, group_id } = req.params;
      const membership = (await groupsFor(line_user_id)).find((m) => m.group_id === group_id);
      if (!membership) return res.status(404).json({ error: 'Group not found' });
      const [bills, names, members] = await Promise.all([ledger.listBills(group_id, { limit: 200 }), ledger.memberNames(group_id), ledger.listMembers(group_id)]);
      const open = bills.filter((b) => b.status === 'open');
      const closed = bills.filter((b) => b.status !== 'open').slice(0, 20);
      res.json({
        success: true,
        group: {
          group_id,
          name: membership.line_groups.name,
          source_type: membership.line_groups.source_type,
          is_active: membership.line_groups.is_active,
          member_count: members.length,
        },
        ...myTotals(bills, line_user_id),
        ...groupMembers(bills, members, names, line_user_id),
        open_bills: open.map((b) => billSummary(b, names, line_user_id)),
        closed_bills: closed.map((b) => billSummary(b, names, line_user_id)),
      });
    } catch (error) {
      fail(res, 'getGroup')(error);
    }
  },

  // GET /api/groups/:line_user_id/bills/:bill_id -- one bill for a member:
  // who paid, the owner's payment details (with a PromptPay QR payload for
  // the viewer's unpaid share) and, for the owner, the slips to check.
  async getBill(req, res) {
    try {
      const { line_user_id } = req.params;
      const bill = await loadBill(req, res);
      if (!bill) return;
      const names = await ledger.memberNames(bill.group_id);
      const isOwner = bill.payer_line_user_id === line_user_id;
      const positions = paidPositions(bill);
      const { data: owner } = await supabase.from('users')
        .select('promptpay_id, bank_name, bank_account_no, bank_account_name').eq('line_user_id', bill.payer_line_user_id).maybeSingle();
      const mine = bill.shares.find((s) => s.line_user_id === line_user_id);
      const myStatus = memberStatus(bill, line_user_id);
      const payable = bill.status === 'open' && (myStatus === 'unpaid' || myStatus === 'slip_pending');
      const { data: group } = await supabase.from('line_groups').select('name').eq('group_id', bill.group_id).maybeSingle();

      const shares = await Promise.all(bill.shares
        .slice()
        .sort((a, b) => Number(b.line_user_id === bill.payer_line_user_id) - Number(a.line_user_id === bill.payer_line_user_id))
        .map(async (s) => {
          const own = s.line_user_id === line_user_id;
          return {
            line_user_id: s.line_user_id,
            name: nameOf(names, s.line_user_id),
            share: s.share,
            status: memberStatus(bill, s.line_user_id),
            paid_at: s.paid_at,
            paid_method: s.paid_method,
            position: positions.get(s.line_user_id) || null,
            is_me: own,
            slip_status: isOwner || own ? s.slip_status : null,
            slip_url: (isOwner || own) && s.slip_status === 'pending' ? await ledger.signSlip(s.slip_path) : null,
          };
        }));

      res.json({
        success: true,
        bill: {
          id: bill.id,
          group_id: bill.group_id,
          group_name: group ? group.name : null,
          description: bill.description,
          amount: bill.amount,
          status: bill.status,
          created_at: bill.created_at,
          closed_at: bill.closed_at,
          owner_name: nameOf(names, bill.payer_line_user_id),
          is_owner: isOwner,
          my_status: myStatus,
          my_share: mine ? mine.share : null,
          unpaid_total: unpaidTotal(bill),
          shares,
        },
        pay_to: payable && owner ? {
          name: nameOf(names, bill.payer_line_user_id),
          promptpay_id: owner.promptpay_id ? formatPromptPayId(owner.promptpay_id) : null,
          promptpay_payload: owner.promptpay_id ? promptPayPayload(owner.promptpay_id, mine.share) : null,
          bank_name: owner.bank_name,
          bank_account_no: owner.bank_account_no,
          bank_account_name: owner.bank_account_name,
        } : null,
      });
    } catch (error) {
      fail(res, 'getBill')(error);
    }
  },

  // POST /api/groups/:line_user_id/bills/:bill_id/slip { image_base64 }
  // The member sends their transfer slip; the owner is asked to confirm it.
  async uploadSlip(req, res) {
    try {
      const { line_user_id } = req.params;
      const bill = await loadBill(req, res);
      if (!bill) return;
      const status = memberStatus(bill, line_user_id);
      if (bill.status !== 'open') return res.status(409).json({ error: `This bill is already ${bill.status === 'paid' ? 'fully paid' : 'cancelled'}` });
      if (status === 'paid') return res.status(409).json({ error: 'Your share is already paid' });
      if (status !== 'unpaid' && status !== 'slip_pending') return res.status(400).json({ error: "You don't owe anything on this bill" });
      const b64 = String((req.body && req.body.image_base64) || '').replace(/^data:image\/\w+;base64,/, '');
      if (!b64) return res.status(400).json({ error: 'image_base64 is required' });
      let path;
      try {
        path = await ledger.saveSlip(bill, line_user_id, Buffer.from(b64, 'base64'));
      } catch (error) {
        if (/unsupported image|Input buffer|corrupt/i.test(error.message)) return res.status(400).json({ error: "That file isn't an image we can read" });
        throw error;
      }
      const notified = await notify.notifySlip(bill, line_user_id);
      res.json({ success: true, slip_status: 'pending', notified, slip_url: await ledger.signSlip(path) });
    } catch (error) {
      fail(res, 'uploadSlip')(error);
    }
  },

  // POST /api/groups/:line_user_id/bills/:bill_id/shares/:member_id/confirm
  // Owner: the slip is good (or, with no slip, they were paid some other way).
  async confirmShare(req, res) {
    try {
      const bill = await loadOwnedOpenBill(req, res);
      if (!bill) return;
      const { member_id } = req.params;
      const share = bill.shares.find((s) => s.line_user_id === member_id);
      if (!share || member_id === bill.payer_line_user_id) return res.status(404).json({ error: 'Member not found on this bill' });
      if (share.paid_at) return res.status(409).json({ error: 'Already paid' });
      const method = share.slip_status === 'pending' ? 'slip' : 'marked';
      const result = await ledger.markSharePaid(bill, member_id, method);
      if (!result.ok) return res.status(409).json({ error: 'Already paid' });
      await notify.notifyPaid(result.bill, member_id, method);
      res.json({ success: true, method, position: result.position, fully_paid: result.fullyPaid });
    } catch (error) {
      fail(res, 'confirmShare')(error);
    }
  },

  // POST /api/groups/:line_user_id/bills/:bill_id/shares/:member_id/reject
  // Owner: the slip doesn't check out; the member is asked to send it again.
  async rejectSlip(req, res) {
    try {
      const bill = await loadOwnedOpenBill(req, res);
      if (!bill) return;
      const ok = await ledger.rejectSlip(bill, req.params.member_id);
      if (!ok) return res.status(409).json({ error: 'No slip waiting from this member' });
      await notify.notifyRejected(bill, req.params.member_id);
      res.json({ success: true });
    } catch (error) {
      fail(res, 'rejectSlip')(error);
    }
  },

  // POST /api/groups/:line_user_id/bills/:bill_id/cancel -- owner voids the bill.
  async cancelBill(req, res) {
    try {
      const bill = await loadOwnedOpenBill(req, res);
      if (!bill) return;
      if (!(await ledger.cancelBill(bill))) return res.status(409).json({ error: 'This bill is already closed' });
      await notify.notifyCancelled(bill, req.params.line_user_id);
      res.json({ success: true });
    } catch (error) {
      fail(res, 'cancelBill')(error);
    }
  },
};

module.exports = groupController;
