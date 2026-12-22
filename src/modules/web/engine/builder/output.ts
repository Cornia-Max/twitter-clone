import { byteLength } from './source';
import type { FileData } from './source';

/** What a build leaves behind, next to the files themselves (`/.vercel/output.json` in the snapshot). */
export interface Manifest {
  framework: string;
  /** Serverless functions: route ('/api/users/[id]') to the compiled module. */
  functions: { route: string; file: string; maxDuration?: number }[];
  /** HTML files answering for dynamic page routes. */
  pages: { route: string; file: string }[];
  config: HostingConfig;
}

/** vercel.json, as far as routing goes. */
export interface HostingConfig {
  cleanUrls?: boolean;
  trailingSlash?: boolean;
  rewrites?: { source: string; destination: string }[];
  redirects?: { source: string; destination: string; permanent?: boolean; statusCode?: number }[];
  headers?: { source: string; headers: { key: string; value: string }[] }[];
  outputDirectory?: string;
  buildCommand?: string | null;
  framework?: string | null;
  functions?: Record<string, { maxDuration?: number }>;
}

export const MANIFEST = '/.vercel/output.json';

export interface BuildOutput {
  files: Map<string, FileData>;
  manifest: Manifest;
}

/** Files and bytes visitors can download. */
export function outputSize(output: BuildOutput): { files: number; bytes: number } {
  const visible = [...output.files].filter(([path]) => !path.startsWith('/.vercel/'));
  return { files: visible.length, bytes: visible.reduce((sum, [, data]) => sum + byteLength(data), 0) };
}

/** Collects the build log. `wait` is how long the real tool sits there before printing the line. */
export class BuildLog {
  readonly lines: { wait: number; line: string }[] = [];
  constructor(private readonly onLine: (wait: number, line: string) => void = () => undefined) {}

  print(text: string, wait = 15): void {
    for (const [i, line] of text.split('\n').entries()) {
      this.lines.push({ wait: i ? 2 : wait, line });
      this.onLine(i ? 2 : wait, line);
    }
  }
  get text(): string {
    return this.lines.map(({ line }) => line).join('\n');
  }
}
