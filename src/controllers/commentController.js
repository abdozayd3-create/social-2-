const Post = require('../models/Post');
const Comment = require('../models/Comment');
const { canViewPost, parsePagination } = require('./postController');

const AUTHOR_FIELDS = 'name username avatarUrl';

function toCommentJSON(comment) {
  return typeof comment.toJSON === 'function' ? comment.toJSON() : comment;
}

function isCommentOwner(req, comment) {
  const authorId = comment.author && comment.author._id ? comment.author._id : comment.author;
  return String(authorId) === String(req.user._id);
}

async function isPostOwner(req, comment) {
  const postId = comment.post && comment.post._id ? comment.post._id : comment.post;
  const post = await Post.findById(postId).select('author');
  if (!post) return false;
  return String(post.author) === String(req.user._id);
}

// Loads the post for a comment creation, 404 if missing, 403 if private to the requester.
async function loadVisiblePost(req, postId) {
  const post = await Post.findById(postId).populate('author', AUTHOR_FIELDS);
  if (!post) return { error: { status: 404, message: 'Post not found' } };
  if (!(await canViewPost(req.user._id, post))) {
    return { error: { status: 403, message: 'This post belongs to a private profile' } };
  }
  return { post };
}

// Authenticated users can add a comment to a specific post.
async function createComment(req, res, next) {
  try {
    const postId = req.params.postId || req.body.postId;
    if (!postId) return res.status(400).json({ success: false, message: 'postId is required' });
    const { post, error } = await loadVisiblePost(req, postId);
    if (error) return res.status(error.status).json({ success: false, message: error.message });

    const comment = await Comment.create({
      post: post._id,
      author: req.user._id,
      content: req.body.content,
    });
    await Post.updateOne({ _id: post._id }, { $inc: { commentsCount: 1 } });
    await comment.populate('author', AUTHOR_FIELDS);
    return res.status(201).json({ success: true, data: { comment: toCommentJSON(comment) }, message: 'Comment created' });
  } catch (err) {
    if (err.name === 'CastError') return res.status(404).json({ success: false, message: 'Post not found' });
    return next(err);
  }
}

// All comments belonging to a specific post (oldest first, paginated).
async function getPostComments(req, res, next) {
  try {
    const { post, error } = await loadVisiblePost(req, req.params.postId);
    if (error) return res.status(error.status).json({ success: false, message: error.message });

    const { page, limit, skip } = parsePagination(req);
    const [rows, total] = await Promise.all([
      Comment.find({ post: post._id })
        .sort({ createdAt: 1 })
        .skip(skip)
        .limit(limit)
        .populate('author', AUTHOR_FIELDS),
      Comment.countDocuments({ post: post._id }),
    ]);
    return res.json({
      success: true,
      data: { comments: rows.map(toCommentJSON), page, limit, total },
      message: 'Comments retrieved',
    });
  } catch (err) {
    if (err.name === 'CastError') return res.status(404).json({ success: false, message: 'Post not found' });
    return next(err);
  }
}

async function getCommentById(req, res, next) {
  try {
    const comment = await Comment.findById(req.params.id).populate('author', AUTHOR_FIELDS).populate('post', 'author');
    if (!comment) return res.status(404).json({ success: false, message: 'Comment not found' });
    const post = await Post.findById(comment.post._id || comment.post).populate('author', AUTHOR_FIELDS);
    if (post && !(await canViewPost(req.user._id, post))) {
      return res.status(403).json({ success: false, message: 'This comment belongs to a private profile' });
    }
    return res.json({ success: true, data: { comment: toCommentJSON(comment) }, message: 'Comment retrieved' });
  } catch (err) {
    if (err.name === 'CastError') return res.status(404).json({ success: false, message: 'Comment not found' });
    return next(err);
  }
}

// Only the comment owner can update their comment.
async function updateComment(req, res, next) {
  try {
    const comment = await Comment.findById(req.params.id);
    if (!comment) return res.status(404).json({ success: false, message: 'Comment not found' });
    if (!isCommentOwner(req, comment)) {
      return res.status(403).json({ success: false, message: 'Only the comment owner can update this comment' });
    }
    if (req.body.content !== undefined) comment.content = req.body.content;
    await comment.save();
    await comment.populate('author', AUTHOR_FIELDS);
    return res.json({ success: true, data: { comment: toCommentJSON(comment) }, message: 'Comment updated' });
  } catch (err) {
    if (err.name === 'CastError') return res.status(404).json({ success: false, message: 'Comment not found' });
    return next(err);
  }
}

// Only the comment owner OR the post owner can delete the comment.
async function deleteComment(req, res, next) {
  try {
    const comment = await Comment.findById(req.params.id);
    if (!comment) return res.status(404).json({ success: false, message: 'Comment not found' });
    const allowed = isCommentOwner(req, comment) || (await isPostOwner(req, comment));
    if (!allowed) {
      return res
        .status(403)
        .json({ success: false, message: 'Only the comment owner or the post owner can delete this comment' });
    }
    const postId = comment.post && comment.post._id ? comment.post._id : comment.post;
    await comment.deleteOne();
    await Post.updateOne({ _id: postId }, { $inc: { commentsCount: -1 } });
    await Post.updateOne({ _id: postId, commentsCount: { $lt: 0 } }, { $set: { commentsCount: 0 } });
    return res.json({ success: true, data: null, message: 'Comment deleted' });
  } catch (err) {
    if (err.name === 'CastError') return res.status(404).json({ success: false, message: 'Comment not found' });
    return next(err);
  }
}

module.exports = { createComment, getPostComments, getCommentById, updateComment, deleteComment };
