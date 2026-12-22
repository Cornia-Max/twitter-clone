import { clock } from '@/kernel/clock';
import { newId } from '@/kernel/ids';
import { runtimeLogs } from './state';
import type { RuntimeLog } from '@/contracts/web';
import type { Id } from '@/contracts/common';

/** Adds a line to a project's runtime log. Newest first. */
export function logRuntime(projectId: Id, entry: Omit<RuntimeLog, 'id' | 'at'>): void {
  runtimeLogs.set((s) => {
    const list = (s.byProject[projectId] ??= []);
    list.unshift({ ...entry, id: newId('log'), at: clock.now() });
    if (list.length > 600) list.length = 500;
  });
}
