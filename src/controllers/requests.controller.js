// controllers/requests.controller.js
const mongoose = require('mongoose');
const InsuranceRequest = require('../models/InsuranceRequest');
const User = require('../models/User'); // ✅ Fix: was missing in original

// ---- helpers ----
function isValidFutureDate(d) {
  if (!d) return false;
  const dt = new Date(d);
  return !Number.isNaN(dt.getTime()) && dt.getTime() > Date.now();
}
function pickAssetFromBody(asset) {
  if (!asset) return null;
  const a = {
    description: asset.description?.trim(),
    sumInsured: Number(asset.sumInsured),
    currency: (asset.currency || 'USD').toUpperCase(),
    location: asset.location || undefined,
    riskDetails: asset.riskDetails || undefined,
    attachments: Array.isArray(asset.attachments) ? asset.attachments : []
  };
  return a;
}

// ---- create request (company) ----
exports.createRequest = async (req, res) => {
  try {
    if (!req.user?._id) return res.status(401).json({ message: 'Unauthorized' });

    const { title, summary, targetCoverage = 100, deadline, asset } = req.body;

    // basic fields
    if (!title || !String(title).trim()) {
      return res.status(400).json({ message: 'Title is required' });
    }
    const tc = Number(targetCoverage);
    if (Number.isNaN(tc) || tc < 1 || tc > 100) {
      return res.status(400).json({ message: 'targetCoverage must be between 1 and 100' });
    }
    if (!isValidFutureDate(deadline)) {
      return res.status(400).json({ message: 'deadline must be a valid future date' });
    }

    // asset validation
    const parsedAsset = pickAssetFromBody(asset);
    if (!parsedAsset || !parsedAsset.description || Number.isNaN(parsedAsset.sumInsured)) {
      return res.status(400).json({ message: 'asset.description and asset.sumInsured are required' });
    }

    const doc = await InsuranceRequest.create({
      clientId: req.user._id,
      title: String(title).trim(),
      summary: summary ?? '',
      targetCoverage: tc,
      deadline: new Date(deadline),
      asset: parsedAsset, // ✅ new asset block
      // status defaults to 'open'
    });

    // keep response lean
    return res.status(201).json({
      _id: doc._id,
      title: doc.title,
      summary: doc.summary,
      targetCoverage: doc.targetCoverage,
      deadline: doc.deadline,
      status: doc.status,
      asset: doc.asset,
      createdAt: doc.createdAt
    });
  } catch (e) {
    console.error('createRequest error:', e?.message || e);
    if (e?.name === 'ValidationError') {
      const details = Object.values(e.errors).map((er) => er.message).join(', ');
      return res.status(400).json({ message: details || 'Validation failed' });
    }
    return res.status(500).json({ message: 'Create request failed' });
  }
};

// ---- my requests (company) ----
exports.myRequests = async (req, res) => {
  const docs = await InsuranceRequest
    .find({ clientId: req.user._id })
    .sort('-createdAt')
    .select('_id title status deadline targetCoverage asset.sumInsured asset.currency createdAt');
  res.json(docs);
};

// ---- get one (role-gated fields are handled in /:id/company endpoint) ----
exports.getRequest = async (req, res) => {
  const { id } = req.params;
  if (!mongoose.isValidObjectId(id)) {
    return res.status(400).json({ message: 'Invalid request id' });
  }
  const doc = await InsuranceRequest.findById(id);
  if (!doc) return res.status(404).json({ message: 'Request not found' });
  res.json(doc);
};

// ---- browse open requests (filters + pagination) ----
// Supports query params:
// q: text search in title/summary/asset.description
// country: asset.location.country
// minSum / maxSum: asset.sumInsured range
// before: only show with deadline <= date (ISO) (optional)
// after:  only show with deadline >= date (ISO) (default: now)
// page (1+), limit (<=50), sort ('new', 'sum_desc', 'deadline_asc')
exports.listOpenRequests = async (req, res) => {
  try {
    const page = Math.max(1, parseInt(req.query.page, 10) || 1);
    const limitRaw = parseInt(req.query.limit, 10) || 12;
    const limit = Math.max(1, Math.min(50, limitRaw));

    const q = String(req.query.q || '').trim();
    const country = String(req.query.country || '').trim();
    const sortKey = String(req.query.sort || 'new'); // 'new' | 'sum_desc' | 'deadline_asc'
    const minSum = Number(req.query.minSum);
    const maxSum = Number(req.query.maxSum);

    const now = new Date();

    const and = [
      { status: 'open' },
      { $or: [{ deadline: { $exists: false } }, { deadline: null }, { deadline: { $gt: now } }] }, // not expired
    ];

    if (q) {
      const rx = new RegExp(escapeRegex(q), 'i');
      and.push({ $or: [{ title: rx }, { summary: rx }, { 'asset.description': rx }] });
    }

    if (country) {
      const rxCountry = new RegExp(`^${escapeRegex(country)}$`, 'i'); // case-insensitive exact
      and.push({ 'asset.location.country': rxCountry });
    }

    if (Number.isFinite(minSum) || Number.isFinite(maxSum)) {
      const cond = {};
      if (Number.isFinite(minSum)) cond.$gte = minSum;
      if (Number.isFinite(maxSum)) cond.$lte = maxSum;
      and.push({ 'asset.sumInsured': cond });
    }

    const filter = { $and: and };

    let sort;
    switch (sortKey) {
      case 'sum_desc':
        sort = { 'asset.sumInsured': -1, createdAt: -1 };
        break;
      case 'deadline_asc':
        sort = { deadline: 1, createdAt: -1 };
        break;
      default:
        sort = { createdAt: -1 };
    }

    const skip = (page - 1) * limit;

    const [items, total] = await Promise.all([
      InsuranceRequest.find(filter)
        .sort(sort)
        .skip(skip)
        .limit(limit)
        .lean(),
      InsuranceRequest.countDocuments(filter),
    ]);

    res.json({
      items,
      page,
      limit,
      total,
      hasMore: page * limit < total,
    });
  } catch (e) {
    console.error('listOpenRequests error:', e);
    res.status(500).json({ message: 'Failed to load open requests' });
  }
};

// simple util
function escapeRegex(s = '') {
  return s.replace(/[.*+?^${}()|[\]\\]/g, '\\$&');
}

// ---- get company info for a request (strictly gated) ----
exports.getRequestCompany = async (req, res) => {
  try {
    const { id } = req.params;
    if (!mongoose.isValidObjectId(id)) return res.status(400).json({ message: 'Invalid request id' });

    const r = await InsuranceRequest
      .findById(id)
      .select('clientId status acceptedProviders')
      .lean();

    if (!r) return res.status(404).json({ message: 'Request not found' });

    const isAdmin = req.user.role === 'admin';
    const isOwner = String(r.clientId) === String(req.user._id);
    const isAcceptedProvider = Array.isArray(r.acceptedProviders) &&
      r.acceptedProviders.some(p => String(p) === String(req.user._id));

    if (!isAdmin && !isOwner && !isAcceptedProvider) {
      return res.status(403).json({ message: 'Company details available only to the selected provider.' });
    }

    const company = await User
      .findById(r.clientId)
      .select('_id name orgName email')
      .lean();

    if (!company) return res.status(404).json({ message: 'Company not found' });

    return res.json({
      company: { id: company._id, name: company.name, orgName: company.orgName, email: company.email },
      request: { id, status: r.status }
    });
  } catch (e) {
    console.error('getRequestCompany error:', e);
    return res.status(500).json({ message: 'Failed to load company info' });
  }
};
