import { Router, type Router as ExpressRouter } from 'express';
import { body, param } from 'express-validator';
import { validate } from '../middleware/validate';
import { protect } from '../middleware/auth';
import { asHandler } from '../types';
import * as postCtrl from '../controllers/postController';
import * as commentCtrl from '../controllers/commentController';

const router: ExpressRouter = Router();

// All post routes require a valid access token.
router.use(protect);

const postIdParam = param('id').isMongoId().withMessage('Invalid post id');
const postIdInPath = param('postId').isMongoId().withMessage('Invalid post id');
const userIdParam = param('userId').isMongoId().withMessage('Invalid user id');

const contentRule = body('content')
  .trim()
  .notEmpty()
  .withMessage('content is required')
  .isLength({ max: 2000 })
  .withMessage('content must be at most 2000 characters');
const contentRuleOptional = body('content')
  .optional()
  .trim()
  .notEmpty()
  .withMessage('content is required')
  .isLength({ max: 2000 })
  .withMessage('content must be at most 2000 characters');
const imageRule = body('imageUrl').optional().isString().withMessage('imageUrl must be a string');

// ── Posts ────────────────────────────────────────────────────────────────
router.post('/', [contentRule, imageRule], validate, asHandler(postCtrl.createPost));
router.get('/', asHandler(postCtrl.getMyPosts));

// Static path /user/:userId must be registered BEFORE /:id.
router.get('/user/:userId', userIdParam, validate, asHandler(postCtrl.getPostsByUser));

router.get('/:id', postIdParam, validate, asHandler(postCtrl.getPostById));
router.patch('/:id', [postIdParam, contentRuleOptional, imageRule], validate, asHandler(postCtrl.updatePost));
router.put('/:id', [postIdParam, contentRule, imageRule], validate, asHandler(postCtrl.updatePost));
router.delete('/:id', postIdParam, validate, asHandler(postCtrl.deletePost));

// ── Comments on a post ────────────────────────────────────────────────────
const commentContent = body('content')
  .trim()
  .notEmpty()
  .withMessage('content is required')
  .isLength({ max: 1000 })
  .withMessage('content must be at most 1000 characters');

router.post('/:postId/comments', [postIdInPath, commentContent], validate, asHandler(commentCtrl.createComment));
router.get('/:postId/comments', postIdInPath, validate, asHandler(commentCtrl.getPostComments));

export default router;
