import { Types } from 'mongoose';
import { Post, type IPostDocument } from '../models/Post';
import { Comment, serializeComment, type CommentJSON, type ICommentDocument } from '../models/Comment';
import { canViewPost, parsePagination } from './postController';
import type { AuthedHandler } from '../types';
import type { IUserDocument } from '../models/User';

export interface CommentsListData {
  comments: CommentJSON[];
  page: number;
  limit: number;
  total: number;
}

export interface CommentData {
  comment: CommentJSON;
}

const AUTHOR_FIELDS = 'name username avatarUrl';

function toCommentJSON(comment: ICommentDocument): CommentJSON {
  return serializeComment(comment);
}

function isCommentOwner(req: { user: IUserDocument }, comment: ICommentDocument): boolean {
  const authorId = comment.author instanceof Types.ObjectId ? comment.author : comment.author._id;
  return String(authorId) === String(req.user._id);
}

async function isPostOwner(req: { user: IUserDocument }, comment: ICommentDocument): Promise<boolean> {
  const postId = comment.post instanceof Types.ObjectId ? comment.post : comment.post._id;
  const post = await Post.findById(postId).select('author');
  if (!post) return false;
  const authorId = post.author instanceof Types.ObjectId ? post.author : post.author._id;
  return String(authorId) === String(req.user._id);
}

type LoadVisiblePostResult =
  | { post: IPostDocument; error?: undefined }
  | { post?: undefined; error: { status: number; message: string } };

// Loads the post for a comment creation, 404 if missing, 403 if private to the requester.
async function loadVisiblePost(req: { user: IUserDocument }, postId: string): Promise<LoadVisiblePostResult> {
  const post = await Post.findById(postId).populate('author', AUTHOR_FIELDS);
  if (!post) return { error: { status: 404, message: 'Post not found' } };
  if (!(await canViewPost(req.user._id, post))) {
    return { error: { status: 403, message: 'This post belongs to a private profile' } };
  }
  return { post };
}

interface CreateCommentBody {
  postId?: string;
  content: string;
}

// ── POST /api/posts/:postId/comments  (and POST /api/comments with { postId }) ──
// Authenticated users can add a comment to a specific post.
export const createComment: AuthedHandler<CreateCommentBody, { postId?: string }, CommentData> = async (
  req,
  res,
  next,
) => {
  try {
    const postId = req.params.postId ?? req.body.postId;
    if (!postId) {
      res.status(400).json({ success: false, data: null, message: 'postId is required' });
      return;
    }
    const { post, error } = await loadVisiblePost(req, postId);
    if (error) {
      res.status(error.status).json({ success: false, data: null, message: error.message });
      return;
    }

    const comment = await Comment.create({
      post: post._id,
      author: req.user._id,
      content: req.body.content,
    });
    await Post.updateOne({ _id: post._id }, { $inc: { commentsCount: 1 } });
    await comment.populate('author', AUTHOR_FIELDS);
    res.status(201).json({ success: true, data: { comment: toCommentJSON(comment) }, message: 'Comment created' });
  } catch (err) {
    if (err instanceof Error && err.name === 'CastError') {
      res.status(404).json({ success: false, data: null, message: 'Post not found' });
      return;
    }
    next(err);
  }
};

// ── GET /api/posts/:postId/comments ──────────────────────────────────────
// All comments belonging to a specific post (oldest first, paginated).
export const getPostComments: AuthedHandler<Record<string, unknown>, { postId: string }, CommentsListData> = async (
  req,
  res,
  next,
) => {
  try {
    const { post, error } = await loadVisiblePost(req, req.params.postId);
    if (error) {
      res.status(error.status).json({ success: false, data: null, message: error.message });
      return;
    }

    const { page, limit, skip } = parsePagination(req);
    const [rows, total] = await Promise.all([
      Comment.find({ post: post._id })
        .sort({ createdAt: 1 })
        .skip(skip)
        .limit(limit)
        .populate('author', AUTHOR_FIELDS),
      Comment.countDocuments({ post: post._id }),
    ]);
    res.json({
      success: true,
      data: { comments: rows.map(toCommentJSON), page, limit, total },
      message: 'Comments retrieved',
    });
  } catch (err) {
    if (err instanceof Error && err.name === 'CastError') {
      res.status(404).json({ success: false, data: null, message: 'Post not found' });
      return;
    }
    next(err);
  }
};

