import mongoose, { type HydratedDocument, type Model, Schema, type Types } from 'mongoose';
import type { IUserDocument } from './User';

export type FollowStatus = 'pending' | 'accepted';

export interface IFollow {
  follower: Types.ObjectId | IUserDocument;
  following: Types.ObjectId | IUserDocument;
  status: FollowStatus;
  createdAt: Date;
  updatedAt: Date;
}

export type IFollowDocument = HydratedDocument<IFollow>;
export type FollowModel = Model<IFollow>;

const followSchema = new Schema<IFollow, FollowModel>(
  {
    follower: { type: Schema.Types.ObjectId, ref: 'User', required: true },
    following: { type: Schema.Types.ObjectId, ref: 'User', required: true },
    status: { type: String, enum: ['pending', 'accepted'], default: 'accepted' },
  },
  { timestamps: true },
);

// One row per (follower, following) pair — follow is idempotent by design.
followSchema.index({ follower: 1, following: 1 }, { unique: true });
followSchema.index({ following: 1, status: 1 });
followSchema.index({ follower: 1, status: 1 });

export const Follow: FollowModel = mongoose.model<IFollow, FollowModel>('Follow', followSchema);
