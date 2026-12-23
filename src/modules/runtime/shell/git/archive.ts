/** What a tar.gz holds, one entry after the other, so that a large one never lies unpacked in memory as a whole. */
export interface ArchiveEntry {
  /** Without the directory everything is in. */
  path: string;
  /** As git writes it: 100644, 100755 or 120000. */
  mode: string;
  /** Of a link, where it leads. */
  data: Uint8Array;
}

const text = new TextDecoder();
const field = (block: Uint8Array, at: number, length: number): string => {
  const part = block.subarray(at, at + length);
  const end = part.indexOf(0);
  return text.decode(end < 0 ? part : part.subarray(0, end));
};

/** Hands out so many bytes at a time from a stream that comes in pieces of its own size. */
function taker(reader: ReadableStreamDefaultReader<Uint8Array>) {
  let rest: Uint8Array = new Uint8Array();
  return async (length: number): Promise<Uint8Array | null> => {
    if (rest.length < length) {
      const pieces = [rest];
      let size = rest.length;
      while (size < length) {
        const { value, done } = await reader.read();
        if (done) return null;
        pieces.push(value);
        size += value.length;
      }
      rest = new Uint8Array(size);
      let at = 0;
      for (const piece of pieces) {
        rest.set(piece, at);
        at += piece.length;
      }
    }
    const taken = rest.subarray(0, length);
    rest = rest.subarray(length);
    return taken;
  };
}

/** `comment` gets what the archive says about itself: GitHub and `git archive` write the number of the commit there. */
export async function* readArchive(
  packed: Uint8Array<ArrayBuffer>,
  comment?: (text: string) => void
): AsyncGenerator<ArchiveEntry> {
  const unpacked = new Response(packed).body!.pipeThrough(new DecompressionStream('gzip'));
  const take = taker(unpacked.getReader());
  let longName = '';
  let longLink = '';
  for (;;) {
    const head = await take(512);
    if (!head) throw new Error('unexpected end of file');
    if (!head[0]) return;
    const size = parseInt(field(head, 124, 12).trim(), 8) || 0;
    const kind = String.fromCharCode(head[156]);
    const prefix = field(head, 257, 5) === 'ustar' ? field(head, 345, 155) : '';
    const name = longName || (prefix ? `${prefix}/${field(head, 0, 100)}` : field(head, 0, 100));
    const link = longLink || field(head, 157, 100);
    const executable = (parseInt(field(head, 100, 8).trim(), 8) & 0o100) !== 0;
    const body = await take(Math.ceil(size / 512) * 512);
    if (!body) throw new Error('unexpected end of file');
    const data = body.subarray(0, size);
    if (kind === 'L') longName = text.decode(data).replace(/\0.*$/, '');
    else if (kind === 'K') longLink = text.decode(data).replace(/\0.*$/, '');
    else if (kind === 'x' || kind === 'g') {
      for (const [, key, value] of text.decode(data).matchAll(/\d+ (\w+)=(.*)\n/g))
        if (key === 'path') longName = value;
        else if (key === 'linkpath') longLink = value;
        else if (key === 'comment') comment?.(value);
    } else {
      longName = longLink = '';
      const path = name.split('/').slice(1).join('/');
      if (!path || path.split('/').includes('..')) continue;
      if (kind === '2') yield { path, mode: '120000', data: new TextEncoder().encode(link) };
      else if (kind === '0' || kind === '\0')
        yield { path, mode: executable ? '100755' : '100644', data: data.slice() };
    }
  }
}
