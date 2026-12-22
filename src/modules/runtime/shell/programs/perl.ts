import { clock } from '@/kernel/clock';
import { dirname } from '@/kernel/vfs';
import { reason } from '../host/errors';
import { Fatal } from '../host/proc';
import { Capture, toBytes } from '../host/streams';
import type { Proc, Program } from '../host/proc';

/* The real Perl 5, compiled to WebAssembly. It runs in a worker (public/perl/worker.js), so that a long script does
   not hold up the page and ctrl-c ends it. Anything the script needs from the machine is brought when it asks. */

const PERL = 'https://cdn.jsdelivr.net/npm/@6over3/zeroperl-ts@1.0.10/dist/esm/zeroperl.wasm';
let compiled: Promise<WebAssembly.Module> | undefined;

function program(): Promise<WebAssembly.Module> {
  if (!compiled) {
    compiled = WebAssembly.compileStreaming(fetch(PERL));
    compiled.catch(() => (compiled = undefined));
  }
  return compiled;
}

/** A file, directory or link of the machine. */
interface Node {
  type: 'file' | 'dir' | 'link';
  at: number;
  size?: number;
  target?: string;
  names?: string[];
  bytes?: Uint8Array;
}
interface Change {
  path: string;
  node: Node | null;
}
type Answer =
  | { kind: 'out'; fd: 1 | 2; data: Uint8Array }
  | { kind: 'needs'; path: string; bytes?: true; names?: true }
  | { kind: 'needs'; input: true }
  /** system, exec and backticks. What the script wrote so far has to be there for the command. */
  | { kind: 'needs'; run: string[]; keep: boolean; changes: Change[] }
  | { kind: 'done'; status: number; changes: Change[] }
  | { kind: 'failed'; message: string };

/** A module that the compiled Perl lacks. It lies beside the worker. */
const ADDED = '/dev/.perl/POSIX.pm';
/** Small files come along with the first question about them. */
const AT_ONCE = 2_000_000;

async function look(p: Proc, path: string, bytes = false): Promise<Node | null> {
  if (path === ADDED) {
    const answer = await p.race(fetch('/perl/POSIX.pm'));
    return answer.ok ? { type: 'file', at: 0, bytes: new Uint8Array(await answer.arrayBuffer()) } : null;
  }
  const stat = await p.fs.stat(path, { follow: false });
  if (!stat) return null;
  const { mtime: at, size, link: target } = stat;
  if (stat.type === 'link') return { type: 'link', at, target };
  if (stat.type === 'dir') return { type: 'dir', at, names: (await p.fs.list(path)).map((s) => s.name) };
  const node: Node = { type: 'file', at, size };
  if (bytes || (stat.type === 'file' && stat.stored < AT_ONCE)) node.bytes = await p.fs.read(path);
  return node;
}

/** Puts on the machine what the script did to files. */
async function apply(p: Proc, changes: Change[]): Promise<boolean> {
  const order = [...changes].sort((a, b) => a.path.length - b.path.length);
  let ok = true;
  const attempt = async (path: string, work: () => Promise<unknown>): Promise<void> => {
    try {
      await work();
    } catch (error) {
      ok = false;
      p.err(`${path}: ${reason(error)}\n`);
    }
  };
  for (const { path, node } of order)
    if (!node && (await p.fs.stat(path, { follow: false }))) await attempt(path, () => p.fs.rm(path));
  for (const { path, node } of order) {
    if (!node) continue;
    if (node.type === 'dir') await attempt(path, () => p.fs.mkdir(path, { parents: true }));
    else if (node.type === 'link') await attempt(path, () => p.fs.symlink(node.target ?? '', path));
    else await attempt(path, () => p.fs.write(path, node.bytes ?? new Uint8Array(0)));
  }
  return ok;
}

