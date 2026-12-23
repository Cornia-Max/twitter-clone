import type { Host } from '../host/host';
import type { SavedPane } from '../host/state';

const restored = new Set<string>();

/** Brings back the sessions that were running when the browser was closed: same windows, directories and text. */
export async function restoreMux(host: Host): Promise<void> {
  if (restored.has(host.key)) return;
  restored.add(host.key);
  const { mux } = host.record;
  if (!mux.length) return;
  const { startServer } = await import('./mux-server');
  for (const saved of mux) {
    const server = startServer(host, saved.kind, saved.user);
    if (server.sessions.some((s) => s.name === saved.name) || !saved.windows.length) continue;
    const text = (pane?: SavedPane): string | undefined => {
      if (!pane) return undefined;
      const { running, screen } = pane;
      const ended = running && !host.record.daemons.some((d) => running.includes(d.command));
      const note = ended
        ? `[mirrorworld] Mirrorworld was closed or reloaded, and this stopped with it (the up arrow brings it back):\n${running}\n`
        : '';
      // A terminal goes back to the left edge only when it is told to.
      return screen || note ? `${screen}\x1b[0m\n${note}`.replace(/\r?\n/g, '\r\n') : undefined;
    };
    const [first, ...others] = saved.windows;
    const session = server.create({
      name: saved.name,
      cwd: first.panes[0]?.cwd ?? host.home,
      cols: saved.cols ?? 80,
      rows: saved.rows ?? 23,
      env: saved.env,
      createdAt: saved.createdAt,
      window: first.name || undefined,
      screen: text(first.panes[0])
    });
    for (const pane of first.panes.slice(1))
      session.active.split(true, { cwd: pane.cwd, screen: text(pane) });
    for (const window of others) {
      session.open({
        cwd: window.panes[0]?.cwd ?? host.home,
        name: window.name || undefined,
        screen: text(window.panes[0])
      });
      for (const pane of window.panes.slice(1))
        session.active.split(true, { cwd: pane.cwd, screen: text(pane) });
    }
    session.select(session.windows[saved.active] ?? session.windows[0]);
  }
}
