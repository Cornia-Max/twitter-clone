/**
 * Reads JSON that is still being written, as far as it goes. What is not there yet is missing, and the last text ends
 * where it ends: whoever speaks or shows an answer while the rest is on its way needs no more. Null before it begins.
 */
export function readSoFar(text: string): unknown {
  const start = text.search(/[{[]/);
  if (start < 0) return null;
  const closers: string[] = [];
  /** Where it can be cut without leaving half a value behind, and what closes it there. */
  let safe = { at: -1, tail: '' };
  let quoted = false;
  const tail = (): string => [...closers].reverse().join('');
  for (let i = start; i < text.length; i++) {
    const c = text[i];
    if (quoted) {
      if (c === '\\') i += text[i + 1] === 'u' ? 5 : 1;
      else if (c === '"') quoted = false;
      continue;
    }
    if (c === '"') quoted = true;
    else if (c === '{' || c === '[') {
      closers.push(c === '{' ? '}' : ']');
      safe = { at: i + 1, tail: tail() };
    } else if (c === '}' || c === ']') {
      closers.pop();
      safe = { at: i + 1, tail: tail() };
      if (!closers.length) return parsed(text.slice(start, i + 1));
    } else if (c === ',') safe = { at: i, tail: tail() };
  }
  // A text that is being written counts, a key or half an escape does not.
  const open = quoted ? `${text.slice(start).replace(/\\(?:u[\da-f]{0,3})?$/i, '')}"` : text.slice(start);
  return parsed(open + tail()) ?? parsed(text.slice(start, safe.at) + safe.tail);
}

function parsed(text: string): unknown {
  try {
    return JSON.parse(text) as unknown;
  } catch {
    return null;
  }
}
