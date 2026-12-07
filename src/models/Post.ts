import mongoose, { type HydratedDocument, type Model, Schema, Types } from 'mongoose';
import type { IUserDocument } from './User';

/** Serialised author, as embedded in post / comment JSON. */
export interface AuthorJSON {
  id: string;
  name: string;
  username: string;
  avatarUrl: string;
}

export interface PostJSON {
  id: string;
  /** Populated author object when populated, otherwise the raw ObjectId. */
  author: AuthorJSON | Types.ObjectId;
  content: string;
  imageUrl: string;
  commentsCount: number;
  likesCount: number;
  createdAt: Date;
  updatedAt: Date;
}

export interface IPost {
  author: Types.ObjectId | IUserDocument;
  content: string;
  imageUrl: string;
  commentsCount: number;
  likesCount: number;
  createdAt: Date;
  updatedAt: Date;
}

export interface IPostMethods {
  toJSON(): PostJSON;
}

export type IPostDocument = HydratedDocument<IPost, IPostMethods>;
export type PostModel = Model<IPost, Record<string, never>, IPostMethods>;

const postSchema = new Schema<IPost, PostModel, IPostMethods>(
  {
    author: { type: Schema.Types.ObjectId, ref: 'User', required: true, index: true },
    content: { type: String, required: true, trim: true, minlength: 1, maxlength: 2000 },
    imageUrl: { type: String, default: '' },
    commentsCount: { type: Number, default: 0, min: 0 },
    likesCount: { type: Number, default: 0, min: 0 },
  },
  { timestamps: true },
);

// Newest first is the default listing order.
postSchema.index({ author: 1, createdAt: -1 });

/**
 * Serialises a post the way the API returns it. Used by the controllers.
 * Note: Mongoose's own `Document.toJSON()` signature shadows a custom
 * `toJSON()` method in the *type* system, so controllers call this function
 * directly instead of `post.toJSON()`; the runtime `toJSON` override below
 * (same function) keeps `JSON.stringify(post)` behaving identically.
 */
export function serializePost(post: IPostDocument): PostJSON {
  const author = post.author;
  return {
    id: String(post._id),
    author:
      author instanceof Types.ObjectId
        ? author
        : {
            id: String(author._id),
            name: author.name,
            username: author.username,
            avatarUrl: author.avatarUrl,
          },
    content: post.content,
    imageUrl: post.imageUrl,
    commentsCount: post.commentsCount,
    likesCount: post.likesCount,
    createdAt: post.createdAt,
    updatedAt: post.updatedAt,
  };
}

postSchema.method('toJSON', function (this: IPostDocument): PostJSON {
  return serializePost(this);
});

export const Post: PostModel = mongoose.model<IPost, PostModel>('Post', postSchema);
