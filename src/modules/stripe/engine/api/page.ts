import { listOf } from '../api-objects';
import { cents, invalid } from './errors';
import { obj, str } from './form';
import type { JsonObject } from '../api-objects';
import type { Params } from './form';
import type { Mode } from '../types';

/** One page of a newest-first list, with Stripe's cursors. */
export function page<T extends Mode & { id: string }>(
  items: T[],
  params: Params,
  live: boolean,
  url: string,
  serialize: (item: T) => JsonObject,
  createdAt?: (item: T) => number
): JsonObject {
  const limit = cents(str(params, 'limit'), 'limit') ?? 10;
  if (limit < 1 || limit > 100)
    throw invalid(
      limit < 1
        ? 'This value must be greater than or equal to 1.'
        : 'Your limit value is too high. The maximum value is 100.',
      'limit',
      'parameter_invalid_integer'
    );
  let all = items.filter((item) => item.live === live);
  const created = obj(params, 'created');
  if (createdAt)
    for (const [op, raw] of Object.entries(created)) {
      const value = Number(raw) * 1000;
      all = all.filter((item) => {
        const at = createdAt(item);
        return op === 'gte'
          ? at >= value
          : op === 'gt'
            ? at > value
            : op === 'lte'
              ? at <= value
              : at < value;
      });
    }
  const after = str(params, 'starting_after');
  const before = str(params, 'ending_before');
  const cursor = after ?? before;
  const index = cursor ? all.findIndex(({ id }) => id === cursor) : -1;
  if (cursor && index < 0)
    throw invalid(
      `No such object: '${cursor}'`,
      after ? 'starting_after' : 'ending_before',
      'resource_missing'
    );
  if (after) all = all.slice(index + 1);
  const chosen = before ? all.slice(Math.max(0, index - limit), index) : all.slice(0, limit);
  return listOf(chosen.map(serialize), url, before ? index - limit > 0 : all.length > limit);
}
