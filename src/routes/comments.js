const express = require('express');
const { body, param } = require('express-validator');
const { validate } = require('../middleware/validate');
const { protect } = require('../middleware/auth');
const c = require('../controllers/commentController');

const router = express.Router();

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

router.post(
  '/',
  [
    body('postId').isMongoId().withMessage('Invalid post id'),
    contentRule,
  ],
  validate,
  c.createComment
);

router.get('/:id', commentIdParam, validate, c.getCommentById);
router.patch('/:id', [commentIdParam, contentRuleOptional], validate, c.updateComment);
router.put('/:id', [commentIdParam, contentRule], validate, c.updateComment);
router.delete('/:id', commentIdParam, validate, c.deleteComment);

module.exports = router;
