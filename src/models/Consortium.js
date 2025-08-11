// models/Consortium.js
const mongoose = require('mongoose');

const ConsortiumEntrySchema = new mongoose.Schema(
  {
    bidId: { type: mongoose.Schema.Types.ObjectId, ref: 'Bid', required: true },
    providerId: { type: mongoose.Schema.Types.ObjectId, ref: 'User', required: true },
    coveragePercent: { type: Number, required: true, min: 1, max: 100 },
    premium: { type: Number, required: true, min: 0 },
    premiumCurrency: { type: String, uppercase: true, minlength: 3, maxlength: 3 }, // snapshot from bid/request
    termsSnapshot: { type: String } // optional: copy of bid terms at selection time
  },
  { _id: false }
);

const ConsortiumSchema = new mongoose.Schema(
  {
    requestId: { type: mongoose.Schema.Types.ObjectId, ref: 'InsuranceRequest', required: true, index: true },
    entries: { type: [ConsortiumEntrySchema], default: [] },

    // aggregate/snapshots
    totalCoverage: { type: Number, default: 0, min: 0, max: 100 },
    sumInsuredSnapshot: { type: Number }, // helpful if request changes later
    currency: { type: String, uppercase: true, minlength: 3, maxlength: 3 },

    // locking/finalization
    isLocked: { type: Boolean, default: false },
    finalizedAt: { type: Date }
  },
  { timestamps: true }
);

// One consortium per request (if you plan multiples, remove this unique index)
ConsortiumSchema.index({ requestId: 1 }, { unique: true });

module.exports = mongoose.model('Consortium', ConsortiumSchema);
