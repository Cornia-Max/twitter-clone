import { expect, it } from 'vitest';
import { requestsOf } from './requests';
import type { RuntimeLog } from '@/contracts/web';

const log = (id: string, more: Partial<RuntimeLog>): RuntimeLog => ({
  id,
  at: Number(id),
  level: 'info',
  source: 'function',
  path: '/api/x',
  message: '',
  deploymentId: 'd',
  ...more
});

it('shows a request once, with what it printed in order and as bad as its worst line', () => {
  const rows = requestsOf([
    log('5', { requestId: 'b', status: 200 }),
    log('4', { requestId: 'a', status: 200, durationMs: 12 }),
    log('3', { requestId: 'a', level: 'error', message: 'second' }),
    log('2', { requestId: 'a', message: 'first' }),
    log('1', { source: 'browser', message: 'older, without a request' })
  ]);
  expect(rows.map(({ id }) => id)).toEqual(['5', '4', '1']);
  expect(rows[1]).toMatchObject({ level: 'error', status: 200, message: 'second' });
  expect(rows[1].lines.map(({ message }) => message)).toEqual(['first', 'second']);
});
