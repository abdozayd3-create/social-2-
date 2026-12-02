const mongoose = require('mongoose');

const postSchema = new mongoose.Schema(
  {
    author: { type: mongoose.Schema.Types.ObjectId, ref: 'User', required: true, index: true },
    content: { type: String, required: true, trim: true, minlength: 1, maxlength: 2000 },
    imageUrl: { type: String, default: '' },
    commentsCount: { type: Number, default: 0, min: 0 },
    likesCount: { type: Number, default: 0, min: 0 },
  },
  { timestamps: true }
);

postSchema.index({ author: 1, createdAt: -1 });

postSchema.methods.toJSON = function () {
  return {
    id: String(this._id),
    author:
      this.author && typeof this.author === 'object' && this.author._id
        ? {
            id: String(this.author._id),
            name: this.author.name,
            username: this.author.username,
            avatarUrl: this.author.avatarUrl,
          }
        : this.author,
    content: this.content,
    imageUrl: this.imageUrl,
    commentsCount: this.commentsCount,
    likesCount: this.likesCount,
    createdAt: this.createdAt,
    updatedAt: this.updatedAt,
  };
};

module.exports = mongoose.model('Post', postSchema);
