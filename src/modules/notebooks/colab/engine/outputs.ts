import type { PythonOutput } from '@/contracts/runtime';
import type { CellOutput, MimeBundle } from './nbformat';

/** Longer streams keep their end: a browser cannot show, and nobody reads, ten megabytes of log. */
export const STREAM_LIMIT = 500_000;
const CUT = 'Streaming output truncated to the last 5000 lines.\n';
const LINES = 5000;

/**
 * What a terminal line shows after `text` was printed behind `before`. A carriage return moves to the start of the
 * line; what follows overwrites it. Backspaces remove one character.
 */
export function appendTerminal(before: string, text: string): string {
  if (!/[\r\b]/.test(text) && !before.endsWith('\r')) return before + text;
  const start = before.lastIndexOf('\n') + 1;
  let done = before.slice(0, start);
  let line = before.slice(start);
  let rewind = line.endsWith('\r');
  if (rewind) line = line.slice(0, -1);
  for (const token of text.match(/\r\n|[\r\n\b]|[^\r\n\b]+/g) ?? []) {
    if (token === '\n' || token === '\r\n') {
      done += `${line}\n`;
      line = '';
      rewind = false;
    } else if (token === '\r') rewind = true;
    else if (token === '\b') line = line.slice(0, -1);
    else {
      // Colour codes make columns uncountable, and programs that rewrite a line clear or fill it.
      const erased = token.includes('\x1b[K') || token.includes('\x1b[2K');
      const plain = token.replace(/\x1b\[\d*K/g, '');
      if (!rewind) line += plain;
      else if (erased || plain.length >= line.length || /\x1b\[/.test(line + plain)) line = plain;
      else line = plain + line.slice(plain.length);
      rewind = false;
    }
  }
  return done + line + (rewind ? '\r' : '');
}

function limited(text: string): string {
  if (text.length <= STREAM_LIMIT) return text;
  const lines = text.slice(-STREAM_LIMIT).split('\n').slice(-LINES);
  return CUT + lines.join('\n');
}

/** Adds one message of the kernel to what a cell shows. `clearing`: a `clear_output(wait=True)` that has not acted yet. */
export function reduceOutput(
  state: { outputs: CellOutput[]; clearing?: boolean },
  message: PythonOutput,
  count: number | null = null
): { outputs: CellOutput[]; clearing?: boolean } {
  if (message.kind === 'clear') return message.wait ? { ...state, clearing: true } : { outputs: [] };
  const outputs = state.clearing ? [] : state.outputs;

  if (message.kind === 'stdout' || message.kind === 'stderr') {
    const text = message.text ?? '';
    if (!text) return { outputs };
    const last = outputs.at(-1);
    if (last?.kind === 'stream' && last.name === message.kind)
      return {
        outputs: [...outputs.slice(0, -1), { ...last, text: limited(appendTerminal(last.text, text)) }]
      };
    return {
      outputs: [...outputs, { kind: 'stream', name: message.kind, text: limited(appendTerminal('', text)) }]
    };
  }
  if (message.kind === 'error')
    return {
      outputs: [
        ...outputs,
        {
          kind: 'error',
          ename: message.data?.ename ?? 'Error',
          evalue: message.data?.evalue ?? '',
          traceback: message.text ?? ''
        }
      ]
    };

  const data: MimeBundle = { ...message.data };
  if (!Object.keys(data).length && message.text) data['text/plain'] = message.text;
  if (!Object.keys(data).length) return { outputs };
  if (message.kind === 'result') return { outputs: [...outputs, { kind: 'result', data, count }] };
  if (message.update && message.displayId) {
    const at = outputs.findIndex((o) => o.kind === 'display' && o.displayId === message.displayId);
    if (at < 0) return { outputs };
    return {
      outputs: outputs.map((o, i) => (i === at ? { kind: 'display', data, displayId: message.displayId } : o))
    };
  }
  return { outputs: [...outputs, { kind: 'display', data, displayId: message.displayId }] };
}

/** What gets shown of a bundle, richest first. */
const PREFERRED = [
  'text/html',
  'image/svg+xml',
  'image/png',
  'image/jpeg',
  'image/gif',
  'image/webp',
  'text/markdown',
  'text/latex',
  'application/json',
  'text/plain'
];
export const bestMime = (data: MimeBundle): string | undefined => PREFERRED.find((mime) => mime in data);

export const plainText = (outputs: CellOutput[]): string =>
  outputs
    .map((output) =>
      output.kind === 'stream'
        ? output.text
        : output.kind === 'error'
          ? `${output.traceback || `${output.ename}: ${output.evalue}`}\n`
          : `${String(output.data['text/plain'] ?? '')}\n`
    )
    .join('')
    .replace(/\x1b\[[\d;]*m/g, '');
