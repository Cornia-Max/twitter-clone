import type { MirrorFile } from '@/contracts/mirror';

type Answer = Exclude<MirrorFile, { refused: string }>;

/** A whole file through our own server. Null when nobody answers or the line breaks. */
export async function file(
  url: string,
  onProgress?: (received: number, total?: number) => void
): Promise<MirrorFile | null> {
  try {
    const response = await fetch(`/api/mirror/file?url=${encodeURIComponent(url)}`);
    const about = response.headers.get('x-mirror-answer');
    if (!about || !response.body) {
      const { error } = (await response.json().catch(() => ({}))) as { error?: string };
      if (error === 'unreadable') return { refused: 'too-large' };
      return error === 'disallowed' ? { refused: 'robots' } : null;
    }
    const total = Number(response.headers.get('x-mirror-length')) || undefined;
    const pieces: Uint8Array[] = [];
    let size = 0;
    const reader = response.body.getReader();
    for (let next = await reader.read(); !next.done; next = await reader.read()) {
      pieces.push(next.value);
      size += next.value.length;
      onProgress?.(size, total);
    }
    if (total !== undefined && size !== total) return null;
    const body = new Uint8Array(size);
    let at = 0;
    for (const piece of pieces) {
      body.set(piece, at);
      at += piece.length;
    }
    return { ...(JSON.parse(decodeURIComponent(about)) as Omit<Answer, 'body'>), body };
  } catch {
    return null;
  }
}
