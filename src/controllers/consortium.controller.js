const mongoose = require('mongoose');
const Bid = require('../models/Bid');
const Consortium = require('../models/Consortium');
const InsuranceRequest = require('../models/InsuranceRequest');
const User = require('../models/User'); // for KYC checks

const isId = mongoose.isValidObjectId;

exports.getConsortium = async (req, res) => {
  try {
    const { requestId } = req.params;
    if (!isId(requestId)) return res.status(400).json({ message: 'Invalid requestId' });

    // Ownership gate: only the request owner or admin
    const request = await InsuranceRequest
      .findById(requestId)
      .select('_id clientId targetCoverage status asset.sumInsured asset.currency')
      .lean();
    if (!request) return res.status(404).json({ message: 'Request not found' });

    const isOwner = String(request.clientId) === String(req.user._id);
    if (!isOwner && req.user.role !== 'admin') {
      return res.status(403).json({ message: 'Not your request' });
    }

    const doc = await Consortium.findOne({ requestId }).lean();
    // Return doc or null; include helpful meta if caller asks
    if (req.query.withMeta === '1') {
      return res.json({
        consortium: doc || null,
        meta: {
          targetCoverage: request.targetCoverage,
          status: request.status,
          sumInsured: request.asset?.sumInsured,
          currency: request.asset?.currency
        }
      });
    }
    return res.json(doc || null);
  } catch (e) {
    console.error('getConsortium error:', e);
    return res.status(500).json({ message: 'Failed to fetch consortium' });
  }
};

exports.createOrUpdateConsortium = async (req, res) => {
  try {
    const { requestId } = req.params;
    if (!isId(requestId)) return res.status(400).json({ message: 'Invalid requestId' });

    const raw = req.body.selectedBidIds;
    const ids = Array.isArray(raw) ? raw : (raw ? [raw] : []);
    if (!ids.length) return res.status(400).json({ message: 'selectedBidIds required (array or single id)' });

    const bad = ids.filter(id => !isId(id));
    if (bad.length) return res.status(400).json({ message: `Invalid bid ids: ${bad.join(', ')}` });

    const request = await InsuranceRequest
      .findById(requestId)
      .select('_id clientId status targetCoverage asset.sumInsured asset.currency')
      .lean();
    if (!request) return res.status(404).json({ message: 'Request not found' });

    const isOwner = String(request.clientId) === String(req.user._id);
    if (!isOwner && req.user.role !== 'admin') {
      return res.status(403).json({ message: 'Not your request' });
    }
    if (['finalized', 'closed'].includes(request.status)) {
      return res.status(409).json({ message: `Cannot modify consortium when request is '${request.status}'` });
    }

    // Load consortium to check lock
    let consortium = await Consortium.findOne({ requestId }).lean();
    if (consortium?.isLocked) return res.status(409).json({ message: 'Consortium already finalized' });

    // Only allow selecting bids for this request that are still pending
    const bids = await Bid.find({
      _id: { $in: ids },
      requestId,
      status: 'pending'
    }).lean();

    if (bids.length !== ids.length) {
      return res.status(404).json({ message: 'Some bids are not found, not pending, or not for this request' });
    }

    // Optional: ignore expired/withdrawn if those fields exist
    const now = new Date();
    const invalidExpired = bids.filter(b => b.validUntil && new Date(b.validUntil).getTime() < now.getTime());
    if (invalidExpired.length) {
      return res.status(409).json({ message: 'Some selected bids have expired' });
    }

    // Provider KYC must be verified
    const providerIds = [...new Set(bids.map(b => String(b.providerId)))];
    const verifiedCount = await User.countDocuments({ _id: { $in: providerIds }, role: 'provider', kycStatus: 'verified' });
    if (verifiedCount !== providerIds.length) {
      return res.status(409).json({ message: 'All selected providers must be KYC-verified' });
    }

    // Coverage math: allow assembling up to target (not beyond)
    const totalCoverage = bids.reduce((sum, b) => sum + Number(b.coveragePercent || 0), 0);
    if (totalCoverage < 1) return res.status(400).json({ message: 'Total coverage must be > 0' });
    if (totalCoverage > request.targetCoverage) {
      return res.status(400).json({ message: `Total coverage cannot exceed target (${request.targetCoverage}%)` });
    }

    // Build entries (snapshot premium currency if present, else request currency)
    const entries = bids.map(b => ({
      bidId: b._id,
      providerId: b.providerId,
      coveragePercent: b.coveragePercent,
      premium: b.premium,
      premiumCurrency: b.premiumCurrency || request.asset?.currency,
      termsSnapshot: b.terms
    }));

    // Upsert consortium, keep unlocked; set snapshots once
    const update = {
      entries,
      totalCoverage,
      isLocked: false,
      sumInsuredSnapshot: consortium?.sumInsuredSnapshot ?? request.asset?.sumInsured,
      currency: consortium?.currency ?? request.asset?.currency
    };

    const updated = await Consortium.findOneAndUpdate(
      { requestId },
      { $set: update },
      { upsert: true, new: true }
    );

    // Mark request as consortium_formed
    if (request.status !== 'consortium_formed') {
      await InsuranceRequest.updateOne(
        { _id: requestId, status: { $ne: 'consortium_formed' } },
        { $set: { status: 'consortium_formed' } }
      );
    }

    const remaining = request.targetCoverage - totalCoverage;
    req.app.get('io')?.emit('consortium:updated', {
      requestId: String(requestId),
      consortiumId: String(updated._id),
      totalCoverage,
      remainingCoverage: Math.max(0, remaining),
      selectedBidIds: ids.map(String)
    });

    return res.json(updated);
  } catch (e) {
    console.error('Consortium update error:', e);
    return res.status(500).json({ message: 'Consortium update failed', error: e.message });
  }
};

