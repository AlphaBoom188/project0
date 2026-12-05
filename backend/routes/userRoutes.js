const express = require('express');
const router = express.Router();
const { requireOwnUser, requireBodyUser } = require('../services/lineAuth');
const { rateLimit } = require('../services/rateLimit');
// Every :line_user_id route requires that user's LINE token (services/lineAuth.js).
router.param('line_user_id', requireOwnUser);
const userController = require('../controllers/userController');

// POST /api/users - Create or update user after LINE Login
router.post('/', requireBodyUser, userController.createOrUpdateUser); // body.line_user_id must match the token

// GET /api/users/:line_user_id - Get user profile
router.get('/:line_user_id', userController.getUser);

// PUT /api/users/:line_user_id/billing-cycle - Update billing cycle
router.put('/:line_user_id/billing-cycle', userController.updateBillingCycle);

// PATCH /api/users/:line_user_id/preferences - Update notification/thumbnail preferences
router.patch('/:line_user_id/preferences', userController.updatePreferences);

// PUT /api/users/:line_user_id/emergency-fund - Set goal_amount and/or account_id
router.put('/:line_user_id/emergency-fund', userController.updateEmergencyFund);

// PUT /api/users/:line_user_id/theme - { theme: 'light'|'dark' }: link the matching LINE rich menu
router.put('/:line_user_id/theme', rateLimit('rich-menu-theme', 30, 10 * 60 * 1000), async (req, res) => {
  const { THEME_NAMES } = require('../config/richmenu');
  const theme = req.body && req.body.theme;
  if (!THEME_NAMES.includes(theme)) return res.status(400).json({ error: `theme must be one of ${THEME_NAMES.join(', ')}` });
  try {
    res.json({ success: true, ...(await require('../services/richMenuTheme').linkThemeMenu(req.params.line_user_id, theme)) });
  } catch (e) {
    if (e.lineStatus >= 400 && e.lineStatus < 500) {
      console.warn('richmenu theme link skipped:', e.message);
      return res.json({ success: true, linked: false, reason: e.message });
    }
    console.error('richmenu theme link failed:', e.message);
    res.status(502).json({ error: "Couldn't switch the chat menu", code: 'line_unavailable' });
  }
});

// PUT /api/users/:line_user_id/payment-details - PromptPay ID / bank account for group bills
router.put('/:line_user_id/payment-details', userController.updatePaymentDetails);

// "Download my data" (PDPA access): POST .../data-export-link -> a 2-minute
// signed URL for GET .../data-export (a zip of CSVs, opened in the phone's
// browser, which can't send the Authorization header; same scheme as the CSV export).
router.post('/:line_user_id/data-export-link', (req, res) => {
  const { signExportLink } = require('../services/lineAuth');
  const u = req.params.line_user_id;
  res.json({ success: true, url: `/api/users/${encodeURIComponent(u)}/data-export?${signExportLink(u, { kind: 'data' })}` });
});
router.get('/:line_user_id/data-export', rateLimit('data-export', 10, 10 * 60 * 1000), async (req, res) => {
  // Only a link made for this export (a transactions export link is signed for the same user but isn't meant for this).
  if (req.query.sig && req.query.kind !== 'data') return res.status(401).json({ error: 'This link is for something else. Tap Download my data again.', code: 'link_invalid' });
  try {
    const { buffer, filename } = await require('../services/dataExport').buildDataExport(req.params.line_user_id);
    res.set({ 'Content-Type': 'application/zip', 'Content-Disposition': `attachment; filename="${filename}"`, 'Cache-Control': 'no-store', 'X-Robots-Tag': 'noindex' });
    res.send(buffer);
  } catch (error) {
    console.error('Error in data export:', error.message);
    res.status(500).json({ error: "Couldn't build your data file. Try again." });
  }
});

// DELETE /api/users/:line_user_id - Delete user account
router.delete('/:line_user_id', userController.deleteUser);

module.exports = router;
