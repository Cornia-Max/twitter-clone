import { z } from 'zod';
import { normalizePath } from '@/kernel/vfs';
import { unmask } from './doors';
import { offerTools } from './tools';
import type { Unsubscribe } from '@/contracts/common';
import type { Tool, Worker } from '@/contracts/hands';

const at = ({ desk }: Worker, path: string): string =>
  path.startsWith('~') ? path : normalizePath(path, desk.cwd);
const missing = (path: string): string => `${path}: No such file or directory`;

/** Whether something ran and how it ended is what they will be asked about later. */
const TRIED =
  /(?:^|&&|;|\|)\s*(?:\w+=\S+\s+)*(?:python3?\s+(?!-c|-m\s+(?:pip|venv))\S+|pytest|node\s+\S+|npm\s+(?:run|test|start)|bash\s+\S+|\.\/\S+|make\b|cargo\s+\w+)/;
const tried = (command: string, output: string, code: number): string | undefined => {
  if (!TRIED.test(command)) return undefined;
  const last = output.split('\n').findLast((line) => line.trim()) ?? '';
  return `ran "${command.split('\n')[0].slice(0, 110)}" on their own computer: ${code ? `failed (exit code ${code})` : 'it ran'}${last && `, last line of output: ${last.trim().slice(0, 140)}`}`;
};

const run: Tool<{ command: string }> = {
  name: 'run',
  what: 'Runs a command line in their terminal and shows what it prints. Several commands in one line are fine.',
  input: z.object({ command: z.string() }),
  run: async ({ command }, { actor, desk }, signal) => {
    const began = Date.now();
    const { output, code } = await desk.run(unmask(actor.id, command), signal);
    return {
      text: `${output || '(prints nothing)'}${code ? `\n[exit code ${code}]` : ''}`,
      failed: code !== 0,
      did: tried(command, output, code),
      minutes: 0.4 + (Date.now() - began) / 60_000
    };
  }
};

const LINES = 260;
const readFile: Tool<{ path: string; from_line: number }> = {
  name: 'read_file',
  what: `Shows a text file, ${LINES} lines at a time. from_line: 1 for the beginning.`,
  input: z.object({ path: z.string(), from_line: z.number() }),
  run: async ({ path, from_line: from }, worker) => {
    const file = await worker.desk.file(at(worker, path));
    if (!file) return { text: missing(path), failed: true };
    if (file.sizeBytes > 3e6)
      return { text: `${path} has ${file.sizeBytes} bytes: too big to read through`, failed: true };
    const text = await worker.desk.readText(file.path);
    if (text.includes('\0'))
      return { text: `${path} is a binary file of ${file.sizeBytes} bytes`, failed: true };
    const lines = text.split('\n');
    const start = Math.min(Math.max(1, Math.round(from) || 1), lines.length);
    const part = lines.slice(start - 1, start - 1 + LINES);
    const rest = lines.length - (start - 1 + part.length);
    return {
      text: `${part.join('\n')}${rest > 0 ? `\n[${rest} more lines]` : ''}`,
      minutes: Math.min(4, 0.3 + part.join('\n').length / 3500)
    };
  }
};

/** Typing it takes longer than thinking of it. */
const writing = (text: string): number => Math.min(25, 0.6 + text.length / 450);

const writeFile: Tool<{ path: string; content: string }> = {
  name: 'write_file',
  what: 'Writes a whole text file on their computer, replacing what was there. It is not online by that.',
  input: z.object({ path: z.string(), content: z.string() }),
  run: async ({ path, content }, worker) => {
    const full = at(worker, path);
    const old = await worker.desk.file(full);
    const file = await worker.desk.save(full, content);
    return {
      text: `${old ? 'Replaced' : 'Wrote'} ${file.path} (${file.sizeBytes} bytes)`,
      minutes: writing(content)
    };
  }
};

const editFile: Tool<{ path: string; find: string; replace: string }> = {
  name: 'edit_file',
  what: 'Replaces one passage in a text file on their computer. find: the exact passage as it stands there, once in the file.',
  input: z.object({ path: z.string(), find: z.string(), replace: z.string() }),
  run: async ({ path, find, replace }, worker) => {
    const full = at(worker, path);
    if (!(await worker.desk.file(full))) return { text: missing(path), failed: true };
    const text = await worker.desk.readText(full);
    const parts = text.split(find);
    if (!find || parts.length !== 2)
      return {
        text: `The passage stands ${find ? parts.length - 1 : 0} times in ${path}, not once. Nothing was changed.`,
        failed: true
      };
    await worker.desk.save(full, parts.join(replace));
    return { text: `Changed ${path}`, minutes: writing(replace) };
  }
};

export const startBasics = (): Unsubscribe =>
  offerTools('basics', () => [run, readFile, writeFile, editFile]);
