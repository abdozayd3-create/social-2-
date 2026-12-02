const bcrypt = require('bcryptjs');
const { OAuth2Client } = require('google-auth-library');
const User = require('../models/User');
const RefreshToken = require('../models/RefreshToken');
const VerificationToken = require('../models/VerificationToken');
const {
  generateAccessToken,
  generateRefreshToken,
  generateSecureToken,
  generateOTP,
  hashToken,
  hashOTP,
  refreshExpiryDate,
} = require('../utils/tokens');
const { sendMail, verificationEmail, passwordResetEmail } = require('../utils/email');

const CLIENT_URL = process.env.CLIENT_URL || 'http://localhost:3000';
const isTest = () => process.env.NODE_ENV === 'test';

function clientInfo(req) {
  return { userAgent: req.headers['user-agent'] || '', ip: req.ip || '' };
}

/** Issue a fresh pair and persist the refresh token HASHED. */
async function issueTokenPair(user, req) {
  const accessToken = generateAccessToken(user._id);
  const { token, tokenHash } = generateRefreshToken();
  await RefreshToken.create({
    user: user._id,
    tokenHash,
    expiresAt: refreshExpiryDate(),
    ...clientInfo(req),
  });
  return { accessToken, refreshToken: token };
}

function publicUser(user) {
  return user.toPrivateJSON();
}

// ── POST /api/auth/register ──────────────────────────────────────────────
async function register(req, res, next) {
  try {
    const { name, username, email, password } = req.body;

    const existing = await User.findOne({ $or: [{ email: email.toLowerCase() }, { username: username.toLowerCase() }] });
    if (existing) {
      const field = existing.email === email.toLowerCase() ? 'email' : 'username';
      return res.status(409).json({ success: false, message: `${field} already exists` });
    }

    const passwordHash = await bcrypt.hash(password, 12);
    const user = await User.create({
      name,
      username: username.toLowerCase(),
      email: email.toLowerCase(),
      passwordHash,
      provider: 'local',
      isEmailVerified: false,
    });

    // Email verification: BOTH a link token (24h) and a 6-digit code.
    const { token, tokenHash } = generateSecureToken();
    const code = generateOTP();
    await VerificationToken.create({
      user: user._id,
      tokenHash,
      type: 'email',
      codeHash: hashOTP(code),
      expiresAt: new Date(Date.now() + 24 * 60 * 60 * 1000),
    });
    const link = `${CLIENT_URL}/verify-email?token=${token}`;
    console.log(`[DEV] Verify ${user.email}: link=${link} code=${code}`);
    await sendMail({ to: user.email, ...verificationEmail({ name: user.name, link, code }) });

    const data = { user: publicUser(user), message: 'Registration successful. Please verify your email.' };
    // Test mode only: return the token/code so automated tests can verify
    // without a real mailbox. NEVER do this in production.
    if (isTest()) {
      data.verificationToken = token;
      data.verificationCode = code;
    }
    return res.status(201).json({ success: true, data, message: data.message });
  } catch (err) {
    return next(err);
  }
}

// ── POST /api/auth/verify-email ─────────────────────────────────────────
// Accepts { token }  OR  { email, code }.
async function verifyEmail(req, res, next) {
  try {
    const { token, email, code } = req.body;
    let record = null;

    if (token) {
      record = await VerificationToken.findOne({ tokenHash: hashToken(token), type: 'email' });
    } else if (email && code) {
      const user = await User.findOne({ email: String(email).toLowerCase() });
      if (!user) return res.status(400).json({ success: false, message: 'Invalid verification code' });
      record = await VerificationToken.findOne({ user: user._id, type: 'email', codeHash: hashOTP(code) })
        .sort({ createdAt: -1 });
    } else {
      return res.status(400).json({ success: false, message: 'Provide either token or email + code' });
    }

    if (!record || !record.isUsable()) {
      return res.status(400).json({ success: false, message: 'Invalid or expired verification token' });
    }
    const user = await User.findById(record.user);
    if (!user) return res.status(400).json({ success: false, message: 'Invalid verification token' });

    user.isEmailVerified = true;
    await user.save();
    record.usedAt = new Date();
    await record.save();

    return res.json({ success: true, data: { user: publicUser(user) }, message: 'Email verified successfully' });
  } catch (err) {
    return next(err);
  }
}

// ── POST /api/auth/login ─────────────────────────────────────────────────
async function login(req, res, next) {
  try {
    const { email, password } = req.body;
    const user = await User.findOne({ email: String(email).toLowerCase() });
    if (!user || !user.passwordHash) {
      return res.status(401).json({ success: false, message: 'Invalid email or password' });
    }
    const ok = await bcrypt.compare(password, user.passwordHash);
    if (!ok) {
      return res.status(401).json({ success: false, message: 'Invalid email or password' });
    }
    if (!user.isEmailVerified) {
      return res.status(403).json({
        success: false,
        message: 'Please verify your email before logging in. Check your inbox for the verification link.',
      });
    }
    const pair = await issueTokenPair(user, req);
    return res.json({
      success: true,
      data: { user: publicUser(user), ...pair },
      message: 'Login successful',
    });
  } catch (err) {
    return next(err);
  }
}

