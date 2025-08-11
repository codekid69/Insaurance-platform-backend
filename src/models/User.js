// models/User.js
const mongoose = require('mongoose');

const KycDocumentSchema = new mongoose.Schema({
  url: { type: String, required: true },
  name: String,
  type: String,  // e.g., "application/pdf"
  size: Number
}, { _id: false });

const UserSchema = new mongoose.Schema(
  {
    name: { type: String, required: true, trim: true },
    email: { type: String, unique: true, required: true, lowercase: true, trim: true },
    passwordHash: { type: String, required: true },

    role: { type: String, enum: ['company', 'provider', 'admin'], required: true, index: true },
    orgName: { type: String, trim: true },

    // KYC status + basic profiling for providers
    kycStatus: { type: String, enum: ['pending', 'verified', 'rejected'], default: 'pending', index: true },
    kycSubmittedAt: { type: Date },
    kycVerifiedAt: { type: Date },
    kycRejectedAt: { type: Date },
    kycResubmitCount: { type: Number, default: 0 },
    kycResubmittedAt: { type: Date },

    // Optional: structured KYC info (non-sensitive)
    business: {
      country: { type: String, trim: true },
      registrationNumber: { type: String, trim: true },
      website: { type: String, trim: true }
    },
    kycDocuments: [KycDocumentSchema],

    // Admin notes
    verificationNotes: { type: String, trim: true }
  },
  {
    timestamps: true,
    toJSON: {
      transform: (_doc, ret) => {
        delete ret.passwordHash;
        return ret;
      }
    }
  }
);

UserSchema.index({ role: 1, createdAt: -1 });

module.exports = mongoose.model('User', UserSchema);
