import { openFiles } from '../lang/redirect';
import type { Host } from './host';

/**
 * A program that writes into a file ends with the page, like everything a device computes. Whoever comes back reads the
 * file, so the file has to say that nothing more will come, and why.
 */

/** Files somebody had open when they were looked at last. Only what stays open for a while is written down. */
const before = new WeakMap<Host, Set<string>>();

/**
 * Services and servers started with nohup go on after a reload, and go on writing. The log of a startup script gets its last
 * line from Spheron, which also knows how to start it again.
 */
function goesOn(host: Host, file: string): boolean {
  return (
    host.record.daemons.some((d) => d.logPath === file) ||
    /^\/(dev|proc)\/|\/cloud-init-output\.log$/.test(file)
  );
}

export function noteLogs(host: Host): void {
  const now = new Set(openFiles(host));
  const kept = [...now].filter((file) => before.get(host)?.has(file) && !goesOn(host, file));
  before.set(host, now);
  const known = host.record.logs ?? [];
  if (kept.length === known.length && kept.every((file, i) => file === known[i])) return;
  host.update((r) => void (r.logs = kept.length ? kept : undefined));
}

/** The first look at a machine after a reload. */
export async function endLogs(host: Host): Promise<void> {
  const { logs } = host.record;
  if (!logs?.length) return;
  host.update((r) => void (r.logs = undefined));
  for (const file of logs) {
    const text = await host.fs.readText(file).catch(() => null);
    if (text === null) continue;
    await host.fs
      .append(
        file,
        `${text && !text.endsWith('\n') ? '\n' : ''}[mirrorworld] The program that wrote this stopped here: Mirrorworld was closed or reloaded, and programs run on the device you are holding. Start it again to go on.\n`
      )
      .catch(() => undefined);
  }
}
