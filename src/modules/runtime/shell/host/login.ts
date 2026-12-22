import type { Host } from './host';

/** What pam_env hands to every login from /etc/environment: NAME=value lines, `export` and quotes allowed, nothing expanded. */
export function parseEnvironment(text: string): Record<string, string> {
  const env: Record<string, string> = {};
  for (const line of text.split('\n')) {
    const found = /^\s*(?:export\s+)?([A-Za-z_]\w*)=(.*?)\s*$/.exec(line);
    if (found) env[found[1]] = found[2].replace(/^(["'])(.*)\1$/, '$2');
  }
  return env;
}

/** Android has no such file; Termux reads its own start-up files only. */
export const loginEnvironment = async (host: Host): Promise<Record<string, string>> =>
  host.kind === 'phone' ? {} : parseEnvironment(await host.fs.readText('/etc/environment').catch(() => ''));
