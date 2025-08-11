// routes/consortium.routes.js
const router = require('express').Router({ mergeParams: true });
const { protect, authorize } = require('../middleware/auth');
const { getConsortium, createOrUpdateConsortium, finalizeConsortium } = require('../controllers/consortium.controller');

router.get('/', protect, authorize('company', 'admin'), getConsortium);
router.post('/', protect, authorize('company', 'admin'), createOrUpdateConsortium);
router.post('/finalize', protect, authorize('company', 'admin'), finalizeConsortium);

module.exports = router;
