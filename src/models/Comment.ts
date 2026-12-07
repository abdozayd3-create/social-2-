import mongoose, { type HydratedDocument, type Model, Schema, Types } from 'mongoose';
import type { IPostDocument } from './Post';
import type { IUserDocument } from './User';
import type { AuthorJSON } from './Post';

export interface CommentJSON {
  id: string;
  /** Populated post id when populated, otherwise the raw ObjectId. */
  post: string | Types.ObjectId;
  /** Populated author object when populated, otherwise the raw ObjectId. */
  author: AuthorJSON | Types.ObjectId;
  content: string;
  createdAt: Date;
  updatedAt: Date;
}

export interface IComment {
  post: Types.ObjectId | IPostDocument;
  author: Types.ObjectId | IUserDocument;
  content: string;
  createdAt: Date;
  updatedAt: Date;
}

export interface ICommentMethods {
  toJSON(): CommentJSON;
}

export type ICommentDocument = HydratedDocument<IComment, ICommentMethods>;
export type CommentModel = Model<IComment, Record<string, never>, ICommentMethods>;

const commentSchema = new Schema<IComment, CommentModel, ICommentMethods>(
  {
    post: { type: Schema.Types.ObjectId, ref: 'Post', required: true, index: true },
    author: { type: Schema.Types.ObjectId, ref: 'User', required: true, index: true },
    content: { type: String, required: true, trim: true, minlength: 1, maxlength: 1000 },
  },
  { timestamps: true },
);

// Oldest first is the natural order for a comment thread.
commentSchema.index({ post: 1, createdAt: 1 });

/**
 * Serialises a comment the way the API returns it. See `serializePost` in
 * models/Post.ts for why controllers call this instead of `comment.toJSON()`.
 */
export function serializeComment(comment: ICommentDocument): CommentJSON {
  const post = comment.post;
  const author = comment.author;
  return {
    id: String(comment._id),
    post: post instanceof Types.ObjectId ? post : String(post._id),
    author:
      author instanceof Types.ObjectId
        ? author
        : {
            id: String(author._id),
            name: author.name,
            username: author.username,
            avatarUrl: author.avatarUrl,
          },
    content: comment.content,
    createdAt: comment.createdAt,
    updatedAt: comment.updatedAt,
  };
}

commentSchema.method('toJSON', function (this: ICommentDocument): CommentJSON {
  return serializeComment(this);
});

export const Comment: CommentModel = mongoose.model<IComment, CommentModel>('Comment', commentSchema);
