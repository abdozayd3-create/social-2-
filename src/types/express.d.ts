import type { IUserDocument } from '../models/User';

/**
 * Declaration merging: `protect` attaches the logged-in user document to
 * the request. Controllers that need a *guaranteed* user use
 * `AuthedRequest` (see types/index.ts) instead of this optional field.
 */
declare global {
  namespace Express {
    interface Request {
      user?: IUserDocument;
    }
  }
}

export {};