// ── POST /api/auth/refresh ──────────────────────────────────────────────
// Rotates the refresh token: the old one is revoked, a new pair is issued.
// A reused / revoked token is rejected (rotation-reuse detection).
async function refresh(req, res, next) {
  try {
    const { refreshToken } = req.body;
    if (!refreshToken) return res.status(400).json({ success: false, message: 'refreshToken is required' });

    const record = await RefreshToken.findOne({ tokenHash: hashToken(refreshToken) });
    if (!record || !record.isActive()) {
      return res.status(401).json({ success: false, message: 'Invalid or expired refresh token' });
    }
    const user = await User.findById(record.user);
    if (!user) return res.status(401).json({ success: false, message: 'Invalid refresh token' });

    // Rotate: revoke the old token first, then issue a new pair.
    record.revokedAt = new Date();
    await record.save();
    const pair = await issueTokenPair(user, req);

    return res.json({
      success: true,
      data: { user: publicUser(user), ...pair },
      message: 'Tokens refreshed',
    });
  } catch (err) {
    return next(err);
  }
}

// ── POST /api/auth/logout ───────────────────────────────────────────────
async function logout(req, res, next) {
  try {
    const { refreshToken } = req.body;
    if (refreshToken) {
      await RefreshToken.updateOne(
        { tokenHash: hashToken(refreshToken) },
        { $set: { revokedAt: new Date() } }
      );
    }
    return res.json({ success: true, data: null, message: 'Logged out successfully' });
  } catch (err) {
    return next(err);
  }
}

// ── POST /api/auth/logout-all ───────────────────────────────────────────
async function logoutAll(req, res, next) {
  try {
    await RefreshToken.updateMany(
      { user: req.user._id, revokedAt: null },
      { $set: { revokedAt: new Date() } }
    );
    return res.json({ success: true, data: null, message: 'Logged out from all devices' });
  } catch (err) {
    return next(err);
  }
}

// ── POST /api/auth/forgot-password ──────────────────────────────────────
// Always returns the same generic message — no user enumeration.
async function forgotPassword(req, res, next) {
  try {
    const { email } = req.body;
    const generic = 'If an account exists with this email, a password reset code was sent.';
    const user = await User.findOne({ email: String(email).toLowerCase() });
    if (!user) return res.json({ success: true, data: null, message: generic });

    // Invalidate older unused reset tokens for this user.
    await VerificationToken.updateMany(
      { user: user._id, type: 'password-reset', usedAt: null },
      { $set: { usedAt: new Date() } }
    );

    const { token, tokenHash } = generateSecureToken();
    const otp = generateOTP();
    await VerificationToken.create({
      user: user._id,
      tokenHash,
      type: 'password-reset',
      codeHash: hashOTP(otp),
      expiresAt: new Date(Date.now() + 10 * 60 * 1000), // 10 minutes
    });
    const link = `${CLIENT_URL}/reset-password?token=${token}`;
    console.log(`[DEV] Reset ${user.email}: otp=${otp} link=${link}`);
    await sendMail({ to: user.email, ...passwordResetEmail({ name: user.name, otp, link }) });

    const data = { message: generic };
    if (isTest()) {
      data.resetToken = token;
      data.resetOtp = otp;
    }
    return res.json({ success: true, data, message: generic });
  } catch (err) {
    return next(err);
  }
}

// ── POST /api/auth/reset-password ────────────────────────────────────────
// Accepts { email, otp, newPassword }  OR  { token, newPassword }.
async function resetPassword(req, res, next) {
  try {
    const { email, otp, token, newPassword } = req.body;
    let record = null;

    if (token) {
      record = await VerificationToken.findOne({ tokenHash: hashToken(token), type: 'password-reset' });
    } else if (email && otp) {
      const user = await User.findOne({ email: String(email).toLowerCase() });
      if (!user) return res.status(400).json({ success: false, message: 'Invalid or expired reset code' });
      record = await VerificationToken.findOne({ user: user._id, type: 'password-reset', codeHash: hashOTP(otp) })
        .sort({ createdAt: -1 });
    } else {
      return res.status(400).json({ success: false, message: 'Provide either token or email + otp, with newPassword' });
    }

    if (!record || !record.isUsable()) {
      return res.status(400).json({ success: false, message: 'Invalid or expired reset code' });
    }
    const user = await User.findById(record.user);
    if (!user) return res.status(400).json({ success: false, message: 'Invalid or expired reset code' });

    user.passwordHash = await bcrypt.hash(newPassword, 12);
    await user.save();
    record.usedAt = new Date();
    await record.save();

    // Security: a password change logs the user out everywhere.
    await RefreshToken.updateMany(
      { user: user._id, revokedAt: null },
      { $set: { revokedAt: new Date() } }
    );

    return res.json({ success: true, data: null, message: 'Password reset successfully. Please log in again.' });
  } catch (err) {
    return next(err);
  }
}