exports.finalizeConsortium = async (req, res) => {
  const session = await mongoose.startSession();
  session.startTransaction();
  try {
    const { requestId } = req.params;
    if (!mongoose.isValidObjectId(requestId)) {
      await session.abortTransaction(); session.endSession();
      return res.status(400).json({ message: 'Invalid requestId' });
    }

    const request = await InsuranceRequest.findById(requestId).session(session);
    if (!request) {
      await session.abortTransaction(); session.endSession();
      return res.status(404).json({ message: 'Request not found' });
    }
    const isOwner = String(request.clientId) === String(req.user._id);
    if (!isOwner && req.user.role !== 'admin') {
      await session.abortTransaction(); session.endSession();
      return res.status(403).json({ message: 'Not your request' });
    }
    if (request.status === 'finalized' || request.status === 'closed') {
      await session.abortTransaction(); session.endSession();
      return res.status(409).json({ message: `Request already ${request.status}` });
    }

    const consortium = await Consortium.findOne({ requestId }).session(session);
    if (!consortium) {
      await session.abortTransaction(); session.endSession();
      return res.status(400).json({ message: 'No consortium to finalize' });
    }
    if (consortium.isLocked) {
      await session.abortTransaction(); session.endSession();
      return res.status(409).json({ message: 'Consortium already finalized' });
    }
    if (!Array.isArray(consortium.entries) || consortium.entries.length === 0) {
      await session.abortTransaction(); session.endSession();
      return res.status(400).json({ message: 'Empty consortium' });
    }

    // Recompute total coverage from entries to be safe
    const total = consortium.entries.reduce((s, e) => s + Number(e.coveragePercent || 0), 0);
    const target = Number(request.targetCoverage || 100);

    if (total !== target) {
      await session.abortTransaction(); session.endSession();
      const tone = total < target ? 'less' : 'more';
      return res.status(409).json({
        message: `Cannot finalize: selected coverage is ${total}%, which is ${tone} than the target ${target}%.`
      });
    }

    // Compute selected bid/provider IDs
    const selectedBidIds = consortium.entries.map(e => e.bidId);
    let selectedProviderIds = consortium.entries.map(e => e.providerId).filter(Boolean).map(String);
    if (selectedProviderIds.length !== consortium.entries.length) {
      const selBids = await Bid.find({ _id: { $in: selectedBidIds } })
        .select('_id providerId')
        .session(session);
      selectedProviderIds = [...new Set(selBids.map(b => String(b.providerId)))];
    }
    const providerObjectIds = [...new Set(selectedProviderIds)].map(id => new mongoose.Types.ObjectId(id));

    // Accept selected bids, reject the others (for this request)
    await Bid.updateMany(
      { requestId, _id: { $in: selectedBidIds } },
      { $set: { status: 'accepted' } }
    ).session(session);

    await Bid.updateMany(
      { requestId, _id: { $nin: selectedBidIds } },
      { $set: { status: 'rejected' } }
    ).session(session);

    // Lock consortium, persist winners on the request
    consortium.isLocked = true;
    // If your Consortium schema has finalizedAt, set it; otherwise skip
    if (consortium.schema.path('finalizedAt')) {
      consortium.set('finalizedAt', new Date());
    }
    await consortium.save({ session });

    request.consortiumId = consortium._id;
    request.acceptedProviders = providerObjectIds;
    request.status = 'finalized';
    request.finalizedAt = new Date();
    await request.save({ session });

    await session.commitTransaction();
    session.endSession();

    req.app.get('io')?.emit?.('consortium:finalized', {
      requestId,
      consortiumId: String(consortium._id),
      acceptedProviders: providerObjectIds.map(String),
      totalCoverage: total,
      targetCoverage: target,
    });

    return res.json({ message: 'Consortium finalized', consortiumId: consortium._id, totalCoverage: total });
  } catch (e) {
    await session.abortTransaction();
    session.endSession();
    console.error('Finalize consortium error:', e);
    return res.status(500).json({ message: 'Finalize failed', error: e?.message });
  }
};

