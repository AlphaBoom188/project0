const express = require('express');
const router = express.Router();
const { requireOwnUser } = require('../services/lineAuth');
const { rateLimit } = require('../services/rateLimit');
// Every :line_user_id route requires that user's LINE token (services/lineAuth.js).
router.param('line_user_id', requireOwnUser);
const { search } = require('../controllers/searchController');

// GET /api/search/:line_user_id?q= - Home "Search everything" (60 per 10 min)
router.get('/:line_user_id', rateLimit('search', 60, 10 * 60 * 1000), search);

module.exports = router;
