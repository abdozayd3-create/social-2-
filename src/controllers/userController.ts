import mongoose, { Types } from 'mongoose';
import type { Request } from 'express';
import { User, type IUserDocument, type LimitedUserJSON, type PrivateUserJSON, type PublicUserJSON } from '../models/User';
import { Follow, type FollowStatus } from '../models/Follow';
import type { AuthedHandler, Pagination } from '../types';

export interface FollowRequestsData {
  requests: Array<{ id: string; follower: PublicUserJSON | null; createdAt: Date }>;
  page: number;
  limit: number;
  total: number;
}

export interface UsersListData {
  users: PublicUserJSON[];
  page: number;
  limit: number;
  total: number;
}

export interface SuggestionsData {
  users: Array<PublicUserJSON & { mutualFollowersCount: number }>;
}

export interface SettingsData {
  settings: {
    isPrivate: boolean;
    isEmailVerified?: boolean;
    email?: string;
    username?: string;
    provider?: string;
  };
}

export interface FollowData {
  status: FollowStatus;
}

function parseQueryInt(value: unknown, fallback: number): number {
  if (typeof value === 'string') {
    const parsed = parseInt(value, 10);
    return Number.isNaN(parsed) ? fallback : parsed;
  }
  return fallback;
}

function parsePagination(req: Request): Pagination {
  const page = Math.max(1, parseQueryInt(req.query.page, 1) || 1);
  const limit = Math.min(50, Math.max(1, parseQueryInt(req.query.limit, 10) || 10));
  return { page, limit, skip: (page - 1) * limit };
}

function limitedProfile(user: IUserDocument): LimitedUserJSON {
  return {
    id: String(user._id),
    username: user.username,
    name: user.name,
    avatarUrl: user.avatarUrl,
    isPrivate: true,
    isLimited: true,
  };
}

/** Can req.user see target's full profile? Self, public, or accepted follower. */
async function canViewFullProfile(requesterId: Types.ObjectId | string, target: IUserDocument): Promise<boolean> {
  if (!target.isPrivate) return true;
  if (String(target._id) === String(requesterId)) return true;
  const follow = await Follow.findOne({ follower: requesterId, following: target._id, status: 'accepted' });
  return Boolean(follow);
}

async function getFollowStatus(
  requesterId: Types.ObjectId | string,
  targetId: Types.ObjectId | string,
): Promise<FollowStatus | null> {
  const f = await Follow.findOne({ follower: requesterId, following: targetId });
  return f ? f.status : null;
}

// ── GET /api/users/me ───────────────────────────────────────────────────
export const getMe: AuthedHandler<Record<string, unknown>, Record<string, string>, { user: PrivateUserJSON }> = (
  req,
  res,
) => {
  res.json({ success: true, data: { user: req.user.toPrivateJSON() }, message: 'Profile retrieved' });
};

// ── PATCH /api/users/me ─────────────────────────────────────────────────
interface UpdateMeBody {
  name?: string;
  bio?: string;
  avatarUrl?: string;
  website?: string;
}

export const updateMe: AuthedHandler<UpdateMeBody, Record<string, string>, { user: PrivateUserJSON }> = async (
  req,
  res,
  next,
) => {
  try {
    const { name, bio, avatarUrl, website } = req.body;
    if (name !== undefined) req.user.name = name;
    if (bio !== undefined) req.user.bio = bio;
    if (avatarUrl !== undefined) req.user.avatarUrl = avatarUrl;
    if (website !== undefined) req.user.website = website;
    await req.user.save();
    res.json({ success: true, data: { user: req.user.toPrivateJSON() }, message: 'Profile updated' });
  } catch (err) {
    next(err);
  }
};

// ── GET /api/users/:id ──────────────────────────────────────────────────
export const getUserById: AuthedHandler<
  Record<string, unknown>,
  { id: string },
  { user: PublicUserJSON | PrivateUserJSON | LimitedUserJSON }
> = async (req, res, next) => {
  try {
    const target = await User.findById(req.params.id);
    if (!target) {
      res.status(404).json({ success: false, data: null, message: 'User not found' });
      return;
    }

    const isSelf = String(target._id) === String(req.user._id);
    if (!isSelf && !(await canViewFullProfile(req.user._id, target))) {
      res.status(403).json({
        success: false,
        data: { user: limitedProfile(target) },
        message: 'This profile is private',
      });
      return;
    }
    const data: PublicUserJSON | PrivateUserJSON = isSelf ? target.toPrivateJSON() : target.toPublicJSON();
    data.isFollowing = isSelf ? false : Boolean(await getFollowStatus(req.user._id, target._id));
    data.followStatus = isSelf ? null : await getFollowStatus(req.user._id, target._id);
    res.json({ success: true, data: { user: data }, message: 'Profile retrieved' });
  } catch (err) {
    if (err instanceof Error && err.name === 'CastError') {
      res.status(404).json({ success: false, data: null, message: 'User not found' });
      return;
    }
    next(err);
  }
};

