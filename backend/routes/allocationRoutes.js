const express = require('express');
const router = express.Router();
const { requireOwnUser } = require('../services/lineAuth');
const { requireUuidParam } = require('../services/uuid');
// Every :line_user_id route requires that user's LINE token (services/lineAuth.js).
router.param('line_user_id', requireOwnUser);
router.param('allocation_id', requireUuidParam('allocation'));
router.param('template_id', requireUuidParam('template'));
const c = require('../controllers/allocationController');

// Literal paths before /:allocation_id.
router.get('/:line_user_id/templates', c.listTemplates);
router.post('/:line_user_id/templates', c.saveTemplate);
router.delete('/:line_user_id/templates/:template_id', c.deleteTemplate);
router.get('/:line_user_id', c.list);
router.post('/:line_user_id', c.create);
router.get('/:line_user_id/:allocation_id', c.get);
router.delete('/:line_user_id/:allocation_id', c.remove);

module.exports = router;
