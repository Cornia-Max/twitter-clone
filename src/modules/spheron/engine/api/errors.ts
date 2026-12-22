import type { SimResponse } from '@/contracts/web';

/** An answer in the documented error shape. */
export class ApiError extends Error {
  constructor(
    readonly status: number,
    readonly code: string,
    message: string,
    readonly details?: Record<string, unknown>
  ) {
    super(message);
  }
}
export const invalid = (field: string, message: string): ApiError =>
  new ApiError(400, 'validation_error', message, { field });

export const json = (status: number, body: unknown, requestId: string): SimResponse => ({
  status,
  headers: {
    'content-type': 'application/json; charset=utf-8',
    'cache-control': 'no-store',
    'access-control-allow-origin': '*',
    'x-request-id': requestId
  },
  body: JSON.stringify(body)
});

export const failure = (error: ApiError, requestId: string): SimResponse =>
  json(
    error.status,
    {
      error: error.message,
      code: error.code,
      ...(error.details && { details: error.details }),
      requestId,
      ...(error.code === 'insufficient_credits' && error.details)
    },
    requestId
  );
