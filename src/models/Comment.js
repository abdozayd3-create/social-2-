const mongoose = require('mongoose');

const commentSchema = new mongoose.Schema(
  {
    post: { type: mongoose.Schema.Types.ObjectId, ref: 'Post', required: true, index: true },
    author: { type: mongoose.Schema.Types.ObjectId, ref: 'User', required: true, index: true },
    content: { type: String, required: true, trim: true, minlength: 1, maxlength: 1000 },
  },
  { timestamps: true }
);

commentSchema.index({ post: 1, createdAt: 1 });

commentSchema.methods.toJSON = function () {
  return {
    id: String(this._id),
    post: this.post && typeof this.post === 'object' && this.post._id ? String(this.post._id) : this.post,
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
    createdAt: this.createdAt,
    updatedAt: this.updatedAt,
  };
};

module.exports = mongoose.model('Comment', commentSchema);
