const router = require('express').Router();
const { protect, authorize } = require('../middleware/auth');
const {
  approveProviderKyc,
  rejectProviderKyc,
  listPendingProviders,
  resubmitKyc,
  submitKyc,
  myKycStatus
} = require('../controllers/kyc.controller');

// Admin
router.get('/pending', protect, authorize('admin'), listPendingProviders);
router.patch('/:providerId/approve', protect, authorize('admin'), approveProviderKyc);
router.patch('/:providerId/reject', protect, authorize('admin'), rejectProviderKyc);

// Provider
router.get('/me', protect, authorize('provider'), myKycStatus);
router.post('/submit', protect, authorize('provider'), submitKyc);    // first-time submit or update while pending
router.post('/resubmit', protect, authorize('provider'), resubmitKyc); // from 'rejected' -> 'pending'

module.exports = router;
