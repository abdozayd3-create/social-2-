const crypto = require('crypto');
const jwt = require('jsonwebtoken');

const ACCESS_EXPIRES = process.env.ACCESS_TOKEN_EXPIRES_IN || '15m';
const REFRESH_DAYS = Number(process.env.REFRESH_TOKEN_EXPIRES_DAYS || 7);

function accessSecret() {
  return process.env.JWT_ACCESS_SECRET || process.env.JWT_SECRET || 'dev-access-secret-change-me';
}
function refreshSecret() {
  return process.env.JWT_REFRESH_SECRET || process.env.JWT_SECRET || 'dev-refresh-secret-change-me';
}

/** Short-lived JWT (15m by default). Payload is minimal: only the user id. */
function generateAccessToken(userId) {
  return jwt.sign({ sub: String(userId), type: 'access' }, accessSecret(), {
    expiresIn: ACCESS_EXPIRES,
  });
}

/** Opaque refresh token: a random string. Only its SHA-256 hash is stored in DB. */
function generateRefreshToken() {
  const token = crypto.randomBytes(48).toString('hex');
  return { token, tokenHash: hashToken(token) };
}

function hashToken(token) {
  return crypto.createHash('sha256').update(String(token)).digest('hex');
}

/** Long random token for email-verification / password-reset links. */
function generateSecureToken() {
  const token = crypto.randomBytes(32).toString('hex');
  return { token, tokenHash: hashToken(token) };
}

/** 6-digit numeric OTP, e.g. "483920". */
function generateOTP() {
  return String(Math.floor(100000 + Math.random() * 900000));
}

function hashOTP(otp) {
  return crypto.createHash('sha256').update(String(otp)).digest('hex');
}

function refreshExpiryDate() {
  return new Date(Date.now() + REFRESH_DAYS * 24 * 60 * 60 * 1000);
}

module.exports = {
  generateAccessToken,
  generateRefreshToken,
  generateSecureToken,
  generateOTP,
  hashToken,
  hashOTP,
  refreshExpiryDate,
  accessSecret,
  refreshSecret,
};