// ── POST /api/users/:id/follow ──────────────────────────────────────────
export const followUser: AuthedHandler<Record<string, unknown>, { id: string }, FollowData> = async (
  req,
  res,
  next,
) => {
  try {
    const targetId = req.params.id;
    if (String(targetId) === String(req.user._id)) {
      res.status(400).json({ success: false, data: null, message: 'You cannot follow yourself' });
      return;
    }
    const target = await User.findById(targetId);
    if (!target) {
      res.status(404).json({ success: false, data: null, message: 'User not found' });
      return;
    }

    const existing = await Follow.findOne({ follower: req.user._id, following: targetId });
    if (existing) {
      // Idempotent: following again returns the current status.
      res.json({ success: true, data: { status: existing.status }, message: `Already ${existing.status}` });
      return;
    }

    const status: FollowStatus = target.isPrivate ? 'pending' : 'accepted';
    await Follow.create({ follower: req.user._id, following: targetId, status });

    if (status === 'accepted') {
      await User.updateOne({ _id: req.user._id }, { $inc: { followingCount: 1 } });
      await User.updateOne({ _id: targetId }, { $inc: { followersCount: 1 } });
    }
    res.status(201).json({
      success: true,
      data: { status },
      message: status === 'pending' ? 'Follow request sent' : 'Followed successfully',
    });
  } catch (err) {
    if (err instanceof Error && err.name === 'CastError') {
      res.status(404).json({ success: false, data: null, message: 'User not found' });
      return;
    }
    if (typeof err === 'object' && err !== null && 'code' in err && err.code === 11000) {
      res.json({ success: true, data: { status: 'accepted' }, message: 'Already following' });
      return;
    }
    next(err);
  }
};

// ── DELETE /api/users/:id/follow ────────────────────────────────────────
export const unfollowUser: AuthedHandler<Record<string, unknown>, { id: string }, null> = async (req, res, next) => {
  try {
    const targetId = req.params.id;
    const existing = await Follow.findOne({ follower: req.user._id, following: targetId });
    if (!existing) {
      res.status(404).json({ success: false, data: null, message: 'You are not following this user' });
      return;
    }

    if (existing.status === 'accepted') {
      await User.updateOne({ _id: req.user._id }, { $inc: { followingCount: -1 } });
      await User.updateOne({ _id: targetId }, { $inc: { followersCount: -1 } });
      // Guard against negative counts (e.g. after manual edits).
      await User.updateMany(
        { _id: { $in: [req.user._id, targetId] }, followersCount: { $lt: 0 } },
        { $set: { followersCount: 0 } },
      );
      await User.updateMany(
        { _id: { $in: [req.user._id, targetId] }, followingCount: { $lt: 0 } },
        { $set: { followingCount: 0 } },
      );
    }
    await existing.deleteOne();
    res.json({ success: true, data: null, message: 'Unfollowed successfully' });
  } catch (err) {
    if (err instanceof Error && err.name === 'CastError') {
      res.status(404).json({ success: false, data: null, message: 'User not found' });
      return;
    }
    next(err);
  }
};

// ── POST /api/users/:id/follow/accept ─── :id = the follower ───────────
export const acceptFollow: AuthedHandler<Record<string, unknown>, { id: string }, FollowData> = async (
  req,
  res,
  next,
) => {
  try {
    const followerId = req.params.id;
    const request = await Follow.findOne({ follower: followerId, following: req.user._id, status: 'pending' });
    if (!request) {
      res.status(404).json({ success: false, data: null, message: 'Follow request not found' });
      return;
    }

    request.status = 'accepted';
    await request.save();
    await User.updateOne({ _id: followerId }, { $inc: { followingCount: 1 } });
    await User.updateOne({ _id: req.user._id }, { $inc: { followersCount: 1 } });
    res.json({ success: true, data: { status: 'accepted' }, message: 'Follow request accepted' });
  } catch (err) {
    next(err);
  }
};

