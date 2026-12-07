import bcrypt from 'bcryptjs';
import { OAuth2Client, type TokenPayload } from 'google-auth-library';
import type { Request } from 'express';
import { User, type IUserDocument, type PrivateUserJSON } from '../models/User';
import { RefreshToken } from '../models/RefreshToken';
import { VerificationToken, type IVerificationTokenDocument } from '../models/VerificationToken';
import {
  generateAccessToken,
  generateRefreshToken,
  generateSecureToken,
  generateOTP,
  hashToken,
  hashOTP,
  refreshExpiryDate,
} from '../utils/tokens';
import { sendMail, verificationEmail, passwordResetEmail } from '../utils/email';
import type { AuthedHandler, PublicHandler } from '../types';

const CLIENT_URL = process.env.CLIENT_URL ?? 'http://localhost:3000';
const isTest = (): boolean => process.env.NODE_ENV === 'test';

export interface TokenPair {
  accessToken: string;
  refreshToken: string;
}

export interface AuthUserData extends TokenPair {
  user: PrivateUserJSON;
}

export interface RegisterData {
  user: PrivateUserJSON;
  message: string;
  /** Test mode only: returned so automated tests can verify without a mailbox. */
  verificationToken?: string;
  verificationCode?: string;
}

export interface ForgotPasswordData {
  message: string;
  /** Test mode only. */
  resetToken?: string;
  resetOtp?: string;
}

export interface GoogleUrlData {
  url: string;
}

interface RegisterBody {
  name: string;
  username: string;
  email: string;
  password: string;
}

interface VerifyEmailBody {
  token?: string;
  email?: string;
  code?: string;
}

interface LoginBody {
  email: string;
  password: string;
}

interface RefreshBody {
  refreshToken: string;
}

interface LogoutBody {
  refreshToken?: string;
}

interface ForgotPasswordBody {
  email: string;
}

interface ResetPasswordBody {
  email?: string;
  otp?: string;
  token?: string;
  newPassword: string;
}

interface GoogleLoginBody {
  idToken: string;
}

interface GoogleCallbackBody {
  code: string;
}

function clientInfo(req: Request): { userAgent: string; ip: string } {
  const userAgent = req.headers['user-agent'];
  return { userAgent: typeof userAgent === 'string' ? userAgent : '', ip: req.ip ?? '' };
}