// ── GET /api/comments/:id ────────────────────────────────────────────────
export const getCommentById: AuthedHandler<Record<string, unknown>, { id: string }, CommentData> = async (
  req,
  res,
  next,
) => {
  try {
    const comment = await Comment.findById(req.params.id).populate('author', AUTHOR_FIELDS).populate('post', 'author');
    if (!comment) {
      res.status(404).json({ success: false, data: null, message: 'Comment not found' });
      return;
    }
    // A comment inherits its post's visibility (private author -> followers only).
    const postId = comment.post instanceof Types.ObjectId ? comment.post : comment.post._id;
    const post = await Post.findById(postId).populate('author', AUTHOR_FIELDS);
    if (post && !(await canViewPost(req.user._id, post))) {
      res.status(403).json({ success: false, data: null, message: 'This comment belongs to a private profile' });
      return;
    }
    res.json({ success: true, data: { comment: toCommentJSON(comment) }, message: 'Comment retrieved' });
  } catch (err) {
    if (err instanceof Error && err.name === 'CastError') {
      res.status(404).json({ success: false, data: null, message: 'Comment not found' });
      return;
    }
    next(err);
  }
};

interface UpdateCommentBody {
  content?: string;
}

// ── PATCH / PUT /api/comments/:id ────────────────────────────────────────
// Only the comment owner can update their comment.
export const updateComment: AuthedHandler<UpdateCommentBody, { id: string }, CommentData> = async (
  req,
  res,
  next,
) => {
  try {
    const comment = await Comment.findById(req.params.id);
    if (!comment) {
      res.status(404).json({ success: false, data: null, message: 'Comment not found' });
      return;
    }
    if (!isCommentOwner(req, comment)) {
      res.status(403).json({ success: false, data: null, message: 'Only the comment owner can update this comment' });
      return;
    }
    if (req.body.content !== undefined) comment.content = req.body.content;
    await comment.save();
    await comment.populate('author', AUTHOR_FIELDS);
    res.json({ success: true, data: { comment: toCommentJSON(comment) }, message: 'Comment updated' });
  } catch (err) {
    if (err instanceof Error && err.name === 'CastError') {
      res.status(404).json({ success: false, data: null, message: 'Comment not found' });
      return;
    }
    next(err);
  }
};

// ── DELETE /api/comments/:id ─────────────────────────────────────────────
// Only the comment owner OR the post owner can delete the comment.
export const deleteComment: AuthedHandler<Record<string, unknown>, { id: string }, null> = async (
  req,
  res,
  next,
) => {
  try {
    const comment = await Comment.findById(req.params.id);
    if (!comment) {
      res.status(404).json({ success: false, data: null, message: 'Comment not found' });
      return;
    }
    const allowed = isCommentOwner(req, comment) || (await isPostOwner(req, comment));
    if (!allowed) {
      res
        .status(403)
        .json({ success: false, data: null, message: 'Only the comment owner or the post owner can delete this comment' });
      return;
    }
    const postId = comment.post instanceof Types.ObjectId ? comment.post : comment.post._id;
    await comment.deleteOne();
    await Post.updateOne({ _id: postId }, { $inc: { commentsCount: -1 } });
    await Post.updateOne({ _id: postId, commentsCount: { $lt: 0 } }, { $set: { commentsCount: 0 } });
    res.json({ success: true, data: null, message: 'Comment deleted' });
  } catch (err) {
    if (err instanceof Error && err.name === 'CastError') {
      res.status(404).json({ success: false, data: null, message: 'Comment not found' });
      return;
    }
    next(err);
  }
};
