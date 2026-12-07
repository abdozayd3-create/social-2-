import { validationResult } from 'express-validator';
import type { RequestHandler } from 'express';

// Runs after express-validator chains in a route: 400 with a clear list.
export const validate: RequestHandler = (req, res, next) => {
  const result = validationResult(req);
  if (!result.isEmpty()) {
    res.status(400).json({
      success: false,
      data: null,
      message: 'Validation failed',
      errors: result.array().map((e) => ({
        field: 'path' in e ? e.path : '',
        message: String(e.msg),
      })),
    });
    return;
  }
  return next();
};
