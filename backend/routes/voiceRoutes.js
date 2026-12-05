const express = require('express');
const router = express.Router();
const { requireOwnUser } = require('../services/lineAuth');
const { rateLimit, LIMITS } = require('../services/rateLimit');
// Every :line_user_id route requires that user's LINE token (services/lineAuth.js).
router.param('line_user_id', requireOwnUser);
const voiceController = require('../controllers/voiceController');

// POST /api/voice/:line_user_id/transcribe - speech to text only (the app shows the words, then calls parse-text)
router.post('/:line_user_id/transcribe', rateLimit('voice', LIMITS.voice.max, LIMITS.voice.windowMs), voiceController.transcribe);

// POST /api/voice/:line_user_id/parse - Transcribe + parse a LIFF mic recording into expense fields (writes nothing)
router.post('/:line_user_id/parse', rateLimit('voice', LIMITS.voice.max, LIMITS.voice.windowMs), voiceController.parse);

// POST /api/voice/:line_user_id/parse-text - Home quick add: read a typed line (writes nothing)
router.post('/:line_user_id/parse-text', rateLimit('text', LIMITS.text.max, LIMITS.text.windowMs), voiceController.parseText);

module.exports = router;
