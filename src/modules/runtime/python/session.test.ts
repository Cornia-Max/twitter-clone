import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';
import { vfs } from '@/kernel/vfs';
import { openPython, registerPythonHost } from '.';
import { closeAll, LIMIT } from './pool';
import type { FromWorker, RunRequest, ToWorker } from './protocol';

/** Stands in for public/py/worker.js: what a "program" does is decided by its text. */
class FakeWorker {
  static all: FakeWorker[] = [];
  onmessage?: (event: { data: FromWorker }) => void;
  onerror?: unknown;
  alive = true;
  files = new Map<string, string>();
  private replies = new Map<number, (reply: string) => void>();
  private interrupted?: () => void;
  private calls = 0;

  constructor() {
    FakeWorker.all.push(this);
  }
  private post(data: FromWorker): void {
    queueMicrotask(() => this.alive && this.onmessage?.({ data }));
  }
  terminate(): void {
    this.alive = false;
  }

  postMessage(message: ToWorker): void {
    switch (message.type) {
      case 'boot':
        return this.post({ type: 'booted', jspi: true });
      case 'bind':
        this.take(message.files);
        return this.post({ type: 'bound' });
      case 'files':
        return this.take(message.entries);
      case 'reply':
        return this.replies.get(message.id)?.(message.reply);
      case 'interrupt':
        return this.interrupted?.();
      case 'ask':
        return this.post({ type: 'answer', id: message.id });
      case 'run':
        return void this.run(message.id, message.request);
    }
  }
  private take(entries: Extract<ToWorker, { type: 'files' }>['entries']): void {
    for (const { path, type, data } of entries)
      if (type === 'file') this.files.set(path, new TextDecoder().decode(data));
      else if (type === 'gone') this.files.delete(path);
  }
  private call(name: string, payload: unknown): Promise<string> {
    const id = ++this.calls;
    return new Promise((resolve) => {
      this.replies.set(id, resolve);
      this.post({ type: 'call', id, name, payload: JSON.stringify(payload) });
    });
  }

  private async run(id: number, { code, fresh }: RunRequest): Promise<void> {
    const [verb, ...rest] = code.split(' ');
    const print = (text: string): void => this.post({ type: 'out', outputs: [{ kind: 'stdout', text }] });
    if (verb === 'forever') {
      await new Promise<void>((resolve) => (this.interrupted = resolve));
      return this.post({
        type: 'done',
        id,
        result: { ok: false, error: 'KeyboardInterrupt', exitCode: 130 }
      });
    }
    if (verb === 'crash') return this.post({ type: 'crash', error: 'out of memory\nmore' });
    if (verb === 'read') print(this.files.get(rest[0]) ?? 'missing');
    if (verb === 'write')
      this.post({
        type: 'files',
        entries: [{ path: rest[0], type: 'file', data: new TextEncoder().encode(rest[1]) }]
      });
    if (verb === 'call') print(await this.call(rest[0], rest[1]));
    this.post({ type: 'done', id, result: { ok: true } });
    if (fresh && verb !== 'quiet') this.post({ type: 'checked', used: false });
  }
}

let volumes = 0;
const open = (volume = `py_${++volumes}`): { python: ReturnType<typeof openPython>; volume: string } => ({
  python: openPython({ volume, cwd: '/' }),
  volume
});
const run = async (
  python: ReturnType<typeof openPython>,
  code: string,
  options: Partial<Parameters<typeof python.exec>[1]> = {}
): Promise<{ text: string; ok: boolean; error?: string }> => {
  let text = '';
  const result = await python.exec(code, { onOutput: (o) => (text += o.text ?? ''), ...options });
  return { text, ...result };
};
const alive = (): number => FakeWorker.all.filter((w) => w.alive).length;

beforeEach(() => {
  FakeWorker.all = [];
  vi.stubGlobal('Worker', FakeWorker);
  vi.stubGlobal('WebAssembly', { ...WebAssembly, Suspending: class {} });
});
afterEach(() => {
  closeAll();
  vi.unstubAllGlobals();
});