// ── Google OAuth 2.0 ────────────────────────────────────────────────────
function googleClient() {
  const clientId = process.env.GOOGLE_CLIENT_ID;
  const clientSecret = process.env.GOOGLE_CLIENT_SECRET;
  const redirectUri = process.env.GOOGLE_REDIRECT_URI;
  if (!clientId || !clientSecret) return null;
  return new OAuth2Client(clientId, clientSecret, redirectUri);
}

async function findOrCreateGoogleUser(payload) {
  const { sub, email, name, picture } = payload;
  let user = await User.findOne({ googleId: sub });
  if (user) return user;
  user = await User.findOne({ email: String(email).toLowerCase() });
  if (user) {
    // Link an existing local account to Google.
    user.googleId = sub;
    user.provider = 'google';
    user.isEmailVerified = true;
    if (picture && !user.avatarUrl) user.avatarUrl = picture;
    await user.save();
    return user;
  }
  // Unique username from the email prefix, with a suffix on collision.
  const base = String(email).split('@')[0].toLowerCase().replace(/[^a-z0-9._]/g, '') || 'user';
  let username = base;
  let n = 1;
  while (await User.findOne({ username })) username = `${base}${n++}`;
  return User.create({
    name: name || base,
    username,
    email: String(email).toLowerCase(),
    passwordHash: '',
    avatarUrl: picture || '',
    provider: 'google',
    googleId: sub,
    isEmailVerified: true,
  });
}

// POST /api/auth/google { idToken }
async function googleLogin(req, res, next) {
  try {
    const { idToken } = req.body;
    const client = googleClient();
    if (!client) {
      return res.status(501).json({
        success: false,
        message: 'Google sign-in is not configured. Set GOOGLE_CLIENT_ID and GOOGLE_CLIENT_SECRET in .env.',
      });
    }
    const ticket = await client.verifyIdToken({ idToken, audience: process.env.GOOGLE_CLIENT_ID });
    const payload = ticket.getPayload();
    if (!payload || !payload.email) {
      return res.status(401).json({ success: false, message: 'Invalid Google ID token' });
    }
    const user = await findOrCreateGoogleUser(payload);
    const pair = await issueTokenPair(user, req);
    return res.json({
      success: true,
      data: { user: publicUser(user), ...pair },
      message: 'Google sign-in successful',
    });
  } catch (err) {
    if (err && err.message && err.message.includes('Token used too late')) {
      return res.status(401).json({ success: false, message: 'Google ID token expired' });
    }
    return res.status(401).json({ success: false, message: 'Invalid Google ID token' });
  }
}

// GET /api/auth/google/url
function googleUrl(req, res) {
  const client = googleClient();
  if (!client) {
    return res.status(501).json({
      success: false,
      message: 'Google sign-in is not configured. Set GOOGLE_CLIENT_ID, GOOGLE_CLIENT_SECRET and GOOGLE_REDIRECT_URI in .env.',
    });
  }
  const url = client.generateAuthUrl({
    access_type: 'offline',
    scope: ['openid', 'email', 'profile'],
  });
  return res.json({ success: true, data: { url }, message: 'Google authorization URL' });
}

// POST /api/auth/google/callback { code }
async function googleCallback(req, res, next) {
  try {
    const { code } = req.body;
    const client = googleClient();
    if (!client) {
      return res.status(501).json({
        success: false,
        message: 'Google sign-in is not configured. Set GOOGLE_CLIENT_ID, GOOGLE_CLIENT_SECRET and GOOGLE_REDIRECT_URI in .env.',
      });
    }
    const { tokens } = await client.getToken(code);
    if (!tokens.id_token) {
      return res.status(401).json({ success: false, message: 'Google did not return an ID token' });
    }
    const ticket = await client.verifyIdToken({ idToken: tokens.id_token, audience: process.env.GOOGLE_CLIENT_ID });
    const payload = ticket.getPayload();
    if (!payload || !payload.email) {
      return res.status(401).json({ success: false, message: 'Invalid Google ID token' });
    }
    const user = await findOrCreateGoogleUser(payload);
    const pair = await issueTokenPair(user, req);
    return res.json({
      success: true,
      data: { user: publicUser(user), ...pair },
      message: 'Google sign-in successful',
    });
  } catch (err) {
    return next(err);
  }
}

module.exports = {
  register,
  verifyEmail,
  login,
  refresh,
  logout,
  logoutAll,
  forgotPassword,
  resetPassword,
  googleLogin,
  googleUrl,
  googleCallback,
};
