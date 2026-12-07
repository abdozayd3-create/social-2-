import jwt, { TokenExpiredError } from 'jsonwebtoken';
import type { RequestHandler } from 'express';
import { User } from '../models/User';
import { accessSecret } from '../utils/tokens';

/**
 * Protect a route: requires `Authorization: Bearer <accessToken>`.
 * Attaches the full user document as req.user. 401 on missing/invalid token.
 */
export const protect: RequestHandler = async (req, res, next) => {
  const header = req.headers.authorization ?? '';
  const token = header.startsWith('Bearer ') ? header.slice(7) : null;
  if (!token) {
    res.status(401).json({ success: false, data: null, message: 'Access token is required' });
    return;
  }
  try {
    const decoded = jwt.verify(token, accessSecret());
    if (typeof decoded !== 'object' || decoded === null || decoded.type !== 'access') {
      res.status(401).json({ success: false, data: null, message: 'Invalid token type' });
      return;
    }
    if (typeof decoded.sub !== 'string') {
      res.status(401).json({ success: false, data: null, message: 'Invalid access token' });
      return;
    }
    const user = await User.findById(decoded.sub);
    if (!user) {
      res.status(401).json({ success: false, data: null, message: 'User not found' });
      return;
    }
    req.user = user;
    return next();
  } catch (err) {
    if (err instanceof TokenExpiredError) {
      res
        .status(401)
        .json({ success: false, data: null, message: 'Access token expired — use /api/auth/refresh' });
      return;
    }
    res.status(401).json({ success: false, data: null, message: 'Invalid access token' });
  }
};
