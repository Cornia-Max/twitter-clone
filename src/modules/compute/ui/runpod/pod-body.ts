import { newToken } from '@/kernel/ids';
import { parseEnv, portsProblem } from './catalogue';

/** What a container is made of, as typed into the template form. */
export interface PodBody {
  image: string;
  containerDiskGb: number;
  volumeGb: number;
  ports: string;
  /** One KEY=value per line. */
  env: string;
  startCommand: string;
}

export type ParsedBody =
  { ok: true; ports: string; env: Record<string, string> } | { ok: false; message: string };

const entries = (ports: string): string[] =>
  ports
    .split(',')
    .map((p) => p.trim())
    .filter(Boolean);

/** Checks the form and applies the two switches under it: SSH needs port 22, Jupyter a password in the environment. */
export function podBody(body: PodBody, options: { ssh: boolean; jupyter: boolean }): ParsedBody {
  if (!body.image.trim()) return { ok: false, message: 'Container image is required.' };
  const problem = portsProblem(body.ports);
  if (problem) return { ok: false, message: problem };
  const { env, bad } = parseEnv(body.env);
  if (bad) return { ok: false, message: `"${bad}" is not an environment variable. Write NAME=value.` };
  if (body.containerDiskGb < 5) return { ok: false, message: 'Container disk must be at least 5 GB.' };
  let ports = entries(body.ports);
  if (options.ssh && !ports.includes('22/tcp')) ports.push('22/tcp');
  if (!options.ssh) ports = ports.filter((p) => p !== '22/tcp');
  if (options.jupyter) env.JUPYTER_PASSWORD ??= newToken('', 20).toLowerCase();
  else ports = ports.filter((p) => p !== '8888/http');
  return { ok: true, ports: ports.join(','), env };
}
