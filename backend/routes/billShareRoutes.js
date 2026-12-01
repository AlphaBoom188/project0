// GET /b/:bill_id(?p=<participant_id>) -- the public shared-bill link with
// Open Graph tags (LINE link preview), which then opens /liff/bill.html.
const express = require('express');
const router = express.Router();
const { requireUuidParam } = require('../services/uuid');
const billController = require('../controllers/billController');

router.param('bill_id', requireUuidParam('bill'));
router.get('/:bill_id', billController.shareLanding);

module.exports = router;
