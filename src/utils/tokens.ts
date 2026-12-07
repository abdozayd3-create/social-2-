import crypto from 'crypto';
import jwt, { type SignOptions } from 'jsonwebtoken';
import type { Types } from 'mongoose';

// `SignOptions['expiresIn']` is jsonwebtoken's duration type ('15m', '7d',
// or seconds). The cast is safe: an invalid value fails at runtime inside
// jwt.sign, exactly as it would in the JavaScript version.
const ACCESS_EXPIRES = (process.env.ACCESS_TOKEN_EXPIRES_IN ?? '15m') as SignOptions['expiresIn'];
const REFRESH_DAYS = Number(process.env.REFRESH_TOKEN_EXPIRES_DAYS ?? 7);

export function accessSecret(): string {
  return process.env.JWT_ACCESS_SECRET ?? process.env.JWT_SECRET ?? 'dev-access-secret-change-me';
}

export function refreshSecret(): string {
  return process.env.JWT_REFRESH_SECRET ?? process.env.JWT_SECRET ?? 'dev-refresh-secret-change-me';
}

/** Short-lived JWT (15m by default). Payload is minimal: only the user id. */
export function generateAccessToken(userId: Types.ObjectId | string): string {
  return jwt.sign({ sub: String(userId), type: 'access' }, accessSecret(), {
    expiresIn: ACCESS_EXPIRES,
  });
}

/** Opaque refresh token: a random string. Only its SHA-256 hash is stored in DB. */
export function generateRefreshToken(): { token: string; tokenHash: string } {
  const token = crypto.randomBytes(48).toString('hex');
  return { token, tokenHash: hashToken(token) };
}

export function hashToken(token: string): string {
  return crypto.createHash('sha256').update(String(token)).digest('hex');
}

/** Long random token for email-verification / password-reset links. */
export function generateSecureToken(): { token: string; tokenHash: string } {
  const token = crypto.randomBytes(32).toString('hex');
  return { token, tokenHash: hashToken(token) };
}

/** 6-digit numeric OTP, e.g. "483920". */
export function generateOTP(): string {
  return String(Math.floor(100000 + Math.random() * 900000));
}

export function hashOTP(otp: string): string {
  return crypto.createHash('sha256').update(String(otp)).digest('hex');
}

export function refreshExpiryDate(): Date {
  return new Date(Date.now() + REFRESH_DAYS * 24 * 60 * 60 * 1000);
}