describe('Python session', () => {
  it('shares files with the machine in both directions', async () => {
    const volume = 'py_files';
    await vfs.write(volume, '/before.txt', 'one');
    const { python } = open(volume);
    expect((await run(python, 'read /workspace/before.txt')).text).toBe('one');
    await vfs.write(volume, '/before.txt', 'two');
    expect((await run(python, 'read /workspace/before.txt')).text).toBe('two');
    await run(python, 'write /workspace/made/by-python.txt hello');
    expect(await vfs.readText(volume, '/made/by-python.txt')).toBe('hello');
    await vfs.rm(volume, '/before.txt');
    expect((await run(python, 'read /workspace/before.txt')).text).toBe('missing');
    python.dispose();
  });

  it('answers input() and host functions, and hands their errors to Python', async () => {
    const { python } = open();
    const asked = await run(python, 'call input Name', { readLine: async () => 'Ada' });
    expect(JSON.parse(asked.text)).toEqual({ value: 'Ada' });
    registerPythonHost<string>('test.double', (text) => text + text);
    expect(JSON.parse((await run(python, 'call test.double ab')).text)).toEqual({ value: 'abab' });
    registerPythonHost('test.fail', () => {
      throw Object.assign(new Error('no route'), { code: 'EHOSTUNREACH' });
    });
    expect(JSON.parse((await run(python, 'call test.fail x')).text)).toEqual({
      error: 'no route',
      code: 'EHOSTUNREACH'
    });
    expect(JSON.parse((await run(python, 'call test.unknown x')).text)).toHaveProperty('error');
    python.dispose();
  });

  it('interrupts the running cell and drops the ones behind it', async () => {
    const { python } = open();
    await run(python, 'pass');
    const running = run(python, 'forever');
    const waiting = run(python, 'read x');
    await vi.waitFor(() => expect(python.status).toBe('busy'));
    await new Promise((resolve) => setTimeout(resolve, 20));
    python.interrupt();
    expect(await running).toMatchObject({ ok: false, error: 'KeyboardInterrupt' });
    expect(await waiting).toMatchObject({ ok: false, text: '' });
    expect(await run(python, 'read x')).toMatchObject({ ok: true, text: 'missing' });
    python.dispose();
  });

  it('keeps its interpreter when the player interrupts while it loads', async () => {
    const { python } = open();
    const first = run(python, 'read x');
    python.interrupt();
    expect((await first).ok).toBe(false);
    expect(await run(python, 'read x')).toMatchObject({ ok: true });
    python.dispose();
  });

  it('says why it stopped, and starts again', async () => {
    const { python } = open();
    expect(await run(python, 'crash')).toMatchObject({ ok: false, error: 'out of memory' });
    expect(python.status).toBe('dead');
    expect((await run(python, 'read x')).ok).toBe(false);
    await python.restart();
    expect(python.status).toBe('idle');
    expect((await run(python, 'read x')).ok).toBe(true);
    python.dispose();
  });

  it('runs whole programs of one machine in the same interpreter', async () => {
    const volume = 'py_reuse';
    const first = open(volume).python;
    await run(first, 'read x', { fresh: true, filename: '/workspace/a.py' });
    const before = alive();
    first.dispose();
    const second = open(volume).python;
    await run(second, 'read x', { fresh: true, filename: '/workspace/a.py' });
    expect(alive()).toBe(before);
    second.dispose();
  });

  it('does not wait for ever for one that never says what its last program left behind', async () => {
    const volume = 'py_quiet';
    const first = open(volume).python;
    await run(first, 'quiet', { fresh: true, filename: '/workspace/a.py' });
    first.dispose();
    const second = open(volume).python;
    expect((await run(second, 'read x', { fresh: true, filename: '/workspace/a.py' })).ok).toBe(true);
    second.dispose();
  });

  it('never has more interpreters than the limit; the next one waits', async () => {
    const sessions = Array.from({ length: LIMIT + 2 }, () => open().python);
    const results = sessions.map((python) => run(python, 'read x'));
    await Promise.all(results.slice(0, LIMIT));
    expect(alive()).toBe(LIMIT);
    let done = false;
    void results[LIMIT].then(() => (done = true));
    expect(sessions[LIMIT].progress).toContain('close one');
    await new Promise((resolve) => setTimeout(resolve, 30));
    expect(done).toBe(false);
    sessions[0].dispose();
    expect((await results[LIMIT]).ok).toBe(true);
    sessions.slice(1).forEach((python) => python.dispose());
  });
});
