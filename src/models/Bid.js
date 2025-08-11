const mongoose = require('mongoose');

const BidSchema = new mongoose.Schema(
  {
    requestId: { type: mongoose.Schema.Types.ObjectId, ref: 'InsuranceRequest', required: true, index: true },
    providerId: { type: mongoose.Schema.Types.ObjectId, ref: 'User', required: true, index: true }, // provider
    coveragePercent: { type: Number, required: true, min: 1, max: 100 },

    // Money: keep Number for now; in prod prefer Decimal128 or minor units (cents)
    premium: { type: Number, required: true, min: 0 },
    premiumCurrency: { type: String, uppercase: true, minlength: 3, maxlength: 3 },

    terms: { type: String },

    // Lifecycle
    validUntil: { type: Date }, // must be <= request.deadline on create/update
    status: {
      type: String,
      enum: ['pending', 'accepted', 'rejected', 'withdrawn', 'expired'],
      default: 'pending',
      index: true
    },
    withdrawnAt: { type: Date },
    revisedAt: { type: Date },

    // Optional snapshot to protect against later request edits
    sumInsuredSnapshot: { type: Number }
  },
  { timestamps: true }
);

BidSchema.index({ requestId: 1, providerId: 1 }, { unique: true });
BidSchema.index({ requestId: 1, status: 1, createdAt: -1 });
BidSchema.index({ providerId: 1, createdAt: -1 });

module.exports = mongoose.model('Bid', BidSchema);
