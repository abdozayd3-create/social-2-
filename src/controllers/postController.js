const Post = require('../models/Post');
const Comment = require('../models/Comment');
const User = require('../models/User');
const Follow = require('../models/Follow');

const AUTHOR_FIELDS = 'name username avatarUrl';

function parsePagination(req) {
  const page = Math.max(1, parseInt(req.query.page, 10) || 1);
  const limit = Math.min(50, Math.max(1, parseInt(req.query.limit, 10) || 10));
  return { page, limit, skip: (page - 1) * limit };
}

/** Same privacy rule as the User module: public, self, or accepted follower. */
async function canViewPost(requesterId, post) {
  const authorId = post.author && post.author._id ? post.author._id : post.author;
  if (String(authorId) === String(requesterId)) return true;
  const author = await User.findById(authorId).select('isPrivate');
  if (!author || !author.isPrivate) return true;
  const follow = await Follow.findOne({ follower: requesterId, following: authorId, status: 'accepted' });
  return !!follow;
}

function isOwner(req, post) {
  const authorId = post.author && post.author._id ? post.author._id : post.author;
  return String(authorId) === String(req.user._id);
}

function toPostJSON(post) {
  return typeof post.toJSON === 'function' ? post.toJSON() : post;
}

// Authenticated users can create a new post.
async function createPost(req, res, next) {
  try {
    const post = await Post.create({
      author: req.user._id,
      content: req.body.content,
      imageUrl: req.body.imageUrl || '',
    });
    await post.populate('author', AUTHOR_FIELDS);
    return res.status(201).json({ success: true, data: { post: toPostJSON(post) }, message: 'Post created' });
  } catch (err) {
    return next(err);
  }
}

// All posts created by the logged-in user (newest first, paginated).
async function getMyPosts(req, res, next) {
  try {
    const { page, limit, skip } = parsePagination(req);
    const [rows, total] = await Promise.all([
      Post.find({ author: req.user._id })
        .sort({ createdAt: -1 })
        .skip(skip)
        .limit(limit)
        .populate('author', AUTHOR_FIELDS),
      Post.countDocuments({ author: req.user._id }),
    ]);
    return res.json({
      success: true,
      data: { posts: rows.map(toPostJSON), page, limit, total },
      message: 'Posts retrieved',
    });
  } catch (err) {
    return next(err);
  }
}

// Public feed of one user — respects the private-profile rule.
async function getPostsByUser(req, res, next) {
  try {
    const target = await User.findById(req.params.userId);
    if (!target) return res.status(404).json({ success: false, message: 'User not found' });
    if (String(target._id) !== String(req.user._id) && target.isPrivate) {
      const follow = await Follow.findOne({ follower: req.user._id, following: target._id, status: 'accepted' });
      if (!follow) return res.status(403).json({ success: false, message: 'This profile is private' });
    }
    const { page, limit, skip } = parsePagination(req);
    const [rows, total] = await Promise.all([
      Post.find({ author: target._id })
        .sort({ createdAt: -1 })
        .skip(skip)
        .limit(limit)
        .populate('author', AUTHOR_FIELDS),
      Post.countDocuments({ author: target._id }),
    ]);
    return res.json({
      success: true,
      data: { posts: rows.map(toPostJSON), page, limit, total },
      message: 'Posts retrieved',
    });
  } catch (err) {
    if (err.name === 'CastError') return res.status(404).json({ success: false, message: 'User not found' });
    return next(err);
  }
}

async function getPostById(req, res, next) {
  try {
    const post = await Post.findById(req.params.id).populate('author', AUTHOR_FIELDS);
    if (!post) return res.status(404).json({ success: false, message: 'Post not found' });
    if (!(await canViewPost(req.user._id, post))) {
      return res.status(403).json({ success: false, message: 'This post belongs to a private profile' });
    }
    return res.json({ success: true, data: { post: toPostJSON(post) }, message: 'Post retrieved' });
  } catch (err) {
    if (err.name === 'CastError') return res.status(404).json({ success: false, message: 'Post not found' });
    return next(err);
  }
}

// Only the post owner can update their post.
async function updatePost(req, res, next) {
  try {
    const post = await Post.findById(req.params.id);
    if (!post) return res.status(404).json({ success: false, message: 'Post not found' });
    if (!isOwner(req, post)) {
      return res.status(403).json({ success: false, message: 'Only the post owner can update this post' });
    }
    if (req.body.content !== undefined) post.content = req.body.content;
    if (req.body.imageUrl !== undefined) post.imageUrl = req.body.imageUrl;
    await post.save();
    await post.populate('author', AUTHOR_FIELDS);
    return res.json({ success: true, data: { post: toPostJSON(post) }, message: 'Post updated' });
  } catch (err) {
    if (err.name === 'CastError') return res.status(404).json({ success: false, message: 'Post not found' });
    return next(err);
  }
}

// Only the post owner can delete their post. Its comments go with it.
async function deletePost(req, res, next) {
  try {
    const post = await Post.findById(req.params.id);
    if (!post) return res.status(404).json({ success: false, message: 'Post not found' });
    if (!isOwner(req, post)) {
      return res.status(403).json({ success: false, message: 'Only the post owner can delete this post' });
    }
    await Comment.deleteMany({ post: post._id });
    await post.deleteOne();
    return res.json({ success: true, data: null, message: 'Post deleted' });
  } catch (err) {
    if (err.name === 'CastError') return res.status(404).json({ success: false, message: 'Post not found' });
    return next(err);
  }
}

module.exports = {
  createPost,
  getMyPosts,
  getPostsByUser,
  getPostById,
  updatePost,
  deletePost,
  canViewPost,
  parsePagination,
};
