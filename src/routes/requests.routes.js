// routes/requests.js
const router = require('express').Router();
const { protect, authorize } = require('../middleware/auth');
const {
  createRequest,
  myRequests,
  getRequest,
  listOpenRequests,
  getRequestCompany
} = require('../controllers/requests.controller');

// Company (client)
router.post('/', protect, authorize('company'), createRequest);
router.get('/mine', protect, authorize('company'), myRequests);

// Marketplace (browse open)
router.get('/open', protect, authorize('provider', 'company', 'admin'), listOpenRequests);

// Details
router.get('/:id', protect, getRequest);
router.get('/:id/company', protect, getRequestCompany);

module.exports = router;
