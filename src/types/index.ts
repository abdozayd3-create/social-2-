import type { NextFunction, Request, RequestHandler, Response } from 'express';
import type { IUserDocument } from '../models/User';

/** The single JSON envelope every endpoint returns. */
export interface ApiResponse<T = unknown> {
  success: boolean;
  data: T | null;
  message: string;
  errors?: Array<{ field: string; message: string }>;
}

export interface Pagination {
  page: number;
  limit: number;
  skip: number;
}

/**
 * An authenticated request: `protect` guarantees `req.user` is set, so
 * controllers can use it without null checks. `Body` / `Params` are the
 * validated request body and URL params for the endpoint.
 */
export interface AuthedRequest<
  Body = Record<string, unknown>,
  Params extends Record<string, string> = Record<string, string>,
> extends Request<Params, ApiResponse, Body> {
  user: IUserDocument;
}

/**
 * Handler for a route that requires authentication. `req.user` is typed as
 * a guaranteed `IUserDocument` — that guarantee comes from `protect`, which
 * every route using this type is mounted behind.
 */
export interface AuthedHandler<
  Body = Record<string, unknown>,
  Params extends Record<string, string> = Record<string, string>,
  Data = unknown,
> {
  (
    req: AuthedRequest<Body, Params>,
    res: Response<ApiResponse<Data>>,
    next: NextFunction,
  ): Promise<void> | void;
}

/**
 * Adapts an AuthedHandler to a plain Express RequestHandler for route
 * registration. This is the project's single `unknown` cast: Express types
 * `req.user` as optional (its augmentation cannot know a route is
 * protected), while AuthedHandler types it as guaranteed — and the guarantee
 * holds, because every registration below sits behind `protect`. No runtime
 * behaviour changes; the cast only bridges the two type views.
 */
export function asHandler<
  Body = Record<string, unknown>,
  Params extends Record<string, string> = Record<string, string>,
  Data = unknown,
>(handler: AuthedHandler<Body, Params, Data>): RequestHandler<Params, ApiResponse<Data>, Body> {
  return handler as unknown as RequestHandler<Params, ApiResponse<Data>, Body>;
}

/** Handler for a public route (no `protect` middleware). */
export interface PublicHandler<
  Body = Record<string, unknown>,
  Params extends Record<string, string> = Record<string, string>,
  Data = unknown,
> {
  (
    req: Request<Params, ApiResponse<Data>, Body>,
    res: Response<ApiResponse<Data>>,
    next: NextFunction,
  ): Promise<void> | void;
}
