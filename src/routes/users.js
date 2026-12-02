const express = require('express');
const { body, param } = require('express-validator');
const { validate } = require('../middleware/validate');
const { protect } = require('../middleware/auth');
const c = require('../controllers/userController');

const router = express.Router();

// All user routes require a valid access token.
router.use(protect);

const idParam = param('id').isMongoId().withMessage('Invalid user id');

// NOTE: static paths (/me, /search, /suggestions) must be registered BEFORE /:id.
router.get('/me', c.getMe);

router.patch(
  '/me',
  [
    body('name').optional().trim().notEmpty().isLength({ max: 100 }),
    body('bio').optional().isString().isLength({ max: 500 }),
    body('avatarUrl').optional().isString(),
    body('website').optional().isString(),
  ],
  validate,
  c.updateMe
);

router.get('/me/settings', c.getSettings);

router.patch(
  '/me/settings/privacy',
  [body('isPrivate').isBoolean().withMessage('isPrivate must be a boolean')],
  validate,
  c.updatePrivacy
);

router.get('/search', c.searchUsers);
router.get('/suggestions', c.getSuggestions);

router.get('/:id', idParam, validate, c.getUserById);

router.post('/:id/follow', idParam, validate, c.followUser);
router.delete('/:id/follow', idParam, validate, c.unfollowUser);
router.post('/:id/follow/accept', idParam, validate, c.acceptFollow);
router.post('/:id/follow/reject', idParam, validate, c.rejectFollow);
router.get('/:id/follow-requests', idParam, validate, c.getFollowRequests);
router.get('/:id/followers', idParam, validate, c.getFollowers);
router.get('/:id/following', idParam, validate, c.getFollowing);

module.exports = router;
