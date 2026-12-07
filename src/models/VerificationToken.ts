import mongoose, { type HydratedDocument, type Model, Schema, type Types } from 'mongoose';
import type { IUserDocument } from './User';

export type VerificationTokenType = 'email' | 'password-reset';

// One document per verification / reset attempt. Both the link token and the
// OTP code are stored HASHED (SHA-256) — never in plain text.
export interface IVerificationToken {
  user: Types.ObjectId | IUserDocument;
  tokenHash: string | null;
  type: VerificationTokenType;
  codeHash: string | null;
  expiresAt: Date;
  usedAt: Date | null;
  createdAt: Date;
  updatedAt: Date;
}

export interface IVerificationTokenMethods {
  isUsable(): boolean;
}

export type IVerificationTokenDocument = HydratedDocument<IVerificationToken, IVerificationTokenMethods>;
export type VerificationTokenModel = Model<IVerificationToken, Record<string, never>, IVerificationTokenMethods>;

const verificationTokenSchema = new Schema<IVerificationToken, VerificationTokenModel, IVerificationTokenMethods>(
  {
    user: { type: Schema.Types.ObjectId, ref: 'User', required: true, index: true },
    tokenHash: { type: String, default: null },
    type: { type: String, enum: ['email', 'password-reset'], required: true },
    codeHash: { type: String, default: null },
    expiresAt: { type: Date, required: true },
    usedAt: { type: Date, default: null },
  },
  { timestamps: true },
);

verificationTokenSchema.index({ expiresAt: 1 }, { expireAfterSeconds: 0 });

verificationTokenSchema.method('isUsable', function (this: IVerificationTokenDocument): boolean {
  return !this.usedAt && this.expiresAt > new Date();
});

export const VerificationToken: VerificationTokenModel = mongoose.model<
  IVerificationToken,
  VerificationTokenModel
>('VerificationToken', verificationTokenSchema);
