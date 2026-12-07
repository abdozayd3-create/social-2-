import { Router, type Router as ExpressRouter } from 'express';
import { body, param } from 'express-validator';
import { validate } from '../middleware/validate';
import { protect } from '../middleware/auth';
import { asHandler } from '../types';
import * as c from '../controllers/userController';

const router: ExpressRouter = Router();

// All user routes require a valid access token.
router.use(protect);

const idParam = param('id').isMongoId().withMessage('Invalid user id');

// NOTE: static paths (/me, /search, /suggestions) must be registered BEFORE /:id.
router.get('/me', asHandler(c.getMe));

router.patch(
  '/me',
  [
    body('name').optional().trim().notEmpty().isLength({ max: 100 }),
    body('bio').optional().isString().isLength({ max: 500 }),
    body('avatarUrl').optional().isString(),
    body('website').optional().isString(),
  ],
  validate,
  asHandler(c.updateMe),
);

router.get('/me/settings', asHandler(c.getSettings));

router.patch(
  '/me/settings/privacy',
  [body('isPrivate').isBoolean().withMessage('isPrivate must be a boolean')],
  validate,
  asHandler(c.updatePrivacy),
);

router.get('/search', asHandler(c.searchUsers));
router.get('/suggestions', asHandler(c.getSuggestions));

router.get('/:id', idParam, validate, asHandler(c.getUserById));

router.post('/:id/follow', idParam, validate, asHandler(c.followUser));
router.delete('/:id/follow', idParam, validate, asHandler(c.unfollowUser));
router.post('/:id/follow/accept', idParam, validate, asHandler(c.acceptFollow));
router.post('/:id/follow/reject', idParam, validate, asHandler(c.rejectFollow));
router.get('/:id/follow-requests', idParam, validate, asHandler(c.getFollowRequests));
router.get('/:id/followers', idParam, validate, asHandler(c.getFollowers));
router.get('/:id/following', idParam, validate, asHandler(c.getFollowing));

export default router;
