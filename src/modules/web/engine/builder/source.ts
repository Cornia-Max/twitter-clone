import { normalizePath, vfs } from '@/kernel/vfs';
import { isText, mimeOf } from '../files';

export type FileData = string | Uint8Array;

/** The files of a project, loaded into memory for a build. Paths start at the project root: '/src/App.tsx'. */
export class SourceTree {
  constructor(readonly files: Map<string, FileData>) {}

  static from(files: Record<string, FileData>): SourceTree {
    return new SourceTree(new Map(Object.entries(files)));
  }

  static async load(volume: string, root = '/'): Promise<SourceTree> {
    const base = normalizePath(root);
    const files = new Map<string, FileData>();
    if (!(await vfs.exists(volume, base))) return new SourceTree(files);
    for (const entry of await vfs.tree(volume, base)) {
      const path = base === '/' ? entry.path : entry.path.slice(base.length);
      if (entry.type === 'dir' || IGNORED.test(path)) continue;
      files.set(path, await vfs.raw(volume, entry.path));
    }
    return new SourceTree(files);
  }

  /** The files of a commit, below the folder of the project. */
  static of(files: Map<string, FileData>, root = '/'): SourceTree {
    const all = [...files].map(([path, data]): [string, FileData] => [normalizePath(path), data]);
    const own = new SourceTree(new Map(all)).below(normalizePath(root));
    return new SourceTree(new Map([...own].filter(([path]) => !IGNORED.test(path))));
  }

  async save(volume: string): Promise<void> {
    for (const [path, data] of this.files) await vfs.write(volume, path, data);
  }

  has = (path: string): boolean => this.files.has(path);
  paths = (): string[] => [...this.files.keys()].sort();

  text(path: string): string | undefined {
    const data = this.files.get(path);
    return typeof data === 'string' ? data : data && new TextDecoder().decode(data);
  }
  size(path: string): number {
    return byteLength(this.files.get(path) ?? '');
  }
  bytes(): number {
    return this.paths().reduce((sum, path) => sum + this.size(path), 0);
  }
  /** Everything below a folder, with the folder cut off. */
  below(folder: string): Map<string, FileData> {
    const prefix = folder === '/' ? '/' : `${folder}/`;
    return new Map(
      [...this.files]
        .filter(([path]) => path.startsWith(prefix))
        .map(([p, d]) => [p.slice(prefix.length - 1), d])
    );
  }
  /** First of several candidates that exists. */
  find = (...paths: string[]): string | undefined => paths.find((path) => this.files.has(path));

  /** All text a visitor or a style scanner could care about. */
  *texts(match: RegExp): Generator<[string, string]> {
    for (const path of this.paths())
      if (match.test(path) && isText(mimeOf(path)) === !/\.(tsx?|jsx|vue|svelte|astro|mdx)$/.test(path))
        yield [path, this.text(path)!];
  }
}

const IGNORED = /(^|\/)(node_modules|\.git|\.next|\.vercel|\.DS_Store|\.turbo|\.cache|__MACOSX)(\/|$)/;

export const byteLength = (data: FileData): number =>
  typeof data === 'string' ? new TextEncoder().encode(data).length : data.length;

export interface PackageJson {
  name?: string;
  version?: string;
  type?: string;
  scripts?: Record<string, string>;
  dependencies?: Record<string, string>;
  devDependencies?: Record<string, string>;
}

/** A failure the player can fix; its lines go to the build log exactly as the real tool prints them. */
export class BuildError extends Error {
  constructor(
    /** One-line summary shown next to the deployment. */
    message: string,
    readonly lines: string[] = []
  ) {
    super(message);
  }
}