/** Issue a fresh pair and persist the refresh token HASHED. */
async function issueTokenPair(user: IUserDocument, req: Request): Promise<TokenPair> {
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

function publicUser(user: IUserDocument): PrivateUserJSON {
  return user.toPrivateJSON();
}

// ── POST /api/auth/register ──────────────────────────────────────────────
export const register: PublicHandler<RegisterBody, Record<string, string>, RegisterData> = async (
  req,
  res,
  next,
) => {
  try {
    const { name, username, email, password } = req.body;

    const existing = await User.findOne({
      $or: [{ email: email.toLowerCase() }, { username: username.toLowerCase() }],
    });
    if (existing) {
      const field = existing.email === email.toLowerCase() ? 'email' : 'username';
      res.status(409).json({ success: false, data: null, message: `${field} already exists` });
      return;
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

    const data: RegisterData = { user: publicUser(user), message: 'Registration successful. Please verify your email.' };
    // Test mode only: return the token/code so automated tests can verify
    // without a real mailbox. NEVER do this in production.
    if (isTest()) {
      data.verificationToken = token;
      data.verificationCode = code;
    }
    res.status(201).json({ success: true, data, message: data.message });
  } catch (err) {
    next(err);
  }
};

// ── POST /api/auth/verify-email ─────────────────────────────────────────
// Accepts { token }  OR  { email, code }.
export const verifyEmail: PublicHandler<VerifyEmailBody, Record<string, string>, { user: PrivateUserJSON }> = async (
  req,
  res,
  next,
) => {
  try {
    const { token, email, code } = req.body;
    let record: IVerificationTokenDocument | null = null;

    if (token) {
      record = await VerificationToken.findOne({ tokenHash: hashToken(token), type: 'email' });
    } else if (email && code) {
      const user = await User.findOne({ email: String(email).toLowerCase() });
      if (!user) {
        res.status(400).json({ success: false, data: null, message: 'Invalid verification code' });
        return;
      }
      record = await VerificationToken.findOne({ user: user._id, type: 'email', codeHash: hashOTP(code) }).sort({
        createdAt: -1,
      });
    } else {
      res.status(400).json({ success: false, data: null, message: 'Provide either token or email + code' });
      return;
    }

    if (!record || !record.isUsable()) {
      res.status(400).json({ success: false, data: null, message: 'Invalid or expired verification token' });
      return;
    }
    const user = await User.findById(record.user);
    if (!user) {
      res.status(400).json({ success: false, data: null, message: 'Invalid verification token' });
      return;
    }

    user.isEmailVerified = true;
    await user.save();
    record.usedAt = new Date();
    await record.save();

    res.json({ success: true, data: { user: publicUser(user) }, message: 'Email verified successfully' });
  } catch (err) {
    next(err);
  }
};

// ── POST /api/auth/login ─────────────────────────────────────────────────
export const login: PublicHandler<LoginBody, Record<string, string>, AuthUserData> = async (req, res, next) => {
  try {
    const { email, password } = req.body;
    const user = await User.findOne({ email: String(email).toLowerCase() });
    if (!user || !user.passwordHash) {
      res.status(401).json({ success: false, data: null, message: 'Invalid email or password' });
      return;
    }
    const ok = await bcrypt.compare(password, user.passwordHash);
    if (!ok) {
      res.status(401).json({ success: false, data: null, message: 'Invalid email or password' });
      return;
    }
    if (!user.isEmailVerified) {
      res.status(403).json({
        success: false,
        data: null,
        message: 'Please verify your email before logging in. Check your inbox for the verification link.',
      });
      return;
    }
    const pair = await issueTokenPair(user, req);
    res.json({
      success: true,
      data: { user: publicUser(user), ...pair },
      message: 'Login successful',
    });
  } catch (err) {
    next(err);
  }
};

// ── POST /api/auth/refresh ──────────────────────────────────────────────
// Rotates the refresh token: the old one is revoked, a new pair is issued.
// A reused / revoked token is rejected (rotation-reuse detection).
export const refresh: PublicHandler<RefreshBody, Record<string, string>, AuthUserData> = async (req, res, next) => {
  try {
    const { refreshToken } = req.body;
    if (!refreshToken) {
      res.status(400).json({ success: false, data: null, message: 'refreshToken is required' });
      return;
    }

    const record = await RefreshToken.findOne({ tokenHash: hashToken(refreshToken) });
    if (!record || !record.isActive()) {
      res.status(401).json({ success: false, data: null, message: 'Invalid or expired refresh token' });
      return;
    }
    const user = await User.findById(record.user);
    if (!user) {
      res.status(401).json({ success: false, data: null, message: 'Invalid refresh token' });
      return;
    }

    // Rotate: revoke the old token first, then issue a new pair.
    record.revokedAt = new Date();
    await record.save();
    const pair = await issueTokenPair(user, req);

    res.json({
      success: true,
      data: { user: publicUser(user), ...pair },
      message: 'Tokens refreshed',
    });
  } catch (err) {
    next(err);
  }
};

// ── POST /api/auth/logout ───────────────────────────────────────────────
export const logout: PublicHandler<LogoutBody, Record<string, string>, null> = async (req, res, next) => {
  try {
    const { refreshToken } = req.body;
    if (refreshToken) {
      await RefreshToken.updateOne(
        { tokenHash: hashToken(refreshToken) },
        { $set: { revokedAt: new Date() } },
      );
    }
    res.json({ success: true, data: null, message: 'Logged out successfully' });
  } catch (err) {
    next(err);
  }
};

// ── POST /api/auth/logout-all ───────────────────────────────────────────
export const logoutAll: AuthedHandler<Record<string, unknown>, Record<string, string>, null> = async (
  req,
  res,
  next,
) => {
  try {
    await RefreshToken.updateMany(
      { user: req.user._id, revokedAt: null },
      { $set: { revokedAt: new Date() } },
    );
    res.json({ success: true, data: null, message: 'Logged out from all devices' });
  } catch (err) {
    next(err);
  }
};

// ── POST /api/auth/forgot-password ─────────────────────────────────────
// Always returns the same generic message — no user enumeration.
export const forgotPassword: PublicHandler<ForgotPasswordBody, Record<string, string>, ForgotPasswordData> = async (
  req,
  res,
  next,
) => {
  try {
    const { email } = req.body;
    const generic = 'If an account exists with this email, a password reset code was sent.';
    const user = await User.findOne({ email: String(email).toLowerCase() });
    if (!user) {
      res.json({ success: true, data: null, message: generic });
      return;
    }

    // Invalidate older unused reset tokens for this user.
    await VerificationToken.updateMany(
      { user: user._id, type: 'password-reset', usedAt: null },
      { $set: { usedAt: new Date() } },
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

    const data: ForgotPasswordData = { message: generic };
    if (isTest()) {
      data.resetToken = token;
      data.resetOtp = otp;
    }
    res.json({ success: true, data, message: generic });
  } catch (err) {
    next(err);
  }
};

// ── POST /api/auth/reset-password ────────────────────────────────────────
// Accepts { email, otp, newPassword }  OR  { token, newPassword }.
export const resetPassword: PublicHandler<ResetPasswordBody, Record<string, string>, null> = async (
  req,
  res,
  next,
) => {
  try {
    const { email, otp, token, newPassword } = req.body;
    let record: IVerificationTokenDocument | null = null;

    if (token) {
      record = await VerificationToken.findOne({ tokenHash: hashToken(token), type: 'password-reset' });
    } else if (email && otp) {
      const user = await User.findOne({ email: String(email).toLowerCase() });
      if (!user) {
        res.status(400).json({ success: false, data: null, message: 'Invalid or expired reset code' });
        return;
      }
      record = await VerificationToken.findOne({
        user: user._id,
        type: 'password-reset',
        codeHash: hashOTP(otp),
      }).sort({ createdAt: -1 });
    } else {
      res
        .status(400)
        .json({ success: false, data: null, message: 'Provide either token or email + otp, with newPassword' });
      return;
    }

    if (!record || !record.isUsable()) {
      res.status(400).json({ success: false, data: null, message: 'Invalid or expired reset code' });
      return;
    }
    const user = await User.findById(record.user);
    if (!user) {
      res.status(400).json({ success: false, data: null, message: 'Invalid or expired reset code' });
      return;
    }

    user.passwordHash = await bcrypt.hash(newPassword, 12);
    await user.save();
    record.usedAt = new Date();
    await record.save();

    // Security: a password change logs the user out everywhere.
    await RefreshToken.updateMany(
      { user: user._id, revokedAt: null },
      { $set: { revokedAt: new Date() } },
    );

    res.json({ success: true, data: null, message: 'Password reset successfully. Please log in again.' });
  } catch (err) {
    next(err);
  }
};

// ── Google OAuth 2.0 ────────────────────────────────────────────────────
function googleClient(): OAuth2Client | null {
  const clientId = process.env.GOOGLE_CLIENT_ID;
  const clientSecret = process.env.GOOGLE_CLIENT_SECRET;
  const redirectUri = process.env.GOOGLE_REDIRECT_URI;
  if (!clientId || !clientSecret) return null;
  return new OAuth2Client(clientId, clientSecret, redirectUri);
}

async function findOrCreateGoogleUser(payload: TokenPayload): Promise<IUserDocument> {
  const { sub, email, name, picture } = payload;
  if (!sub || !email) throw new Error('Invalid Google profile payload');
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
    name: name ?? base,
    username,
    email: String(email).toLowerCase(),
    passwordHash: '',
    avatarUrl: picture ?? '',
    provider: 'google',
    googleId: sub,
    isEmailVerified: true,
  });
}

// POST /api/auth/google { idToken }
export const googleLogin: PublicHandler<GoogleLoginBody, Record<string, string>, AuthUserData> = async (
  req,
  res,
  next,
) => {
  try {
    const { idToken } = req.body;
    const client = googleClient();
    if (!client) {
      res.status(501).json({
        success: false,
        data: null,
        message: 'Google sign-in is not configured. Set GOOGLE_CLIENT_ID and GOOGLE_CLIENT_SECRET in .env.',
      });
      return;
    }
    const ticket = await client.verifyIdToken({ idToken, audience: process.env.GOOGLE_CLIENT_ID });
    const payload = ticket.getPayload();
    if (!payload || !payload.email) {
      res.status(401).json({ success: false, data: null, message: 'Invalid Google ID token' });
      return;
    }
    const user = await findOrCreateGoogleUser(payload);
    const pair = await issueTokenPair(user, req);
    res.json({
      success: true,
      data: { user: publicUser(user), ...pair },
      message: 'Google sign-in successful',
    });
  } catch (err) {
    if (err instanceof Error && err.message.includes('Token used too late')) {
      res.status(401).json({ success: false, data: null, message: 'Google ID token expired' });
      return;
    }
    res.status(401).json({ success: false, data: null, message: 'Invalid Google ID token' });
  }
};

// GET /api/auth/google/url
export const googleUrl: PublicHandler<Record<string, unknown>, Record<string, string>, GoogleUrlData> = (
  _req,
  res,
) => {
  const client = googleClient();
  if (!client) {
    res.status(501).json({
      success: false,
      data: null,
      message:
        'Google sign-in is not configured. Set GOOGLE_CLIENT_ID, GOOGLE_CLIENT_SECRET and GOOGLE_REDIRECT_URI in .env.',
    });
    return;
  }
  const url = client.generateAuthUrl({
    access_type: 'offline',
    scope: ['openid', 'email', 'profile'],
  });
  res.json({ success: true, data: { url }, message: 'Google authorization URL' });
};

// POST /api/auth/google/callback { code }
export const googleCallback: PublicHandler<GoogleCallbackBody, Record<string, string>, AuthUserData> = async (
  req,
  res,
  next,
) => {
  try {
    const { code } = req.body;
    const client = googleClient();
    if (!client) {
      res.status(501).json({
        success: false,
        data: null,
        message: 'Google sign-in is not configured. Set GOOGLE_CLIENT_ID, GOOGLE_CLIENT_SECRET and GOOGLE_REDIRECT_URI in .env.',
      });
      return;
    }
    const { tokens } = await client.getToken(code);
    if (!tokens.id_token) {
      res.status(401).json({ success: false, data: null, message: 'Google did not return an ID token' });
      return;
    }
    const ticket = await client.verifyIdToken({
      idToken: tokens.id_token,
      audience: process.env.GOOGLE_CLIENT_ID,
    });
    const payload = ticket.getPayload();
    if (!payload || !payload.email) {
      res.status(401).json({ success: false, data: null, message: 'Invalid Google ID token' });
      return;
    }
    const user = await findOrCreateGoogleUser(payload);
    const pair = await issueTokenPair(user, req);
    res.json({
      success: true,
      data: { user: publicUser(user), ...pair },
      message: 'Google sign-in successful',
    });
  } catch (err) {
    next(err);
  }
};
