const mongoose = require('mongoose');
const User = require('../models/User');

// ---- helpers ----
const isObjectId = (id) => mongoose.isValidObjectId(id);
const sanitizeDocs = (docs) => Array.isArray(docs)
  ? docs.filter(d => d && d.url).map(d => ({
      url: String(d.url),
      name: d.name ? String(d.name) : undefined,
      type: d.type ? String(d.type) : undefined,
      size: Number.isFinite(+d.size) ? +d.size : undefined
    }))
  : [];

exports.myKycStatus = async (req, res) => {
  const u = await User.findById(req.user._id)
    .select('_id role kycStatus kycSubmittedAt kycVerifiedAt kycRejectedAt kycResubmitCount verificationNotes business kycDocuments')
    .lean();
  if (!u || u.role !== 'provider') return res.status(404).json({ message: 'Provider not found' });
  res.json(u);
};

// Providers: initial submit or update while pending
exports.submitKyc = async (req, res) => {
  const userId = req.user._id;
  const { business = {}, kycDocuments = [] } = req.body || {};

  // only providers
  const user = await User.findById(userId);
  if (!user || user.role !== 'provider') return res.status(404).json({ message: 'Provider not found' });

  // allow submit if pending OR (never submitted -> pending)
  const now = new Date();
  const set = {
    business: {
      country: business.country || user?.business?.country,
      registrationNumber: business.registrationNumber || user?.business?.registrationNumber,
      website: business.website || user?.business?.website
    },
    kycDocuments: sanitizeDocs(kycDocuments),
    kycSubmittedAt: user.kycSubmittedAt || now, // preserve first submission time
    kycStatus: 'pending'
  };

  const updated = await User.findByIdAndUpdate(userId, { $set: set }, { new: true })
    .select('_id kycStatus kycSubmittedAt kycResubmitCount')
    .lean();

  return res.json({ message: 'KYC submitted', user: updated });
};

// Providers: from rejected -> pending (limit resubmits)
exports.resubmitKyc = async (req, res) => {
  const userId = req.user._id;
  const { business = {}, kycDocuments = [] } = req.body || {};

  const updated = await User.findOneAndUpdate(
    { _id: userId, role: 'provider', kycStatus: 'rejected', kycResubmitCount: { $lt: 1 } },
    {
      $set: {
        business: {
          country: business.country,
          registrationNumber: business.registrationNumber,
          website: business.website
        },
        kycDocuments: sanitizeDocs(kycDocuments),
        kycStatus: 'pending',
        kycResubmittedAt: new Date(),
        kycSubmittedAt: new Date() // reset submission time for review queue
      },
      $inc: { kycResubmitCount: 1 }
    },
    { new: true }
  ).select('_id kycStatus kycResubmitCount kycSubmittedAt').lean();

  if (updated) {
    return res.json({
      message: 'KYC re-approval requested',
      user: updated
    });
  }

  // Detailed reasons
  const u = await User.findById(userId).lean();
  if (!u) return res.status(404).json({ message: 'User not found' });
  if (u.role !== 'provider') return res.status(403).json({ message: 'Only providers can resubmit KYC' });
  if (u.kycStatus !== 'rejected')
    return res.status(400).json({ message: `KYC status is '${u.kycStatus}'. Resubmit allowed only when 'rejected'.` });
  if ((u.kycResubmitCount ?? 0) >= 1)
    return res.status(429).json({ message: 'You have already requested KYC re-approval once. Please contact admin.' });

  return res.status(400).json({ message: 'Unable to resubmit KYC.' });
};

// Admin: list pending (with simple filters + pagination)
exports.listPendingProviders = async (req, res) => {
  const { q, page = 1, limit = 20 } = req.query;
  const pg = Math.max(1, parseInt(page, 10) || 1);
  const lim = Math.min(100, Math.max(1, parseInt(limit, 10) || 20));
  const skip = (pg - 1) * lim;

  const criteria = { role: 'provider', kycStatus: 'pending' };
  if (q && String(q).trim()) {
    const rx = new RegExp(String(q).trim(), 'i');
    Object.assign(criteria, {
      $or: [{ name: rx }, { email: rx }, { orgName: rx }, { 'business.registrationNumber': rx }]
    });
  }

  const [items, total] = await Promise.all([
    User.find(criteria)
      .select('_id name email orgName kycStatus kycSubmittedAt kycResubmitCount business.country')
      .sort({ kycSubmittedAt: -1, createdAt: -1 })
      .skip(skip).limit(lim)
      .lean(),
    User.countDocuments(criteria)
  ]);

  res.json({ items, page: pg, limit: lim, total, hasMore: skip + items.length < total });
};

// Admin: approve (set verifiedAt, optional notes)
exports.approveProviderKyc = async (req, res) => {
  const { providerId } = req.params;
  if (!isObjectId(providerId)) return res.status(400).json({ message: 'Invalid provider id' });

  const { notes } = req.body || {};
  const user = await User.findOneAndUpdate(
    { _id: providerId, role: 'provider', kycStatus: 'pending' },
    { $set: { kycStatus: 'verified', kycVerifiedAt: new Date(), verificationNotes: notes || undefined } },
    { new: true }
  ).select('_id kycStatus kycVerifiedAt').lean();

  if (!user) return res.status(404).json({ message: 'Pending provider not found' });
  res.json({ message: 'KYC verified', provider: user });
};

// Admin: reject (set rejectedAt, reason)
exports.rejectProviderKyc = async (req, res) => {
  const { providerId } = req.params;
  if (!isObjectId(providerId)) return res.status(400).json({ message: 'Invalid provider id' });

  const { reason } = req.body || {};
  const user = await User.findOneAndUpdate(
    { _id: providerId, role: 'provider', kycStatus: 'pending' },
    { $set: { kycStatus: 'rejected', kycRejectedAt: new Date(), verificationNotes: reason || 'Rejected' } },
    { new: true }
  ).select('_id kycStatus kycRejectedAt verificationNotes').lean();

  if (!user) return res.status(404).json({ message: 'Pending provider not found' });
  res.json({ message: 'KYC rejected', provider: user });
};
