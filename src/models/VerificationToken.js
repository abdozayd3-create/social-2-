const mongoose = require('mongoose');

// One document per verification / reset attempt. Both the link token and the
// OTP code are stored HASHED (SHA-256) — never in plain text.
const verificationTokenSchema = new mongoose.Schema(
  {
    user: { type: mongoose.Schema.Types.ObjectId, ref: 'User', required: true, index: true },
    tokenHash: { type: String, default: null },
    type: { type: String, enum: ['email', 'password-reset'], required: true },
    codeHash: { type: String, default: null },
    expiresAt: { type: Date, required: true },
    usedAt: { type: Date, default: null },
  },
  { timestamps: true }
);

verificationTokenSchema.index({ expiresAt: 1 }, { expireAfterSeconds: 0 });

verificationTokenSchema.methods.isUsable = function () {
  return !this.usedAt && this.expiresAt > new Date();
};

module.exports = mongoose.model('VerificationToken', verificationTokenSchema);
