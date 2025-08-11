const router = require('express').Router({ mergeParams: true });
const { protect, authorize, requireKycVerified } = require('../middleware/auth');
const { createBid, listBidsForRequest } = require('../controllers/bids.controller');

// POST /requests/:requestId/bids
router.post('/', protect, authorize('provider'), requireKycVerified, createBid);

// GET /requests/:requestId/bids?mine=1
router.get('/', protect, listBidsForRequest);

module.exports = router;
