import { afterEach, describe, expect, it, vi } from 'vitest';
import { provide } from '@/kernel/services';
import { vfs } from '@/kernel/vfs';
import { act, appOf, gradio, readable, setField, startSpace, stopSpace } from './running';
import { SPACE_TEMPLATES } from './space-templates';
import type { RuntimeService, ShellSession } from '@/contracts/runtime';
import type { RepoRecord } from './types';

const KEY = 'space:me/echo' as RepoRecord['key'];
const repo = {
  key: KEY,
  id: 'me/echo',
  type: 'space',
  head: 'abc',
  volume: 'repo_echo',
  files: [{ path: 'app.py' }, { path: 'requirements.txt' }],
  meta: { sdk: 'gradio', appFile: 'app.py' }
} as unknown as RepoRecord;

const PAGE = {
  title: 'Echo',
  components: [
    { id: 0, kind: 'textbox', label: 'in', visible: true, value: null },
    { id: 1, kind: 'button', label: null, visible: true, value: 'Go' },
    { id: 2, kind: 'textbox', label: 'out', visible: true, value: null }
  ],
  examples: [],
  listeners: [{ source: 1, trigger: 'click', inputs: [0], outputs: [2] }]
};

/** Stands in for the shell and Python: `app` is what `python app.py` does. */
function machine(app: (volume: string) => Promise<number>, failing?: string): string[] {
  const lines: string[] = [];
  provide('runtime', {
    openShell: ({ volume }: { volume: string }) =>
      ({
        run: (line: string) => {
          lines.push(line);
          if (failing && line.includes(failing)) return Promise.resolve(1);
          return line.startsWith('python') ? app(volume) : Promise.resolve(0);
        },
        interrupt: () => undefined,
        dispose: () => undefined
      }) as unknown as ShellSession
  } as unknown as RuntimeService);
  return lines;
}
const files = async (): Promise<void> => {
  await vfs.write('repo_echo', '/app.py', 'x');
  await vfs.write('repo_echo', '/requirements.txt', 'torch\n');
};

afterEach(() => stopSpace(KEY));

describe('Gradio Spaces', () => {
  it('installs, starts and shows what the app answers', async () => {
    await files();
    const onEnd = (): (() => void) => () => undefined;
    const lines = machine(async (volume) => {
      gradio('launch', PAGE, { volume, onEnd });
      for (;;) {
        const event = (await gradio('next', null, { volume, onEnd })) as {
          id: number;
          values: string[];
        } | null;
        if (!event) return 0;
        const value = `heard ${event.values[0]}`;
        gradio('emit', { id: event.id, values: { 2: { value } } }, { volume, onEnd });
        gradio('done', { id: event.id }, { volume, onEnd });
      }
    });
    startSpace(repo);
    await vi.waitFor(() => expect(appOf(KEY)?.stage).toBe('running'));
    expect(lines).toEqual([
      'pip install -q gradio huggingface_hub',
      'pip install -q -r requirements.txt',
      "python 'app.py'"
    ]);
    setField(KEY, 0, 'hello');
    act(KEY, 1, 'click');
    expect(appOf(KEY)?.busy).toEqual([2]);
    await vi.waitFor(() => expect(appOf(KEY)?.page?.components[2].value).toBe('heard hello'));
    await vi.waitFor(() => expect(appOf(KEY)?.busy).toEqual([]));
  });

  it('says that the build failed or the app ended, and never answers itself', async () => {
    await files();
    const lines = machine(() => Promise.resolve(1), '-r requirements.txt');
    startSpace(repo);
    await vi.waitFor(() => expect(appOf(KEY)?.error).toBe('Build error'));
    expect(lines).toHaveLength(2);
    stopSpace(KEY);
    machine(() => Promise.resolve(3));
    startSpace(repo);
    await vi.waitFor(() => expect(appOf(KEY)?.error).toContain('Exit code: 3'));
    expect(appOf(KEY)?.page).toBeUndefined();
  });

  it('answers no program outside a Space', () => {
    expect(gradio('launch', PAGE, { volume: 'home', onEnd: () => () => undefined })).toBeNull();
  });

  it('keeps the last state of a progress bar in the log', () => {
    expect(readable('a:  0%\r\x1b[Ka: 50%\ra: 100%\nnext\n')).toBe('a: 100%\nnext\n');
  });

  it('puts the chosen model into the templates', () => {
    for (const { id, files: of } of SPACE_TEMPLATES)
      if (id !== 'blank') expect(of('me/tiny')[0].content).toContain('MODEL = "me/tiny"');
  });
});
