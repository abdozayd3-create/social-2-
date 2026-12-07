import { Types } from 'mongoose';
import type { Request } from 'express';
import { Post, serializePost, type IPostDocument, type PostJSON } from '../models/Post';
import { Comment } from '../models/Comment';
import { User, type IUserDocument } from '../models/User';
import { Follow } from '../models/Follow';
import type { AuthedHandler, Pagination } from '../types';

export interface PostsListData {
  posts: PostJSON[];
  page: number;
  limit: number;
  total: number;
}

export interface PostData {
  post: PostJSON;
}

const AUTHOR_FIELDS = 'name username avatarUrl';

function parseQueryInt(value: unknown, fallback: number): number {
  if (typeof value === 'string') {
    const parsed = parseInt(value, 10);
    return Number.isNaN(parsed) ? fallback : parsed;
  }
  return fallback;
}

export function parsePagination(req: Request): Pagination {
  const page = Math.max(1, parseQueryInt(req.query.page, 1) || 1);
  const limit = Math.min(50, Math.max(1, parseQueryInt(req.query.limit, 10) || 10));
  return { page, limit, skip: (page - 1) * limit };
}

/** Same privacy rule as the User module: public, self, or accepted follower. */
export async function canViewPost(requesterId: Types.ObjectId | string, post: IPostDocument): Promise<boolean> {
  const authorId = post.author instanceof Types.ObjectId ? post.author : post.author._id;
  if (String(authorId) === String(requesterId)) return true;
  const author = await User.findById(authorId).select('isPrivate');
  if (!author || !author.isPrivate) return true;
  const follow = await Follow.findOne({ follower: requesterId, following: authorId, status: 'accepted' });
  return Boolean(follow);
}

function isOwner(req: { user: IUserDocument }, post: IPostDocument): boolean {
  const authorId = post.author instanceof Types.ObjectId ? post.author : post.author._id;
  return String(authorId) === String(req.user._id);
}

function toPostJSON(post: IPostDocument): PostJSON {
  return serializePost(post);
}

interface CreatePostBody {
  content: string;
  imageUrl?: string;
}

// ── POST /api/posts ──────────────────────────────────────────────────────
// Authenticated users can create a new post.
export const createPost: AuthedHandler<CreatePostBody, Record<string, string>, PostData> = async (req, res, next) => {
  try {
    const post = await Post.create({
      author: req.user._id,
      content: req.body.content,
      imageUrl: req.body.imageUrl ?? '',
    });
    await post.populate('author', AUTHOR_FIELDS);
    res.status(201).json({ success: true, data: { post: toPostJSON(post) }, message: 'Post created' });
  } catch (err) {
    next(err);
  }
};

// ── GET /api/posts ───────────────────────────────────────────────────────
// All posts created by the logged-in user (newest first, paginated).
export const getMyPosts: AuthedHandler<Record<string, unknown>, Record<string, string>, PostsListData> = async (
  req,
  res,
  next,
) => {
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
    res.json({
      success: true,
      data: { posts: rows.map(toPostJSON), page, limit, total },
      message: 'Posts retrieved',
    });
  } catch (err) {
    next(err);
  }
};

// ── GET /api/posts/user/:userId (extra) ──────────────────────────────────
// Public feed of one user — respects the private-profile rule.
export const getPostsByUser: AuthedHandler<Record<string, unknown>, { userId: string }, PostsListData> = async (
  req,
  res,
  next,
) => {
  try {
    const target = await User.findById(req.params.userId);
    if (!target) {
      res.status(404).json({ success: false, data: null, message: 'User not found' });
      return;
    }
    if (String(target._id) !== String(req.user._id) && target.isPrivate) {
      const follow = await Follow.findOne({ follower: req.user._id, following: target._id, status: 'accepted' });
      if (!follow) {
        res.status(403).json({ success: false, data: null, message: 'This profile is private' });
        return;
      }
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
    res.json({
      success: true,
      data: { posts: rows.map(toPostJSON), page, limit, total },
      message: 'Posts retrieved',
    });
  } catch (err) {
    if (err instanceof Error && err.name === 'CastError') {
      res.status(404).json({ success: false, data: null, message: 'User not found' });
      return;
    }
    next(err);
  }
};

// ── GET /api/posts/:id ───────────────────────────────────────────────────
export const getPostById: AuthedHandler<Record<string, unknown>, { id: string }, PostData> = async (
  req,
  res,
  next,
) => {
  try {
    const post = await Post.findById(req.params.id).populate('author', AUTHOR_FIELDS);
    if (!post) {
      res.status(404).json({ success: false, data: null, message: 'Post not found' });
      return;
    }
    if (!(await canViewPost(req.user._id, post))) {
      res.status(403).json({ success: false, data: null, message: 'This post belongs to a private profile' });
      return;
    }
    res.json({ success: true, data: { post: toPostJSON(post) }, message: 'Post retrieved' });
  } catch (err) {
    if (err instanceof Error && err.name === 'CastError') {
      res.status(404).json({ success: false, data: null, message: 'Post not found' });
      return;
    }
    next(err);
  }
};

interface UpdatePostBody {
  content?: string;
  imageUrl?: string;
}

// ── PATCH / PUT /api/posts/:id ───────────────────────────────────────────
// Only the post owner can update their post.
export const updatePost: AuthedHandler<UpdatePostBody, { id: string }, PostData> = async (req, res, next) => {
  try {
    const post = await Post.findById(req.params.id);
    if (!post) {
      res.status(404).json({ success: false, data: null, message: 'Post not found' });
      return;
    }
    if (!isOwner(req, post)) {
      res.status(403).json({ success: false, data: null, message: 'Only the post owner can update this post' });
      return;
    }
    if (req.body.content !== undefined) post.content = req.body.content;
    if (req.body.imageUrl !== undefined) post.imageUrl = req.body.imageUrl;
    await post.save();
    await post.populate('author', AUTHOR_FIELDS);
    res.json({ success: true, data: { post: toPostJSON(post) }, message: 'Post updated' });
  } catch (err) {
    if (err instanceof Error && err.name === 'CastError') {
      res.status(404).json({ success: false, data: null, message: 'Post not found' });
      return;
    }
    next(err);
  }
};

// ── DELETE /api/posts/:id ────────────────────────────────────────────────
// Only the post owner can delete their post. Its comments go with it.
export const deletePost: AuthedHandler<Record<string, unknown>, { id: string }, null> = async (req, res, next) => {
  try {
    const post = await Post.findById(req.params.id);
    if (!post) {
      res.status(404).json({ success: false, data: null, message: 'Post not found' });
      return;
    }
    if (!isOwner(req, post)) {
      res.status(403).json({ success: false, data: null, message: 'Only the post owner can delete this post' });
      return;
    }
    await Comment.deleteMany({ post: post._id });
    await post.deleteOne();
    res.json({ success: true, data: null, message: 'Post deleted' });
  } catch (err) {
    if (err instanceof Error && err.name === 'CastError') {
      res.status(404).json({ success: false, data: null, message: 'Post not found' });
      return;
    }
    next(err);
  }
};
