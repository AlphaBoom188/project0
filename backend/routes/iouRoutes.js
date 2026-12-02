// People: IOUs outside group bills (services/iouStore.js, migration 035).
// Before 035 is applied: GET answers an empty list with migration_needed,
// writes answer 503 code "migration_needed".
const express = require('express');
const router = express.Router();
const { requireOwnUser } = require('../services/lineAuth');
const { requireUuidParam } = require('../services/uuid');
const { rateLimit } = require('../services/rateLimit');
const store = require('../services/iouStore');

router.param('line_user_id', requireOwnUser);
router.param('iou_id', requireUuidParam('IOU'));

const handle = (name, fn) => async (req, res) => {
  try {
    await fn(req, res);
  } catch (error) {
    if (error instanceof store.MigrationNeeded) {
      if (req.method === 'GET') return res.json({ success: true, open: [], settled: [], owed_to_me: 0, i_owe: 0, migration_needed: true });
      return res.status(503).json({ error: error.message, code: 'migration_needed' });
    }
    console.error(`Error in iou ${name}:`, error.message);
    res.status(500).json({ error: error.message });
  }
};
const withSlips = async (rows) => Promise.all(rows.map(async (i) => ({ ...i, slip_path: undefined, slip_url: i.slip_path ? await store.signSlip(i.slip_path) : null })));
const shaped = async (iou) => (await withSlips([iou]))[0];

// GET /api/ious/:u -> { open, settled (last 30 days), owed_to_me, i_owe }
router.get('/:line_user_id', handle('list', async (req, res) => {
  const out = await store.list(req.params.line_user_id);
  res.json({ success: true, ...out, open: await withSlips(out.open), settled: await withSlips(out.settled) });
}));

// POST /api/ious/:u { person_name, direction, amount, note?, due_date?, remind? }
router.post('/:line_user_id', rateLimit('iou', 60, 10 * 60 * 1000), handle('create', async (req, res) => {
  const body = req.body || {};
  const out = await store.create(req.params.line_user_id, body, { remind: body.remind === true, lang: 'en' });
  if (out.error) return res.status(400).json({ error: out.error });
  res.status(201).json({ success: true, iou: await shaped(out.iou), reminder_error: out.reminderError || null });
}));

router.put('/:line_user_id/:iou_id', handle('update', async (req, res) => {
  const out = await store.update(req.params.line_user_id, req.params.iou_id, req.body || {});
  if (out.error) return res.status(400).json({ error: out.error });
  if (out.notFound) return res.status(404).json({ error: 'IOU not found' });
  res.json({ success: true, iou: await shaped(out.iou) });
}));

// POST /api/ious/:u/:id/remind { date? } -> a reminder at 09:00 (default tomorrow)
router.post('/:line_user_id/:iou_id/remind', rateLimit('iou', 60, 10 * 60 * 1000), handle('remind', async (req, res) => {
  const iou = await store.get(req.params.line_user_id, req.params.iou_id);
  if (!iou) return res.status(404).json({ error: 'IOU not found' });
  if (iou.status !== 'open') return res.status(400).json({ error: 'This one is already settled' });
  const out = await store.addReminder(req.params.line_user_id, iou, { ymd: (req.body && req.body.date) || iou.due_date || null });
  if (out.error) return res.status(400).json({ error: out.error });
  res.json({ success: true, iou: await shaped(out.iou), reminder: out.reminder });
}));

// POST /api/ious/:u/:id/settle { image_base64? } -> settled by slip or by hand
router.post('/:line_user_id/:iou_id/settle', handle('settle', async (req, res) => {
  const b64 = req.body && typeof req.body.image_base64 === 'string' ? req.body.image_base64.replace(/^data:image\/\w+;base64,/, '') : null;
  const imageBuffer = b64 ? Buffer.from(b64, 'base64') : null;
  if (imageBuffer && (imageBuffer.length < 100 || imageBuffer.length > 8 * 1024 * 1024)) return res.status(400).json({ error: 'That photo is too small or too large' });
  const out = await store.settle(req.params.line_user_id, req.params.iou_id, { imageBuffer });
  if (out.notFound) return res.status(404).json({ error: 'IOU not found' });
  if (out.already) return res.status(409).json({ error: 'Already settled', iou: await shaped(out.iou) });
  res.json({ success: true, iou: await shaped(out.iou) });
}));

router.post('/:line_user_id/:iou_id/reopen', handle('reopen', async (req, res) => {
  const out = await store.reopen(req.params.line_user_id, req.params.iou_id);
  if (out.notFound) return res.status(404).json({ error: 'IOU not found' });
  res.json({ success: true, iou: await shaped(out.iou) });
}));

router.delete('/:line_user_id/:iou_id', handle('delete', async (req, res) => {
  await store.remove(req.params.line_user_id, req.params.iou_id);
  res.json({ success: true });
}));

module.exports = router;
