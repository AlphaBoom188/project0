// GET /api/ops/:u/dashboard: the owner's ops dashboard (services/opsDashboard.js).
// Only for OWNER_LINE_USER_ID (after the usual LINE token check); 403 otherwise.
const express = require('express');
const router = express.Router();
const { requireOwnUser } = require('../services/lineAuth');
const { rateLimit } = require('../services/rateLimit');
const { loadDashboard, isOwner } = require('../services/opsDashboard');

router.param('line_user_id', requireOwnUser);

router.get('/:line_user_id/dashboard', rateLimit('ops', 60, 10 * 60 * 1000), async (req, res) => {
  if (!isOwner(req.params.line_user_id)) return res.status(403).json({ error: 'Not allowed', code: 'forbidden' });
  try {
    res.set('Cache-Control', 'no-store');
    res.json({ success: true, dashboard: await loadDashboard() });
  } catch (error) {
    console.error('Error in ops dashboard:', error.message);
    res.status(500).json({ error: error.message });
  }
});

module.exports = router;
