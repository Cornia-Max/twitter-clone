import type { JsonObject } from '../api-objects';

export class ApiError extends Error {
  constructor(
    readonly status: number,
    readonly body: JsonObject
  ) {
    super(String(body.message ?? 'Error'));
  }
}

const docs = (code: string): string => `https://docs.stripe.com/error-codes/${code.replace(/_/g, '-')}`;

export const invalid = (message: string, param?: string, code?: string, status = 400): ApiError =>
  new ApiError(status, {
    ...(code ? { code, doc_url: docs(code) } : {}),
    message,
    ...(param ? { param } : {}),
    type: 'invalid_request_error'
  });
export const missingParam = (param: string): ApiError =>
  invalid(`Missing required param: ${param}.`, param, 'parameter_missing');
export const notFound = (kind: string, id: string, param = 'id'): ApiError =>
  invalid(`No such ${kind}: '${id}'`, param, 'resource_missing', 404);
export const cardError = (body: JsonObject): ApiError => new ApiError(402, body);

/** Whole cents. Stripe rejects anything else. */
export function cents(value: string | undefined, param: string, min = 0): number | undefined {
  if (value === undefined || value === '') return undefined;
  if (!/^-?\d+$/.test(value)) throw invalid(`Invalid integer: ${value}`, param, 'parameter_invalid_integer');
  const amount = Number(value);
  if (amount < min)
    throw invalid(
      min >= 50 ? 'Amount must be at least $0.50 usd' : `This value must be greater than or equal to ${min}.`,
      param,
      min >= 50 ? 'amount_too_small' : 'parameter_invalid_integer'
    );
  if (amount > 99_999_999)
    throw invalid('Amount must be no more than $999,999.99', param, 'amount_too_large');
  return amount;
}
