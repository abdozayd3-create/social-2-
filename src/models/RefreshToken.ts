import mongoose, { type HydratedDocument, type Model, Schema, type Types } from 'mongoose';
import type { IUserDocument } from './User';

// Refresh tokens are stored HASHED (SHA-256) — the plain token is only ever
// sent to the client once, at login / refresh time.
export interface IRefreshToken {
  user: Types.ObjectId | IUserDocument;
  tokenHash: string;
  expiresAt: Date;
  revokedAt: Date | null;
  userAgent: string;
  ip: string;
  createdAt: Date;
  updatedAt: Date;
}

export interface IRefreshTokenMethods {
  isActive(): boolean;
}

export type IRefreshTokenDocument = HydratedDocument<IRefreshToken, IRefreshTokenMethods>;
export type RefreshTokenModel = Model<IRefreshToken, Record<string, never>, IRefreshTokenMethods>;

const refreshTokenSchema = new Schema<IRefreshToken, RefreshTokenModel, IRefreshTokenMethods>(
  {
    user: { type: Schema.Types.ObjectId, ref: 'User', required: true, index: true },
    tokenHash: { type: String, required: true, unique: true },
    expiresAt: { type: Date, required: true },
    revokedAt: { type: Date, default: null },
    userAgent: { type: String, default: '' },
    ip: { type: String, default: '' },
  },
  { timestamps: true },
);

// Expired tokens are removed automatically by MongoDB.
refreshTokenSchema.index({ expiresAt: 1 }, { expireAfterSeconds: 0 });

refreshTokenSchema.method('isActive', function (this: IRefreshTokenDocument): boolean {
  return !this.revokedAt && this.expiresAt > new Date();
});

export const RefreshToken: RefreshTokenModel = mongoose.model<IRefreshToken, RefreshTokenModel>(
  'RefreshToken',
  refreshTokenSchema,
);
