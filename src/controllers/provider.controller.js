// controllers/provider.controller.js
const mongoose = require('mongoose');
const Consortium = require('../models/Consortium');
const InsuranceRequest = require('../models/InsuranceRequest'); // kept if needed elsewhere
const User = require('../models/User'); // kept if needed elsewhere

exports.myAwards = async (req, res) => {
  try {
    const page = Math.max(1, parseInt(req.query.page, 10) || 1);
    const limit = Math.min(50, Math.max(1, parseInt(req.query.limit, 10) || 20));
    const skip = (page - 1) * limit;

    const providerId = new mongoose.Types.ObjectId(req.user._id);

    const pipeline = [
      { $match: { isLocked: true } },                              // finalized consortiums
      { $unwind: '$entries' },
      { $match: { 'entries.providerId': providerId } },            // only this provider's allocation
      {
        $lookup: {                                                // join the request
          from: 'insurancerequests',
          localField: 'requestId',
          foreignField: '_id',
          as: 'req'
        }
      },
      { $unwind: '$req' },
      { $match: { 'req.status': 'finalized' } },                   // safety: only finalized requests
      {
        $lookup: {                                                // join the company
          from: 'users',
          localField: 'req.clientId',
          foreignField: '_id',
          as: 'company'
        }
      },
      { $unwind: { path: '$company', preserveNullAndEmptyArrays: true } },
      {
        $project: {
          _id: 0,
          request: {
            id: '$req._id',
            title: '$req.title',
            summary: '$req.summary',
            status: '$req.status',
            targetCoverage: '$req.targetCoverage',
            finalizedAt: '$req.finalizedAt',
            sumInsured: '$req.asset.sumInsured',
            currency: '$req.asset.currency',
            deadline: '$req.deadline'
          },
          allocation: {
            coveragePercent: '$entries.coveragePercent',
            premium: '$entries.premium',
            premiumCurrency: '$entries.premiumCurrency'
          },
          company: {
            id: '$company._id',
            name: '$company.name',
            orgName: '$company.orgName',
            email: '$company.email'
          }
        }
      },
      { $sort: { 'request.finalizedAt': -1, 'request.id': -1 } },
      {
        $facet: {
          items: [{ $skip: skip }, { $limit: limit }],
          totalCount: [{ $count: 'count' }]
        }
      }
    ];

    const [agg] = await Consortium.aggregate(pipeline);
    const items = agg?.items || [];
    const total = agg?.totalCount?.[0]?.count || 0;

    return res.json({ items, page, limit, total, hasMore: skip + items.length < total });
  } catch (e) {
    console.error('myAwards error:', e);
    return res.status(500).json({ message: 'Failed to load awards' });
  }
};
