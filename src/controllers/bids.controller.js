const mongoose = require('mongoose');
const Bid = require('../models/Bid');
const InsuranceRequest = require('../models/InsuranceRequest');

exports.createBid = async (req, res) => {
  try {
    const { requestId } = req.params;
    if (!requestId || !mongoose.isValidObjectId(requestId)) {
      return res.status(400).json({ message: 'Invalid requestId' });
    }

    const { coveragePercent, premium, terms, premiumCurrency, validUntil } = req.body;

    // Input validation
    const cp = Number(coveragePercent);
    const pr = Number(premium);
    if (!Number.isFinite(cp) || cp < 1 || cp > 100) {
      return res.status(400).json({ message: 'coveragePercent must be 1–100' });
    }
    if (!Number.isFinite(pr) || pr < 0) {
      return res.status(400).json({ message: 'premium must be ≥ 0' });
    }

    // Load request with key fields
    const request = await InsuranceRequest
      .findById(requestId)
      .select('_id clientId status deadline targetCoverage asset.currency asset.sumInsured')
      .lean();

    if (!request) return res.status(404).json({ message: 'Request not found' });
    if (request.status !== 'open') {
      return res.status(409).json({ message: `Bidding is closed (status: ${request.status})` });
    }

    // Deadline enforcement
    const now = new Date();
    if (request.deadline && now.getTime() > new Date(request.deadline).getTime()) {
      return res.status(409).json({ message: 'Bidding deadline has passed' });
    }

    // One bid per provider per request (also enforced by unique index)
    const already = await Bid.findOne({ requestId, providerId: req.user._id }).lean();
    if (already) {
      return res.status(409).json({ message: 'You have already placed a bid for this request.' });
    }

    // Optional extras (schema will ignore unknown fields if you didn’t add them)
    const currency = (premiumCurrency || request.asset?.currency || 'USD').toUpperCase();
    let validUntilDt = validUntil ? new Date(validUntil) : request.deadline;
    if (validUntilDt && Number.isNaN(validUntilDt.getTime())) validUntilDt = request.deadline;
    // clamp to request.deadline if both exist
    if (validUntilDt && request.deadline && validUntilDt.getTime() > new Date(request.deadline).getTime()) {
      validUntilDt = new Date(request.deadline);
    }

    const bidDoc = {
      requestId,
      providerId: req.user._id,
      coveragePercent: cp,
      premium: pr,
      terms,
      premiumCurrency: currency,                   // will persist only if in schema
      validUntil: validUntilDt || undefined,       // will persist only if in schema
      sumInsuredSnapshot: request.asset?.sumInsured // will persist only if in schema
    };

    const bid = await Bid.create(bidDoc);

    // Realtime event
    req.app.get('io')?.emit('bid:created', {
      requestId: String(requestId),
      bid: {
        id: String(bid._id),
        providerId: String(bid.providerId),
        coveragePercent: bid.coveragePercent,
        premium: bid.premium,
        status: bid.status
      }
    });

    return res.status(201).json(bid);
  } catch (e) {
    if (e?.code === 11000) {
      return res.status(409).json({ message: 'You have already placed a bid for this request.' });
    }
    console.error('createBid error:', e);
    return res.status(500).json({ message: 'Create bid failed' });
  }
};

exports.listBidsForRequest = async (req, res) => {
  try {
    const { requestId } = req.params;
    if (!requestId || !mongoose.isValidObjectId(requestId)) {
      return res.status(400).json({ message: 'Invalid requestId' });
    }

    // Fetch the request to decide visibility
    const request = await InsuranceRequest
      .findById(requestId)
      .select('_id clientId status')
      .lean();

    if (!request) return res.status(404).json({ message: 'Request not found' });

    const mineFlag =
      String(req.query.mine || '') === '1' ||
      String(req.query.mine || '').toLowerCase() === 'true';

    // Provider’s own bid
    if (mineFlag) {
      const bid = await Bid.findOne({ requestId, providerId: req.user._id }).lean();
      if (!bid) return res.json(null);
      return res.json({
        id: bid._id,
        requestId: bid.requestId,
        coveragePercent: bid.coveragePercent,
        premium: bid.premium,
        terms: bid.terms,
        status: bid.status,
        premiumCurrency: bid.premiumCurrency,     // present if schema updated
        validUntil: bid.validUntil,               // present if schema updated
        createdAt: bid.createdAt,
        updatedAt: bid.updatedAt
      });
    }

    // Only request owner (company) or admin can list ALL bids
    const isOwner = String(request.clientId) === String(req.user._id);
    const isAdmin = req.user.role === 'admin';
    if (!isOwner && !isAdmin) {
      return res.status(403).json({ message: 'Only the request owner or admin can view all bids.' });
    }

    const bids = await Bid.find({ requestId })
      .populate({ path: 'providerId', select: 'name orgName email kycStatus' })
      .sort({ createdAt: -1 })
      .lean();

    const payload = bids.map((b) => ({
      id: b._id,
      requestId: b.requestId,
      coveragePercent: b.coveragePercent,
      premium: b.premium,
      terms: b.terms,
      status: b.status,
      premiumCurrency: b.premiumCurrency,
      validUntil: b.validUntil,
      createdAt: b.createdAt,
      updatedAt: b.updatedAt,
      provider: b.providerId
        ? {
            id: b.providerId._id,
            name: b.providerId.name,
            orgName: b.providerId.orgName,
            email: b.providerId.email,
            kycStatus: b.providerId.kycStatus
          }
        : null
    }));

    return res.json(payload);
  } catch (e) {
    console.error('listBidsForRequest error:', e);
    return res.status(500).json({ message: 'Failed to load bids' });
  }
};
