import type { JsonObject } from '../api-objects';
import type { ApiKey } from '../types';
import type { Params } from './form';

export interface Context {
  live: boolean;
  key: ApiKey;
  method: string;
  /** After '/v1/', split at slashes. */
  path: string[];
  params: Params;
  requestId: string;
  /** Page that sent it. */
  referer?: string;
}

export type Handler = (
  ctx: Context,
  id: string,
  action: string | undefined
) => JsonObject | Promise<JsonObject>;
