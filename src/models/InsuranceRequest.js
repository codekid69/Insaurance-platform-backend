// models/InsuranceRequest.js
const mongoose = require('mongoose');

const AttachmentSchema = new mongoose.Schema({
  url: { type: String, required: true },
  name: String,
  type: String,   // mime
  size: Number    // bytes
}, { _id: false });

const LocationSchema = new mongoose.Schema({
  country: { type: String, trim: true },
  city: { type: String, trim: true },
  geo: {
    lat: { type: Number, min: -90, max: 90 },
    lng: { type: Number, min: -180, max: 180 }
  }
}, { _id: false });

const AssetSchema = new mongoose.Schema({
  description: { type: String, required: true, trim: true },
  sumInsured: { type: Number, required: true, min: 0 },
  currency: { type: String, default: 'USD', uppercase: true, minlength: 3, maxlength: 3 },
  location: LocationSchema,
  riskDetails: { type: String, trim: true },
  attachments: [AttachmentSchema]
}, { _id: false });

const InsuranceRequestSchema = new mongoose.Schema(
  {
    clientId: { type: mongoose.Schema.Types.ObjectId, ref: 'User', required: true },

    // brief + commercial target
    title: { type: String, required: true, trim: true },
    summary: { type: String, trim: true },
    targetCoverage: { type: Number, default: 100, min: 1, max: 100 }, // percent

    // bidding window
    deadline: { type: Date, required: true },

    // rich asset
    asset: { type: AssetSchema, required: true },

    // lifecycle
    status: {
      type: String,
      enum: ['open', 'consortium_formed', 'finalized', 'closed'],
      default: 'open',
      index: true
    },

    // consortium linkage
    consortiumId: { type: mongoose.Schema.Types.ObjectId, ref: 'Consortium' },

    // visibility for accepted providers (filled on finalize)
    acceptedProviders: {
      type: [{ type: mongoose.Schema.Types.ObjectId, ref: 'User' }],
      default: [],
      index: true
    },

    finalizedAt: { type: Date }
  },
  { timestamps: true }
);

// helpful indexes for marketplace filters
InsuranceRequestSchema.index({ clientId: 1, createdAt: -1 });
InsuranceRequestSchema.index({ status: 1, createdAt: -1 });
InsuranceRequestSchema.index({ status: 1, 'asset.location.country': 1, createdAt: -1 });
InsuranceRequestSchema.index({ status: 1, 'asset.sumInsured': -1 });

module.exports = mongoose.model('InsuranceRequest', InsuranceRequestSchema);
