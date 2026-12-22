import { Pipe } from './streams';
import type { Fs } from './fs';
import type { Chunk, Reader, Writer } from './streams';

interface Line {
  pipe: Pipe;
  writers: number;
  reading: boolean;
}

/** Named pipes (mkfifo) that somebody has open, by machine and path. */
const lines = new WeakMap<Fs, Map<string, Line>>();
function lineAt(fs: Fs, path: string): { line: Line; over: () => void } {
  let open = lines.get(fs);
  if (!open) lines.set(fs, (open = new Map()));
  const all = open;
  const line = all.get(path) ?? { pipe: new Pipe(), writers: 0, reading: false };
  all.set(path, line);
  return {
    line,
    // Whoever opens it next begins a new conversation.
    over: () => {
      line.pipe.close();
      if (all.get(path) === line) all.delete(path);
    }
  };
}

/** The reading end. It ends when the last writer has closed it. */
export function readFifo(fs: Fs, path: string): Reader {
  const { line, over } = lineAt(fs, path);
  const waited = line.pipe.ready && !line.writers;
  line.reading = true;
  if (waited) over();
  return line.pipe;
}

/** The writing end. What is written before anybody reads waits for them. */
export function writeFifo(fs: Fs, path: string): Writer {
  const { line, over } = lineAt(fs, path);
  line.writers++;
  let open = true;
  return {
    isTty: false,
    write: (data: Chunk) => line.pipe.write(data),
    drain: () => (line.reading ? line.pipe.drain() : Promise.resolve()),
    close: () => {
      if (!open) return;
      open = false;
      if (!--line.writers && line.reading) over();
    }
  };
}
