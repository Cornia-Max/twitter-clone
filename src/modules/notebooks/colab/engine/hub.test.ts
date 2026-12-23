import { describe, expect, it } from 'vitest';
import { notebookFor } from './hub';
import { placeOf } from './library';
import { routeOf } from './store';

const repo = (files: string[], more = {}): Parameters<typeof notebookFor>[0] => ({
  id: 'me/tiny',
  private: false,
  pipeline: 'text-generation',
  tags: [],
  files: files.map((path) => ({ path, size: 1 })),
  ...more
});
const code = (...args: Parameters<typeof repo>): string =>
  notebookFor(repo(...args))
    .cells.filter(({ type }) => type === 'code')
    .map(({ source }) => source)
    .join('\n');

describe('models of the Hub in Colab', () => {
  it('opens the address behind "Use this model", and keeps it', () => {
    const route = '/#fileId=https%3A//huggingface.co/me/tiny.ipynb';
    expect(placeOf(route)).toEqual({ kind: 'notebook', key: 'hf:me/tiny' });
    expect(placeOf(routeOf('hf:me/tiny'))).toEqual({ kind: 'notebook', key: 'hf:me/tiny' });
    expect(placeOf('/#fileId=https%3A//evil.example/me/tiny.ipynb').kind).toBe('notebook');
    expect(placeOf('/#fileId=https%3A//evil.example/me/tiny.ipynb')).toEqual(placeOf('/'));
  });

  it('starts a new notebook at the address people keep as a bookmark', () => {
    expect(placeOf('/#create=true')).toEqual({ kind: 'new' });
    expect(placeOf('/?authuser=0#create=true')).toEqual({ kind: 'new' });
  });

  it('talks to a chat model and lets the others go on writing', () => {
    expect(code(['config.json', 'chat_template.jinja'])).toContain('pipe(messages');
    expect(code(['config.json'])).toContain('pipe("Once upon a time"');
    expect(code(['adapter_config.json'])).toContain('!pip install -U transformers peft');
    expect(code(['config.json'], { private: true })).toContain('login()');
  });
});
