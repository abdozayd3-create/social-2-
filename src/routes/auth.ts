import { Router, type Router as ExpressRouter } from 'express';
import { body } from 'express-validator';
import { validate } from '../middleware/validate';
import { protect } from '../middleware/auth';
import { asHandler } from '../types';
import * as c from '../controllers/authController';

const router: ExpressRouter = Router();

const passwordRule = body('password')
  .isString()
  .isLength({ min: 8 })
  .withMessage('Password must be at least 8 characters');
const newPasswordRule = body('newPassword')
  .isString()
  .isLength({ min: 8 })
  .withMessage('newPassword must be at least 8 characters');

router.post(
  '/register',
  [
    body('name').trim().notEmpty().withMessage('name is required').isLength({ max: 100 }),
    body('username').trim().notEmpty().withMessage('username is required').isLength({ min: 3, max: 30 }),
    body('email').trim().isEmail().withMessage('Valid email is required').normalizeEmail(),
    passwordRule,
  ],
  validate,
  c.register,
);

router.post(
  '/verify-email',
  [
    body('token').optional().isString(),
    body('email').optional().isEmail(),
    body('code').optional().isString().isLength({ min: 6, max: 6 }),
  ],
  validate,
  c.verifyEmail,
);

router.post(
  '/login',
  [
    body('email').trim().isEmail().withMessage('Valid email is required').normalizeEmail(),
    body('password').notEmpty().withMessage('password is required'),
  ],
  validate,
  c.login,
);

router.post('/refresh', [body('refreshToken').notEmpty().withMessage('refreshToken is required')], validate, c.refresh);

router.post('/logout', [body('refreshToken').optional().isString()], validate, c.logout);

router.post('/logout-all', protect, asHandler(c.logoutAll));

router.post(
  '/forgot-password',
  [body('email').trim().isEmail().withMessage('Valid email is required').normalizeEmail()],
  validate,
  c.forgotPassword,
);

router.post(
  '/reset-password',
  [
    body('token').optional().isString(),
    body('email').optional().isEmail(),
    body('otp').optional().isString().isLength({ min: 6, max: 6 }),
    newPasswordRule,
  ],
  validate,
  c.resetPassword,
);

// Google OAuth 2.0
router.post('/google', [body('idToken').notEmpty().withMessage('idToken is required')], validate, c.googleLogin);
router.get('/google/url', c.googleUrl);
router.post('/google/callback', [body('code').notEmpty().withMessage('code is required')], validate, c.googleCallback);

export default router;
