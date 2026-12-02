const mongoose = require('mongoose');

const userSchema = new mongoose.Schema(
  {
    name: { type: String, required: true, trim: true, maxlength: 100 },
    username: {
      type: String,
      required: true,
      unique: true,
      trim: true,
      lowercase: true,
      minlength: 3,
      maxlength: 30,
      match: [/^[a-z0-9._]+$/, 'Username may contain only letters, numbers, dot and underscore'],
    },
    email: {
      type: String,
      required: true,
      unique: true,
      trim: true,
      lowercase: true,
      match: [/^\S+@\S+\.\S+$/, 'Invalid email'],
    },
    // Empty for Google users (they have no local password).
    passwordHash: { type: String, default: '' },
    avatarUrl: { type: String, default: '' },
    bio: { type: String, default: '', maxlength: 500 },
    website: { type: String, default: '' },
    isPrivate: { type: Boolean, default: false },
    isEmailVerified: { type: Boolean, default: false },
    provider: { type: String, enum: ['local', 'google'], default: 'local' },
    // No `default: null` here on purpose: a sparse unique index treats an
    // explicitly stored `null` as a value, so the 2nd local user (also
    // googleId: null) would fail with "googleId already exists". With no
    // default the field is simply absent for local users, the sparse index
    // skips them, and only real Google ids are uniqued. (Fixed in v1.1.0 —
    // the old code only passed when the index had not finished building yet.)
    googleId: { type: String, sparse: true, unique: true },
    followersCount: { type: Number, default: 0, min: 0 },
    followingCount: { type: Number, default: 0, min: 0 },
  },
  { timestamps: true }
);

userSchema.methods.toPublicJSON = function () {
  return {
    id: String(this._id),
    name: this.name,
    username: this.username,
    avatarUrl: this.avatarUrl,
    bio: this.bio,
    website: this.website,
    isPrivate: this.isPrivate,
    followersCount: this.followersCount,
    followingCount: this.followingCount,
    createdAt: this.createdAt,
  };
};

userSchema.methods.toPrivateJSON = function () {
  return { ...this.toPublicJSON(), email: this.email, isEmailVerified: this.isEmailVerified, provider: this.provider };
};

module.exports = mongoose.model('User', userSchema);
