const mongoose = require('mongoose');
const User = require('../models/User');
const Follow = require('../models/Follow');

function parsePagination(req) {
  const page = Math.max(1, parseInt(req.query.page, 10) || 1);
  const limit = Math.min(50, Math.max(1, parseInt(req.query.limit, 10) || 10));
  return { page, limit, skip: (page - 1) * limit };
}

function limitedProfile(user) {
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
async function canViewFullProfile(requesterId, target) {
  if (!target.isPrivate) return true;
  if (String(target._id) === String(requesterId)) return true;
  const follow = await Follow.findOne({ follower: requesterId, following: target._id, status: 'accepted' });
  return !!follow;
}

async function getFollowStatus(requesterId, targetId) {
  const f = await Follow.findOne({ follower: requesterId, following: targetId });
  return f ? f.status : null;
}

// ── GET /api/users/me ───────────────────────────────────────────────────
async function getMe(req, res) {
  return res.json({ success: true, data: { user: req.user.toPrivateJSON() }, message: 'Profile retrieved' });
}

// ── PATCH /api/users/me ─────────────────────────────────────────────────
async function updateMe(req, res, next) {
  try {
    const { name, bio, avatarUrl, website } = req.body;
    if (name !== undefined) req.user.name = name;
    if (bio !== undefined) req.user.bio = bio;
    if (avatarUrl !== undefined) req.user.avatarUrl = avatarUrl;
    if (website !== undefined) req.user.website = website;
    await req.user.save();
    return res.json({ success: true, data: { user: req.user.toPrivateJSON() }, message: 'Profile updated' });
  } catch (err) {
    return next(err);
  }
}

// ── GET /api/users/:id ──────────────────────────────────────────────────
async function getUserById(req, res, next) {
  try {
    const target = await User.findById(req.params.id);
    if (!target) return res.status(404).json({ success: false, message: 'User not found' });

    const isSelf = String(target._id) === String(req.user._id);
    if (!isSelf && !(await canViewFullProfile(req.user._id, target))) {
      return res.status(403).json({
        success: false,
        data: { user: limitedProfile(target) },
        message: 'This profile is private',
      });
    }
    const data = isSelf ? target.toPrivateJSON() : target.toPublicJSON();
    data.isFollowing = isSelf ? false : !!(await getFollowStatus(req.user._id, target._id));
    data.followStatus = isSelf ? null : await getFollowStatus(req.user._id, target._id);
    return res.json({ success: true, data: { user: data }, message: 'Profile retrieved' });
  } catch (err) {
    if (err.name === 'CastError') return res.status(404).json({ success: false, message: 'User not found' });
    return next(err);
  }
}

// ── POST /api/users/:id/follow ──────────────────────────────────────────
async function followUser(req, res, next) {
  try {
    const targetId = req.params.id;
    if (String(targetId) === String(req.user._id)) {
      return res.status(400).json({ success: false, message: 'You cannot follow yourself' });
    }
    const target = await User.findById(targetId);
    if (!target) return res.status(404).json({ success: false, message: 'User not found' });

    const existing = await Follow.findOne({ follower: req.user._id, following: targetId });
    if (existing) {
      // Idempotent: following again returns the current status.
      return res.json({ success: true, data: { status: existing.status }, message: `Already ${existing.status}` });
    }

    const status = target.isPrivate ? 'pending' : 'accepted';
    await Follow.create({ follower: req.user._id, following: targetId, status });

    if (status === 'accepted') {
      await User.updateOne({ _id: req.user._id }, { $inc: { followingCount: 1 } });
      await User.updateOne({ _id: targetId }, { $inc: { followersCount: 1 } });
    }
    return res.status(201).json({
      success: true,
      data: { status },
      message: status === 'pending' ? 'Follow request sent' : 'Followed successfully',
    });
  } catch (err) {
    if (err.name === 'CastError') return res.status(404).json({ success: false, message: 'User not found' });
    if (err.code === 11000) return res.json({ success: true, data: { status: 'accepted' }, message: 'Already following' });
    return next(err);
  }
}

// ── DELETE /api/users/:id/follow ────────────────────────────────────────
async function unfollowUser(req, res, next) {
  try {
    const targetId = req.params.id;
    const existing = await Follow.findOne({ follower: req.user._id, following: targetId });
    if (!existing) return res.status(404).json({ success: false, message: 'You are not following this user' });

    if (existing.status === 'accepted') {
      await User.updateOne({ _id: req.user._id }, { $inc: { followingCount: -1 } });
      await User.updateOne({ _id: targetId }, { $inc: { followersCount: -1 } });
      // Guard against negative counts (e.g. after manual edits).
      await User.updateMany({ _id: { $in: [req.user._id, targetId] }, followersCount: { $lt: 0 } }, { $set: { followersCount: 0 } });
      await User.updateMany({ _id: { $in: [req.user._id, targetId] }, followingCount: { $lt: 0 } }, { $set: { followingCount: 0 } });
    }
    await existing.deleteOne();
    return res.json({ success: true, data: null, message: 'Unfollowed successfully' });
  } catch (err) {
    if (err.name === 'CastError') return res.status(404).json({ success: false, message: 'User not found' });
    return next(err);
  }
}

// ── POST /api/users/:id/follow/accept ─── :id = the follower ───────────
async function acceptFollow(req, res, next) {
  try {
    const followerId = req.params.id;
    const request = await Follow.findOne({ follower: followerId, following: req.user._id, status: 'pending' });
    if (!request) return res.status(404).json({ success: false, message: 'Follow request not found' });

    request.status = 'accepted';
    await request.save();
    await User.updateOne({ _id: followerId }, { $inc: { followingCount: 1 } });
    await User.updateOne({ _id: req.user._id }, { $inc: { followersCount: 1 } });
    return res.json({ success: true, data: { status: 'accepted' }, message: 'Follow request accepted' });
  } catch (err) {
    return next(err);
  }
}

// ── POST /api/users/:id/follow/reject ───────────────────────────────────
async function rejectFollow(req, res, next) {
  try {
    const followerId = req.params.id;
    const request = await Follow.findOne({ follower: followerId, following: req.user._id, status: 'pending' });
    if (!request) return res.status(404).json({ success: false, message: 'Follow request not found' });
    await request.deleteOne();
    return res.json({ success: true, data: null, message: 'Follow request rejected' });
  } catch (err) {
    return next(err);
  }
}

// ── GET /api/users/:id/follow-requests (owner only) ─────────────────────
async function getFollowRequests(req, res, next) {
  try {
    if (String(req.params.id) !== String(req.user._id)) {
      return res.status(403).json({ success: false, message: 'Only the profile owner can view follow requests' });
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
    return res.json({
      success: true,
      data: {
        requests: rows.map((r) => ({
          id: String(r._id),
          follower: r.follower ? r.follower.toPublicJSON() : null,
          createdAt: r.createdAt,
        })),
        page,
        limit,
        total,
      },
      message: 'Follow requests retrieved',
    });
  } catch (err) {
    return next(err);
  }
}

// ── GET /api/users/:id/followers ────────────────────────────────────────
async function getFollowers(req, res, next) {
  try {
    const target = await User.findById(req.params.id);
    if (!target) return res.status(404).json({ success: false, message: 'User not found' });
    const isSelf = String(target._id) === String(req.user._id);
    if (!isSelf && !(await canViewFullProfile(req.user._id, target))) {
      return res.status(403).json({ success: false, data: { user: limitedProfile(target) }, message: 'This profile is private' });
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
    return res.json({
      success: true,
      data: { users: rows.map((r) => (r.follower ? r.follower.toPublicJSON() : null)).filter(Boolean), page, limit, total },
      message: 'Followers retrieved',
    });
  } catch (err) {
    if (err.name === 'CastError') return res.status(404).json({ success: false, message: 'User not found' });
    return next(err);
  }
}

// ── GET /api/users/:id/following ────────────────────────────────────────
async function getFollowing(req, res, next) {
  try {
    const target = await User.findById(req.params.id);
    if (!target) return res.status(404).json({ success: false, message: 'User not found' });
    const isSelf = String(target._id) === String(req.user._id);
    if (!isSelf && !(await canViewFullProfile(req.user._id, target))) {
      return res.status(403).json({ success: false, data: { user: limitedProfile(target) }, message: 'This profile is private' });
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
    return res.json({
      success: true,
      data: { users: rows.map((r) => (r.following ? r.following.toPublicJSON() : null)).filter(Boolean), page, limit, total },
      message: 'Following retrieved',
    });
  } catch (err) {
    if (err.name === 'CastError') return res.status(404).json({ success: false, message: 'User not found' });
    return next(err);
  }
}

// ── GET /api/users/search?q= ────────────────────────────────────────────
async function searchUsers(req, res, next) {
  try {
    const q = String(req.query.q || '').trim();
    if (!q) return res.status(400).json({ success: false, message: 'Query parameter q is required' });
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
    const visible = [];
    for (const u of candidates) {
      if (String(u._id) === String(req.user._id)) continue;
      if (u.isPrivate && !(await canViewFullProfile(req.user._id, u))) continue;
      visible.push(u);
    }
    const total = visible.length;
    const users = visible.slice(skip, skip + limit).map((u) => u.toPublicJSON());
    return res.json({ success: true, data: { users, page, limit, total }, message: 'Search results' });
  } catch (err) {
    return next(err);
  }
}

// ── GET /api/users/suggestions ──────────────────────────────────────────
async function getSuggestions(req, res, next) {
  try {
    const limit = Math.min(50, Math.max(1, parseInt(req.query.limit, 10) || 10));
    const following = await Follow.find({ follower: req.user._id, status: 'accepted' }).select('following');
    const followingIds = new Set(following.map((f) => String(f.following)));
    followingIds.add(String(req.user._id));

    const myFollowers = await Follow.find({ following: req.user._id, status: 'accepted' }).select('follower');
    const myFollowerIds = new Set(myFollowers.map((f) => String(f.follower)));

    const candidates = await User.find({
      _id: { $nin: [...followingIds].map((id) => new mongoose.Types.ObjectId(id)) },
      isEmailVerified: true,
    }).limit(100);

    const scored = [];
    for (const u of candidates) {
      // Same rule as search: private users are hidden from strangers
      // (non-followers). Accepted followers are already excluded above
      // via followingIds, so this only removes private strangers.
      if (u.isPrivate && !(await canViewFullProfile(req.user._id, u))) continue;
      const theirFollowers = await Follow.find({ following: u._id, status: 'accepted' }).select('follower');
      const mutual = theirFollowers.filter((f) => myFollowerIds.has(String(f.follower))).length;
      scored.push({ user: u, mutualFollowersCount: mutual });
    }
    scored.sort((a, b) => b.mutualFollowersCount - a.mutualFollowersCount || b.user.followersCount - a.user.followersCount);

    return res.json({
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
    return next(err);
  }
}

// ── PATCH /api/users/me/settings/privacy ────────────────────────────────
async function updatePrivacy(req, res, next) {
  try {
    req.user.isPrivate = req.body.isPrivate;
    await req.user.save();
    return res.json({
      success: true,
      data: { settings: { isPrivate: req.user.isPrivate } },
      message: 'Privacy settings updated',
    });
  } catch (err) {
    return next(err);
  }
}

// ── GET /api/users/me/settings ──────────────────────────────────────────
async function getSettings(req, res) {
  return res.json({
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
}

module.exports = {
  getMe,
  updateMe,
  getUserById,
  followUser,
  unfollowUser,
  acceptFollow,
  rejectFollow,
  getFollowRequests,
  getFollowers,
  getFollowing,
  searchUsers,
  getSuggestions,
  updatePrivacy,
  getSettings,
};
