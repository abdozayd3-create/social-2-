import { Router, type Router as ExpressRouter } from 'express';
import { body, param } from 'express-validator';
import { validate } from '../middleware/validate';
import { protect } from '../middleware/auth';
import { asHandler } from '../types';
import * as c from '../controllers/commentController';

const router: ExpressRouter = Router();

// All comment routes require a valid access token.
router.use(protect);

const commentIdParam = param('id').isMongoId().withMessage('Invalid comment id');
const contentRule = body('content')
  .trim()
  .notEmpty()
  .withMessage('content is required')
  .isLength({ max: 1000 })
  .withMessage('content must be at most 1000 characters');
const contentRuleOptional = body('content')
  .optional()
  .trim()
  .notEmpty()
  .withMessage('content is required')
  .isLength({ max: 1000 })
  .withMessage('content must be at most 1000 characters');

// Create a comment by post id in the body: POST /api/comments { postId, content }
router.post(
  '/',
  [body('postId').isMongoId().withMessage('Invalid post id'), contentRule],
  validate,
  asHandler(c.createComment),
);

router.get('/:id', commentIdParam, validate, asHandler(c.getCommentById));
router.patch('/:id', [commentIdParam, contentRuleOptional], validate, asHandler(c.updateComment));
router.put('/:id', [commentIdParam, contentRule], validate, asHandler(c.updateComment));
router.delete('/:id', commentIdParam, validate, asHandler(c.deleteComment));

export default router;
