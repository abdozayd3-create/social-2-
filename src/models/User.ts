import mongoose, { type HydratedDocument, type Model, Schema } from 'mongoose';
import type { FollowStatus } from './Follow';

export type AuthProvider = 'local' | 'google';

/** Public view of a user — safe to send to any authenticated user. */
export interface PublicUserJSON {
  id: string;
  name: string;
  username: string;
  avatarUrl: string;
  bio: string;
  website: string;
  isPrivate: boolean;
  followersCount: number;
  followingCount: number;
  createdAt: Date;
  /** Added by GET /api/users/:id when the viewer is not the owner. */
  isFollowing?: boolean;
  followStatus?: FollowStatus | null;
}

/** Private view — only the owner ever receives this (includes email). */
export interface PrivateUserJSON extends PublicUserJSON {
  email: string;
  isEmailVerified: boolean;
  provider: AuthProvider;
}

/** Limited view of a private profile, sent with a 403 to strangers. */
export interface LimitedUserJSON {
  id: string;
  username: string;
  name: string;
  avatarUrl: string;
  isPrivate: true;
  isLimited: true;
}

export interface IUser {
  name: string;
  username: string;
  email: string;
  /** Empty for Google users (they have no local password). */
  passwordHash: string;
  avatarUrl: string;
  bio: string;
  website: string;
  isPrivate: boolean;
  isEmailVerified: boolean;
  provider: AuthProvider;
  /**
   * No `default: null` here on purpose: a sparse unique index treats an
   * explicitly stored `null` as a value, so the 2nd local user (also
   * `googleId: null`) would fail with "googleId already exists". With no
   * default the field is simply absent for local users, the sparse index
   * skips them, and only real Google ids are uniqued. (Fixed in v1.1.0.)
   */
  googleId?: string;
  followersCount: number;
  followingCount: number;
  createdAt: Date;
  updatedAt: Date;
}

export interface IUserMethods {
  toPublicJSON(): PublicUserJSON;
  toPrivateJSON(): PrivateUserJSON;
}

export type IUserDocument = HydratedDocument<IUser, IUserMethods>;
export type UserModel = Model<IUser, Record<string, never>, IUserMethods>;

const userSchema = new Schema<IUser, UserModel, IUserMethods>(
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
    passwordHash: { type: String, default: '' },
    avatarUrl: { type: String, default: '' },
    bio: { type: String, default: '', maxlength: 500 },
    website: { type: String, default: '' },
    isPrivate: { type: Boolean, default: false },
    isEmailVerified: { type: Boolean, default: false },
    provider: { type: String, enum: ['local', 'google'], default: 'local' },
    googleId: { type: String, sparse: true, unique: true },
    followersCount: { type: Number, default: 0, min: 0 },
    followingCount: { type: Number, default: 0, min: 0 },
  },
  { timestamps: true },
);

userSchema.method('toPublicJSON', function (this: IUserDocument): PublicUserJSON {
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
});

userSchema.method('toPrivateJSON', function (this: IUserDocument): PrivateUserJSON {
  return {
    ...this.toPublicJSON(),
    email: this.email,
    isEmailVerified: this.isEmailVerified,
    provider: this.provider,
  };
});

export const User: UserModel = mongoose.model<IUser, UserModel>('User', userSchema);