// ── POST /api/users/:id/follow/reject ───────────────────────────────────
export const rejectFollow: AuthedHandler<Record<string, unknown>, { id: string }, null> = async (req, res, next) => {
  try {
    const followerId = req.params.id;
    const request = await Follow.findOne({ follower: followerId, following: req.user._id, status: 'pending' });
    if (!request) {
      res.status(404).json({ success: false, data: null, message: 'Follow request not found' });
      return;
    }
    await request.deleteOne();
    res.json({ success: true, data: null, message: 'Follow request rejected' });
  } catch (err) {
    next(err);
  }
};

// ── GET /api/users/:id/follow-requests (owner only) ─────────────────────
export const getFollowRequests: AuthedHandler<Record<string, unknown>, { id: string }, FollowRequestsData> = async (
  req,
  res,
  next,
) => {
  try {
    if (String(req.params.id) !== String(req.user._id)) {
      res.status(403).json({ success: false, data: null, message: 'Only the profile owner can view follow requests' });
      return;
    }
    const { page, limit, skip } = parsePagination(req);
    const [rows, total] = await Promise.all([
      Follow.find({ following: req.user._id, status: 'pending' })
        .sort({ createdAt: -1 })
        .skip(skip)
        .limit(limit)
        .populate('follower', 'name username avatarUrl'),
      Follow.countDocuments({ following: req.user._id, status: 'pending' }),
    ]);
    res.json({
      success: true,
      data: {
        requests: rows.map((r) => ({
          id: String(r._id),
          follower: r.follower instanceof Types.ObjectId ? null : r.follower.toPublicJSON(),
          createdAt: r.createdAt,
        })),
        page,
        limit,
        total,
      },
      message: 'Follow requests retrieved',
    });
  } catch (err) {
    next(err);
  }
};

// ── GET /api/users/:id/followers ────────────────────────────────────────
export const getFollowers: AuthedHandler<
  Record<string, unknown>,
  { id: string },
  UsersListData | { user: LimitedUserJSON }
> = async (req, res, next) => {
  try {
    const target = await User.findById(req.params.id);
    if (!target) {
      res.status(404).json({ success: false, data: null, message: 'User not found' });
      return;
    }
    const isSelf = String(target._id) === String(req.user._id);
    if (!isSelf && !(await canViewFullProfile(req.user._id, target))) {
      res
        .status(403)
        .json({ success: false, data: { user: limitedProfile(target) }, message: 'This profile is private' });
      return;
    }
    const { page, limit, skip } = parsePagination(req);
    const [rows, total] = await Promise.all([
      Follow.find({ following: target._id, status: 'accepted' })
        .sort({ createdAt: -1 })
        .skip(skip)
        .limit(limit)
        .populate('follower', 'name username avatarUrl bio followersCount followingCount isPrivate'),
      Follow.countDocuments({ following: target._id, status: 'accepted' }),
    ]);
    const users: PublicUserJSON[] = [];
    for (const r of rows) {
      if (!(r.follower instanceof Types.ObjectId)) users.push(r.follower.toPublicJSON());
    }
    res.json({
      success: true,
      data: { users, page, limit, total },
      message: 'Followers retrieved',
    });
  } catch (err) {
    if (err instanceof Error && err.name === 'CastError') {
      res.status(404).json({ success: false, data: null, message: 'User not found' });
      return;
    }
    next(err);
  }
};

// ── GET /api/users/:id/following ────────────────────────────────────────
export const getFollowing: AuthedHandler<
  Record<string, unknown>,
  { id: string },
  UsersListData | { user: LimitedUserJSON }
> = async (req, res, next) => {
  try {
    const target = await User.findById(req.params.id);
    if (!target) {
      res.status(404).json({ success: false, data: null, message: 'User not found' });
      return;
    }
    const isSelf = String(target._id) === String(req.user._id);
    if (!isSelf && !(await canViewFullProfile(req.user._id, target))) {
      res
        .status(403)
        .json({ success: false, data: { user: limitedProfile(target) }, message: 'This profile is private' });
      return;
    }
    const { page, limit, skip } = parsePagination(req);
    const [rows, total] = await Promise.all([
      Follow.find({ follower: target._id, status: 'accepted' })
        .sort({ createdAt: -1 })
        .skip(skip)
        .limit(limit)
        .populate('following', 'name username avatarUrl bio followersCount followingCount isPrivate'),
      Follow.countDocuments({ follower: target._id, status: 'accepted' }),
    ]);
    const users: PublicUserJSON[] = [];
    for (const r of rows) {
      if (!(r.following instanceof Types.ObjectId)) users.push(r.following.toPublicJSON());
    }
    res.json({
      success: true,
      data: { users, page, limit, total },
      message: 'Following retrieved',
    });
  } catch (err) {
    if (err instanceof Error && err.name === 'CastError') {
      res.status(404).json({ success: false, data: null, message: 'User not found' });
      return;
    }
    next(err);
  }
};

