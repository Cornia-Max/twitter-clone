import type { RuntimeLog } from '@/contracts/web';

/** One request with everything it printed, the way the dashboard lists it. */
export interface LoggedRequest extends RuntimeLog {
  lines: Pick<RuntimeLog, 'id' | 'at' | 'level' | 'message'>[];
}

const WEIGHT = { info: 0, warning: 1, error: 2 };

/** Both lists have the newest first; what one request printed is in the order it came. */
export function requestsOf(logs: RuntimeLog[]): LoggedRequest[] {
  const byId = new Map<string, LoggedRequest>();
  const rows: LoggedRequest[] = [];
  for (const log of logs) {
    const { id, at, level, message, requestId } = log;
    const lines = message ? [{ id, at, level, message }] : [];
    const row = requestId ? byId.get(requestId) : undefined;
    if (!row) {
      const fresh = { ...log, lines };
      rows.push(fresh);
      if (requestId) byId.set(requestId, fresh);
      continue;
    }
    row.lines.unshift(...lines);
    if (WEIGHT[level] > WEIGHT[row.level]) row.level = level;
  }
  for (const row of rows)
    row.message = (row.lines.findLast(({ level }) => level === 'error') ?? row.lines.at(-1))?.message ?? '';
  return rows;
}