/** What is typed or comes through a pipe, as far as it is needed. */
function follow(p: Proc): () => Promise<{ bytes: Uint8Array<ArrayBuffer>; ended: boolean }> {
  let bytes = new Uint8Array(0);
  let ended = false;
  return async () => {
    // Twice as much each time: the script starts over whenever it runs dry.
    const wanted = Math.max(1, bytes.length * 2);
    while (!ended && bytes.length < wanted) {
      const chunk = await p.race(p.stdin.read());
      if (chunk === null) ended = true;
      else {
        const part = toBytes(chunk);
        const next = new Uint8Array(bytes.length + part.length);
        next.set(bytes);
        next.set(part, bytes.length);
        bytes = next;
      }
      if (p.stdin.isTty) break;
    }
    return { bytes, ended };
  };
}

export const perl: Program = async (p) => {
  if (typeof Worker === 'undefined' || typeof WebAssembly === 'undefined')
    throw new Fatal('this browser cannot run Perl: it needs workers and WebAssembly');
  let module: WebAssembly.Module;
  try {
    module = await p.race(program());
  } catch (error) {
    p.job.check();
    throw new Fatal(`Perl could not be downloaded: ${reason(error)}`);
  }
  // No arguments: the script comes from standard input, and perl sees that by itself.
  const worker = new Worker('/perl/worker.js', { type: 'module', name: 'perl' });
  const queue: Answer[] = [];
  let wake: (() => void) | undefined;
  const receive = (answer: Answer): void => {
    queue.push(answer);
    wake?.();
  };
  worker.onmessage = ({ data }: MessageEvent<Answer>) => receive(data);
  worker.onerror = (event) => receive({ kind: 'failed', message: event.message || 'worker error' });
  const input = follow(p);
  let complaint = '';
  try {
    const files = new Map<string, Node | null>([
      ['/', { type: 'dir', at: p.host.bootedAt }],
      ['/zeroperl', null]
    ]);
    // Whatever is named on the command line is needed for sure, and so is the way there.
    for (const arg of [
      '.',
      ...p.args.filter((a) => a && !a.startsWith('-') && a.length < 1000 && !/[\n;]/.test(a))
    ]) {
      let path = p.path(arg);
      if (!files.has(path)) files.set(path, await look(p, path));
      while ((path = dirname(path)) !== '/') if (!files.has(path)) files.set(path, await look(p, path));
    }
    worker.postMessage({
      job: {
        module,
        args: p.args,
        env: p.env,
        cwd: p.cwd,
        ttys: [p.stdin.isTty, p.stdout.isTty, p.stderr.isTty],
        clock: clock.now() - Date.now(),
        seed: Math.floor(Math.random() * 2 ** 32)
      },
      files: [...files]
    });
    for (;;) {
      if (!queue.length) await p.race(new Promise<void>((resolve) => (wake = resolve)));
      const answer = queue.shift();
      if (!answer) continue;
      if (answer.kind === 'out') {
        const { fd, data } = answer;
        if (fd === 2) complaint = `${complaint}${new TextDecoder().decode(data)}`.slice(-400);
        p.job.whenRunning(() => (fd === 1 ? p.stdout : p.stderr).write(data));
        await p.drain();
      } else if (answer.kind === 'needs') {
        if ('input' in answer) worker.postMessage({ input: await input() });
        else if ('run' in answer) {
          await apply(p, answer.changes);
          const kept = new Capture();
          const command = answer.run.length === 1 ? ['sh', '-c', answer.run[0]] : answer.run;
          const status = await p.exec(command, answer.keep ? { stdout: kept } : {});
          worker.postMessage({ ran: { status: status << 8, out: kept.text } });
        } else worker.postMessage({ files: [[answer.path, await look(p, answer.path, answer.bytes)]] });
      } else if (answer.kind === 'failed') throw new Fatal(answer.message);
      else {
        const ok = await apply(p, answer.changes);
        // The library reports everything that ended before the script itself ran as 1.
        if (answer.status === 1) {
          if (/compilation errors\.\n$|syntax error .*\n$|^BEGIN failed/m.test(complaint)) return 255;
          if (/^Can't open perl script /m.test(complaint)) return 2;
          if (/^-[a-zA-Z]*[cvVh]/.test(p.args[0] ?? '')) return 0;
        }
        return answer.status || (ok ? 0 : 1);
      }
    }
  } finally {
    worker.terminate();
  }
};
