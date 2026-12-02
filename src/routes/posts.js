const express = require('express');
const { body, param } = require('express-validator');
const { validate } = require('../middleware/validate');
const { protect } = require('../middleware/auth');
const postCtrl = require('../controllers/postController');
const commentCtrl = require('../controllers/commentController');

const router = express.Router();

router.use(protect);

const postIdParam = param('id').isMongoId().withMessage('Invalid post id');
const postIdInPath = param('postId').isMongoId().withMessage('Invalid post id');
const userIdParam = param('userId').isMongoId().withMessage('Invalid user id');

const contentRule = body('content').trim().notEmpty().withMessage('content is required').isLength({ max: 2000 }).withMessage('content must be at most 2000 characters');
const contentRuleOptional = body('content')
  .optional()
  .trim()
  .notEmpty()
  .withMessage('content is required')
  .isLength({ max: 2000 })
  .withMessage('content must be at most 2000 characters');
const imageRule = body('imageUrl').optional().isString().withMessage('imageUrl must be a string');

router.post('/', [contentRule, imageRule], validate, postCtrl.createPost);
router.get('/', postCtrl.getMyPosts);

router.get('/user/:userId', userIdParam, validate, postCtrl.getPostsByUser);

router.get('/:id', postIdParam, validate, postCtrl.getPostById);
router.patch('/:id', [postIdParam, contentRuleOptional, imageRule], validate, postCtrl.updatePost);
router.put('/:id', [postIdParam, contentRule, imageRule], validate, postCtrl.updatePost);
router.delete('/:id', postIdParam, validate, postCtrl.deletePost);

const commentContent = body('content')
  .trim()
  .notEmpty()
  .withMessage('content is required')
  .isLength({ max: 1000 })
  .withMessage('content must be at most 1000 characters');

router.post('/:postId/comments', [postIdInPath, commentContent], validate, commentCtrl.createComment);
router.get('/:postId/comments', postIdInPath, validate, commentCtrl.getPostComments);

module.exports = router;
