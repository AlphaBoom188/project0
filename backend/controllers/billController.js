const supabase = require('../config/supabase');
const { extractReceiptItems } = require('../services/billItemExtraction');
const { computeEqualSplit, validateCustomAmounts, computeItemizedSplit, sumItemCents, toCents } = require('../services/billSplit');

const { promptPayPayload, normalizePromptPayId } = require('../services/promptpay');
const sharp = require('sharp');
const { isUuid } = require('../services/uuid');

const SPLIT_TYPES = ['equal', 'custom', 'itemized'];
const escHtml = (s) => String(s).replace(/[&<>"']/g, (c) => ({ '&': '&amp;', '<': '&lt;', '>': '&gt;', '"': '&quot;', "'": '&#39;' }[c]));
// ฿1,200 or ฿1,200.50
function formatTotal(amount) {
  const n = Number(amount) || 0;
  return `฿${n.toLocaleString('en-US', { minimumFractionDigits: Number.isInteger(n) ? 0 : 2, maximumFractionDigits: 2 })}`;
}

// The public views read the creator's name and PromptPay id with the bill
// (service role); only derived values (last 4, QR payload) ever leave here.
async function loadPublicBill(billId) {
  const { data, error } = await supabase
    .from('shared_bills')
    .select('id, title, total_amount, status, created_at, users ( display_name, promptpay_id, bank_name, bank_account_no, bank_account_name ), shared_bill_participants ( id, display_name, amount_owed, is_paid )')
    .eq('id', billId)
    .maybeSingle();
  if (error || !data) return null;
  return data;
}

// Link preview: beige band, white card, title and total (Fusion colours).
function renderOgPng(title, total) {
  const t = String(title || 'Shared bill').trim();
  const shown = t.length > 34 ? `${t.slice(0, 33)}…` : t;
  const font = 'Inter, Helvetica Neue, Helvetica, Arial, Thonburi, sans-serif';
  const svg = `<svg xmlns="http://www.w3.org/2000/svg" width="1200" height="630" viewBox="0 0 1200 630">
<rect width="1200" height="630" fill="#C0B49C"/>
<rect x="80" y="80" width="1040" height="470" rx="40" fill="#FFFFFF"/>
<text x="150" y="200" font-family="${font}" font-size="40" font-weight="600" fill="#5C5F64">Shared bill</text>
<text x="150" y="320" font-family="${font}" font-size="76" font-weight="700" fill="#303236">${escHtml(shown)}</text>
<text x="150" y="460" font-family="${font}" font-size="110" font-weight="700" fill="#E65416">${escHtml(formatTotal(total))}</text>
</svg>`;
  return sharp(Buffer.from(svg)).png({ compressionLevel: 9 }).toBuffer();
}

// Recomputes and persists a bill's status: 'settled' once every participant
// has paid, 'active' otherwise (so un-marking a payment reopens it too).
async function refreshBillStatus(billId) {
  const { data: participants, error } = await supabase
    .from('shared_bill_participants')
    .select('is_paid')
    .eq('bill_id', billId);
  if (error) throw error;

  const allPaid = participants.length > 0 && participants.every((p) => p.is_paid);
  const { error: updateError } = await supabase
    .from('shared_bills')
    .update({ status: allPaid ? 'settled' : 'active' })
    .eq('id', billId);
  if (updateError) throw updateError;
}

const billController = {
  // OCR itemized extraction for building an 'itemized' split -- read-only,
  // doesn't touch the database (nothing is created until the bill itself is).
  async scanReceiptItems(req, res) {
    try {
      const { image_base64 } = req.body;
      if (!image_base64) {
        return res.status(400).json({ error: 'image_base64 is required' });
      }
      const data = await extractReceiptItems(image_base64);
      res.json({ success: true, data });
    } catch (error) {
      console.error('Error in scanReceiptItems:', error);
      res.status(500).json({ error: error.message });
    }
  },

  async getBills(req, res) {
    try {
      const { line_user_id } = req.params;
      const { data: bills, error } = await supabase
        .from('shared_bills')
        .select('*, shared_bill_participants ( id, display_name, amount_owed, is_paid )')
        .eq('line_user_id', line_user_id)
        .order('created_at', { ascending: false });
      if (error) throw error;
      res.json({ success: true, bills });
    } catch (error) {
      console.error('Error in getBills:', error);
      res.status(500).json({ error: error.message });
    }
  },

  async getBillDetail(req, res) {
    try {
      const { line_user_id, bill_id } = req.params;
      const { data: bill, error } = await supabase
        .from('shared_bills')
        .select('*, shared_bill_participants ( * ), shared_bill_items ( * )')
        .eq('id', bill_id)
        .eq('line_user_id', line_user_id)
        .single();
      if (error) throw error;
      res.json({ success: true, bill });
    } catch (error) {
      console.error('Error in getBillDetail:', error);
      res.status(500).json({ error: error.message });
    }
  },

  async createBill(req, res) {
    try {
      const { line_user_id } = req.params;
      const { title, total_amount, split_type, participants, items } = req.body;

      if (!title || !total_amount || !split_type) {
        return res.status(400).json({ error: 'title, total_amount, and split_type are required' });
      }
      if (!SPLIT_TYPES.includes(split_type)) {
        return res.status(400).json({ error: `split_type must be one of: ${SPLIT_TYPES.join(', ')}` });
      }
      if (!Array.isArray(participants) || participants.length === 0) {
        return res.status(400).json({ error: 'participants must be a non-empty array' });
      }
      for (const p of participants) {
        if (!p.display_name || !p.display_name.trim()) {
          return res.status(400).json({ error: 'Every participant needs a display_name' });
        }
      }

      let amounts;
      if (split_type === 'equal') {
        amounts = computeEqualSplit(total_amount, participants.length);
      } else if (split_type === 'custom') {
        amounts = participants.map((p) => p.amount_owed);
        const validationError = validateCustomAmounts(amounts);
        if (validationError) return res.status(400).json({ error: validationError });
      } else {
        if (!Array.isArray(items) || items.length === 0) {
          return res.status(400).json({ error: 'items must be a non-empty array for an itemized split' });
        }
        for (const item of items) {
          if (!item.name || typeof item.amount !== 'number' || item.amount <= 0) {
            return res.status(400).json({ error: 'Every item needs a name and a positive amount' });
          }
        }
        if (sumItemCents(items) !== toCents(total_amount)) {
          return res.status(400).json({ error: 'total_amount must equal the sum of all item amounts' });
        }
        const result = computeItemizedSplit(items, participants.length);
        if (result.error) return res.status(400).json({ error: result.error });
        amounts = result.amounts;
      }

      const { data: bill, error: billError } = await supabase
        .from('shared_bills')
        .insert({ line_user_id, title, total_amount, split_type, status: 'active' })
        .select()
        .single();
      if (billError) throw billError;

      const { data: insertedParticipants, error: participantsError } = await supabase
        .from('shared_bill_participants')
        .insert(participants.map((p, i) => ({ bill_id: bill.id, display_name: p.display_name.trim(), amount_owed: amounts[i] })))
        .select();
      if (participantsError) throw participantsError;

      if (split_type === 'itemized') {
        const { error: itemsError } = await supabase.from('shared_bill_items').insert(
          items.map((item) => ({
            bill_id: bill.id,
            name: item.name,
            amount: item.amount,
            participant_id:
              item.participant_index === null || item.participant_index === undefined
                ? null
                : insertedParticipants[item.participant_index].id,
          }))
        );
        if (itemsError) throw itemsError;
      }

      res.status(201).json({ success: true, bill: { ...bill, shared_bill_participants: insertedParticipants } });
    } catch (error) {
      console.error('Error in createBill:', error);
      res.status(500).json({ error: error.message });
    }
  },

  async updateParticipant(req, res) {
    try {
      const { line_user_id, bill_id, participant_id } = req.params;
      const { is_paid } = req.body;
      if (typeof is_paid !== 'boolean') {
        return res.status(400).json({ error: 'is_paid (boolean) is required' });
      }

      const { data: bill, error: billError } = await supabase
        .from('shared_bills')
        .select('id')
        .eq('id', bill_id)
        .eq('line_user_id', line_user_id)
        .single();
      if (billError || !bill) return res.status(404).json({ error: 'Bill not found' });

      await updateParticipantPaidState(bill_id, participant_id, is_paid, res);
    } catch (error) {
      console.error('Error in updateParticipant:', error);
      res.status(500).json({ error: error.message });
    }
  },

  async deleteBill(req, res) {
    try {
      const { line_user_id, bill_id } = req.params;
      const { error } = await supabase.from('shared_bills').delete().eq('id', bill_id).eq('line_user_id', line_user_id);
      if (error) throw error;
      res.json({ success: true, message: 'Bill deleted' });
    } catch (error) {
      console.error('Error in deleteBill:', error);
      res.status(500).json({ error: error.message });
    }
  },

  // Public, unauthenticated by design: the bill_id is an unguessable UUID and
  // acts as the access token, the same model a payment-split share link uses.
  // Lets a participant who never opens the app view their share and self-mark
  // it paid, without the creator needing to resolve a second LINE account.
  //
  // ?p=<participant_id> is the per-payer Pay page: only that participant, the
  // bill title/total, the creator's name, the last 4 digits of their PromptPay
  // id and the QR payload for exactly that share. Without p: names and paid or
  // unpaid only (nobody sees anyone else's amount).
  async getPublicBill(req, res) {
    try {
      const { bill_id } = req.params;
      const pid = req.query.p;
      if (pid !== undefined && !isUuid(pid)) return res.status(400).json({ error: 'Invalid participant id' });
      const bill = await loadPublicBill(bill_id);
      if (!bill) return res.status(404).json({ error: 'Bill not found' });

      const base = {
        id: bill.id,
        title: bill.title,
        total_amount: bill.total_amount,
        status: bill.status,
        created_at: bill.created_at,
        creator_display_name: bill.users ? bill.users.display_name : null,
      };
      if (pid === undefined) {
        return res.json({
          success: true,
          bill: {
            ...base,
            participants: bill.shared_bill_participants
              .map(({ id, display_name, is_paid }) => ({ id, display_name, is_paid }))
              .sort((a, b) => a.display_name.localeCompare(b.display_name)),
          },
        });
      }

      const p = bill.shared_bill_participants.find((x) => x.id === pid);
      if (!p) return res.status(404).json({ error: 'Participant not found on this bill' });
      const ppId = normalizePromptPayId(bill.users && bill.users.promptpay_id);
      // Once this share is paid or the bill is settled, the link stops carrying
      // the full numbers (and the QR, which contains the PromptPay number):
      // only the last 4 digits remain (owner 2026-12-05).
      const payable = !p.is_paid && bill.status !== 'settled';
      res.json({
        success: true,
        bill: {
          ...base,
          promptpay_last4: ppId ? ppId.slice(-4) : null,
          qr_payload: ppId && payable ? promptPayPayload(ppId, p.amount_owed) : null,
          // The payer's own link only (owner 2026-12-04): the full PromptPay
          // number and bank details, so they can copy them into a bank app.
          // The list view (no ?p=) never carries any of this.
          pay_to: !payable ? null : {
            name: base.creator_display_name,
            promptpay_id: ppId,
            bank_name: (bill.users && bill.users.bank_name) || null,
            bank_account_no: (bill.users && bill.users.bank_account_no) || null,
            bank_account_name: (bill.users && bill.users.bank_account_name) || null,
          },
          participant: { id: p.id, display_name: p.display_name, amount_owed: p.amount_owed, is_paid: p.is_paid },
        },
      });
    } catch (error) {
      console.error('Error in getPublicBill:', error);
      res.status(500).json({ error: error.message });
    }
  },

  // 1200x630 link-preview image: the title and total only (no names).
  async getPublicBillOgImage(req, res) {
    try {
      const bill = await loadPublicBill(req.params.bill_id);
      if (!bill) return res.status(404).json({ error: 'Bill not found' });
      const png = await renderOgPng(bill.title, bill.total_amount);
      res.set('Cache-Control', 'public, max-age=3600').type('png').send(png);
    } catch (error) {
      console.error('Error in getPublicBillOgImage:', error);
      res.status(500).json({ error: 'Could not draw the preview' });
    }
  },

  // GET /b/:bill_id(?p=) -- the link to share: Open Graph tags for LINE's link
  // preview, then straight on to the Pay page.
  async shareLanding(req, res) {
    try {
      const { bill_id } = req.params;
      const pid = isUuid(req.query.p) ? req.query.p : null;
      const bill = await loadPublicBill(bill_id);
      if (!bill) return res.status(404).type('text').send('Bill not found');
      const origin = String(process.env.PUBLIC_BASE_URL || '').replace(/\/+$/, '') || `${req.protocol}://${req.get('host')}`;
      const target = `/liff/bill.html?id=${bill.id}${pid ? `&p=${pid}` : ''}`;
      const title = `${bill.title} · ${formatTotal(bill.total_amount)}`;
      const image = `${origin}/api/bills/public/${bill.id}/og.png`;
      res.set('Cache-Control', 'no-cache').type('html').send(`<!DOCTYPE html>
<html lang="en"><head><meta charset="UTF-8" />
<meta name="viewport" content="width=device-width, initial-scale=1" />
<title>${escHtml(title)}</title>
<meta property="og:type" content="website" />
<meta property="og:site_name" content="Muek" />
<meta property="og:title" content="${escHtml(title)}" />
<meta property="og:description" content="See your share and pay with PromptPay" />
<meta property="og:image" content="${escHtml(image)}" />
<meta property="og:image:width" content="1200" />
<meta property="og:image:height" content="630" />
<meta property="og:url" content="${escHtml(origin + target)}" />
<meta name="twitter:card" content="summary_large_image" />
<meta http-equiv="refresh" content="0; url=${escHtml(target)}" />
</head><body><p><a href="${escHtml(target)}">Open the bill</a></p>
<script>location.replace(${JSON.stringify(target)});</script></body></html>`);
    } catch (error) {
      console.error('Error in shareLanding:', error);
      res.status(500).type('text').send('Something went wrong');
    }
  },

  async updatePublicParticipant(req, res) {
    try {
      const { bill_id, participant_id } = req.params;
      const { is_paid } = req.body;
      if (typeof is_paid !== 'boolean') {
        return res.status(400).json({ error: 'is_paid (boolean) is required' });
      }
      await updateParticipantPaidState(bill_id, participant_id, is_paid, res);
    } catch (error) {
      console.error('Error in updatePublicParticipant:', error);
      res.status(500).json({ error: error.message });
    }
  },
};

// Shared by the creator-scoped and public settlement endpoints.
async function updateParticipantPaidState(billId, participantId, isPaid, res) {
  const { data: participant, error } = await supabase
    .from('shared_bill_participants')
    .update({ is_paid: isPaid, paid_at: isPaid ? new Date().toISOString() : null })
    .eq('id', participantId)
    .eq('bill_id', billId)
    .select()
    .single();
  if (error || !participant) return res.status(404).json({ error: 'Participant not found on this bill' });

  await refreshBillStatus(billId);

  res.json({ success: true, participant });
}

module.exports = billController;
