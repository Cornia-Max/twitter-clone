import { describe, expect, it } from 'vitest';
import { parseAnsi } from './ansi';
import { appendTerminal, plainText, reduceOutput, STREAM_LIMIT } from './outputs';
import type { PythonOutput } from '@/contracts/runtime';
import type { CellOutput } from './nbformat';

const play = (...messages: PythonOutput[]): CellOutput[] =>
  messages.reduce((state, message) => reduceOutput(state, message, 1), { outputs: [] } as Parameters<
    typeof reduceOutput
  >[0]).outputs;

describe('carriage returns', () => {
  it('rewrite the line', () => expect(appendTerminal('', ' 10%\r 50%\r100%\n')).toBe('100%\n'));
  it('work across messages, and only on the last line', () => {
    let text = appendTerminal('', 'epoch 1\n  5%|x');
    text = appendTerminal(text, '\r 50%|xxx');
    text = appendTerminal(text, '\r');
    expect(appendTerminal(text, '100%|xxxxxx\ndone')).toBe('epoch 1\n100%|xxxxxx\ndone');
  });
  it('keep the rest of a longer line, as a terminal does', () =>
    expect(appendTerminal('', 'abcdef\rXY')).toBe('XYcdef'));
  it('clear to the end of the line when asked to', () =>
    expect(appendTerminal('', 'abcdef\r\x1b[KXY')).toBe('XY'));
  it('leave Windows line ends alone', () => expect(appendTerminal('', 'a\r\nb\r\n')).toBe('a\nb\n'));
  it('take characters back', () => expect(appendTerminal('ab', '\b\bc')).toBe('c'));
});

describe('reducer', () => {
  it('joins streams of one kind and keeps the order of two', () => {
    const outputs = play(
      { kind: 'stdout', text: 'a' },
      { kind: 'stdout', text: 'b\n' },
      { kind: 'stderr', text: 'warn\n' },
      { kind: 'stdout', text: 'c' }
    );
    expect(outputs.map((o) => o.kind === 'stream' && [o.name, o.text])).toEqual([
      ['stdout', 'ab\n'],
      ['stderr', 'warn\n'],
      ['stdout', 'c']
    ]);
  });
  it('waits with clearing until something comes', () => {
    const shown = play({ kind: 'stdout', text: 'old' }, { kind: 'clear', wait: true });
    expect(shown).toHaveLength(1);
    expect(
      plainText(
        play({ kind: 'stdout', text: 'old' }, { kind: 'clear', wait: true }, { kind: 'stdout', text: 'new' })
      )
    ).toBe('new');
    expect(play({ kind: 'stdout', text: 'old' }, { kind: 'clear' })).toEqual([]);
  });
  it('updates a display in place', () => {
    const outputs = play(
      { kind: 'display', data: { 'text/html': '1' }, displayId: 'p' },
      { kind: 'stdout', text: 'x' },
      { kind: 'display', data: { 'text/html': '2' }, displayId: 'p', update: true },
      { kind: 'display', data: { 'text/html': '3' }, displayId: 'unknown', update: true }
    );
    expect(outputs).toHaveLength(2);
    expect(outputs[0]).toMatchObject({ data: { 'text/html': '2' } });
  });
  it('keeps the end of an endless stream', () => {
    const [output] = play(
      { kind: 'stdout', text: `${'x'.repeat(99)}\n`.repeat(6000) },
      { kind: 'stdout', text: 'end' }
    );
    if (output.kind !== 'stream') throw new Error('not a stream');
    expect(output.text.length).toBeLessThanOrEqual(STREAM_LIMIT + 100);
    expect(output.text.startsWith('Streaming output truncated')).toBe(true);
    expect(output.text.endsWith('end')).toBe(true);
  });
  it('carries errors', () =>
    expect(play({ kind: 'error', text: 'Traceback', data: { ename: 'KeyError', evalue: "'a'" } })[0]).toEqual(
      {
        kind: 'error',
        ename: 'KeyError',
        evalue: "'a'",
        traceback: 'Traceback'
      }
    ));
});

describe('ansi', () => {
  it('splits text into styled runs', () =>
    expect(parseAnsi('a\x1b[1;31mb\x1b[0mc\x1b[38;5;196md')).toEqual([
      { text: 'a' },
      { text: 'b', bold: true, color: 1 },
      { text: 'c' },
      { text: 'd', color: 'rgb(255 0 0)' }
    ]));
});
