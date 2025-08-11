const router = require('express').Router();
const { protect, authorize } = require('../middleware/auth');
const { myAwards } = require('../controllers/provider.controller');

router.get('/me/awards', protect, authorize('provider', 'admin'), myAwards);

module.exports = router;