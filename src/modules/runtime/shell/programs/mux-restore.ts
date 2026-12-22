import type { Host } from '../host/host';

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
    const text = (screen: string): string | undefined => (screen ? `${screen}\x1b[0m\n` : undefined);
    const [first, ...others] = saved.windows;
    const session = server.create({
      name: saved.name,
      cwd: first.panes[0]?.cwd ?? host.home,
      cols: 80,
      rows: 23,
      createdAt: saved.createdAt,
      window: first.name || undefined,
      screen: text(first.panes[0]?.screen ?? '')
    });
    for (const pane of first.panes.slice(1))
      session.active.split(true, { cwd: pane.cwd, screen: text(pane.screen) });
    for (const window of others) {
      session.open({
        cwd: window.panes[0]?.cwd ?? host.home,
        name: window.name || undefined,
        screen: text(window.panes[0]?.screen ?? '')
      });
      for (const pane of window.panes.slice(1))
        session.active.split(true, { cwd: pane.cwd, screen: text(pane.screen) });
    }
    session.select(session.windows[saved.active] ?? session.windows[0]);
  }
}
