import type { ErrorRequestHandler, RequestHandler } from 'express';

/**
 * The error shapes this handler knows how to turn into a clean JSON reply:
 * Mongoose duplicate-key errors (code 11000) and Mongoose validation errors.
 * Anything else falls through to a generic status/message reply.
 */
export interface AppError extends Error {
  code?: unknown;
  statusCode?: number;
  status?: number;
  keyValue?: Record<string, unknown>;
  errors?: Record<string, { message: string }>;
}

// Central error handler — always returns the same JSON shape.
// Must be registered LAST in app.ts, after all routes.
export const errorHandler: ErrorRequestHandler = (err: AppError, _req, res, _next) => {
  // Mongoose duplicate key (e.g. username / email already taken)
  if (err && err.code === 11000) {
    const field = Object.keys(err.keyValue ?? {})[0] ?? 'field';
    res.status(409).json({ success: false, data: null, message: `${field} already exists` });
    return;
  }
  if (err && err.name === 'ValidationError') {
    const errors = Object.values(err.errors ?? {}).map((e) => e.message);
    res.status(400).json({ success: false, data: null, message: 'Validation failed', errors });
    return;
  }
  const status = err.statusCode ?? err.status ?? 500;
  // eslint-disable-next-line no-console
  console.error(err);
  res.status(status).json({
    success: false,
    data: null,
    message: err.message || 'Internal server error',
  });
};

export const notFound: RequestHandler = (req, res) => {
  res.status(404).json({ success: false, data: null, message: `Route not found: ${req.method} ${req.originalUrl}` });
};