// ── GET /api/users/search?q= ────────────────────────────────────────────
export const searchUsers: AuthedHandler<Record<string, unknown>, Record<string, string>, UsersListData> = async (
  req,
  res,
  next,
) => {
  try {
    const q = String(req.query.q ?? '').trim();
    if (!q) {
      res.status(400).json({ success: false, data: null, message: 'Query parameter q is required' });
      return;
    }
    const { page, limit, skip } = parsePagination(req);
    const regex = new RegExp(q.replace(/[.*+?^${}()|[\]\\]/g, '\\$&'), 'i');

    // Only verified users appear in search.
    const candidates = await User.find({
      isEmailVerified: true,
      $or: [{ username: regex }, { name: regex }],
    })
      .sort({ followersCount: -1 })
      .limit(100);

    // Private users are hidden from strangers (non-followers).
    const visible: IUserDocument[] = [];
    for (const u of candidates) {
      if (String(u._id) === String(req.user._id)) continue;
      if (u.isPrivate && !(await canViewFullProfile(req.user._id, u))) continue;
      visible.push(u);
    }
    const total = visible.length;
    const users = visible.slice(skip, skip + limit).map((u) => u.toPublicJSON());
    res.json({ success: true, data: { users, page, limit, total }, message: 'Search results' });
  } catch (err) {
    next(err);
  }
};

// ── GET /api/users/suggestions ──────────────────────────────────────────
export const getSuggestions: AuthedHandler<Record<string, unknown>, Record<string, string>, SuggestionsData> = async (
  req,
  res,
  next,
) => {
  try {
    const limit = Math.min(50, Math.max(1, parseQueryInt(req.query.limit, 10) || 10));
    const following = await Follow.find({ follower: req.user._id, status: 'accepted' }).select('following');
    const followingIds = new Set(following.map((f) => String(f.following)));
    followingIds.add(String(req.user._id));

    const myFollowers = await Follow.find({ following: req.user._id, status: 'accepted' }).select('follower');
    const myFollowerIds = new Set(myFollowers.map((f) => String(f.follower)));

    const candidates = await User.find({
      _id: { $nin: [...followingIds].map((id) => new mongoose.Types.ObjectId(id)) },
      isEmailVerified: true,
    }).limit(100);

    const scored: Array<{ user: IUserDocument; mutualFollowersCount: number }> = [];
    for (const u of candidates) {
      // Same rule as search: private users are hidden from strangers
      // (non-followers). Accepted followers are already excluded above
      // via followingIds, so this only removes private strangers.
      if (u.isPrivate && !(await canViewFullProfile(req.user._id, u))) continue;
      const theirFollowers = await Follow.find({ following: u._id, status: 'accepted' }).select('follower');
      const mutual = theirFollowers.filter((f) => myFollowerIds.has(String(f.follower))).length;
      scored.push({ user: u, mutualFollowersCount: mutual });
    }
    scored.sort(
      (a, b) => b.mutualFollowersCount - a.mutualFollowersCount || b.user.followersCount - a.user.followersCount,
    );

    res.json({
      success: true,
      data: {
        users: scored.slice(0, limit).map(({ user, mutualFollowersCount }) => ({
          ...user.toPublicJSON(),
          mutualFollowersCount,
        })),
      },
      message: 'Suggestions retrieved',
    });
  } catch (err) {
    next(err);
  }
};

// ── PATCH /api/users/me/settings/privacy ────────────────────────────────
export const updatePrivacy: AuthedHandler<{ isPrivate: boolean }, Record<string, string>, SettingsData> = async (
  req,
  res,
  next,
) => {
  try {
    req.user.isPrivate = req.body.isPrivate;
    await req.user.save();
    res.json({
      success: true,
      data: { settings: { isPrivate: req.user.isPrivate } },
      message: 'Privacy settings updated',
    });
  } catch (err) {
    next(err);
  }
};

// ── GET /api/users/me/settings ──────────────────────────────────────────
export const getSettings: AuthedHandler<Record<string, unknown>, Record<string, string>, SettingsData> = (
  req,
  res,
) => {
  res.json({
    success: true,
    data: {
      settings: {
        isPrivate: req.user.isPrivate,
        isEmailVerified: req.user.isEmailVerified,
        email: req.user.email,
        username: req.user.username,
        provider: req.user.provider,
      },
    },
    message: 'Settings retrieved',
  });
};
