import { once } from 'node:events';
import { MirrorError } from './guard';
import { request } from './http';
import { Disallowed, HEADERS, permit } from './raw';
import type { Upstream } from './http';
import type { NextApiResponse } from 'next';

/*
 * Whole files for programs of the simulated computers: archives, datasets, wheels. They pass through as they are, so that
 * nothing of their size has to stay in memory here. Like `raw` this follows robots.txt.
 */

export const LARGEST = 64_000_000;
/** Functions of the host end after thirty seconds; a server of our own has more patience. */
const LONGEST_MS = process.env.VERCEL ? 28_000 : 120_000;

type About = Pick<Upstream, 'status' | 'url' | 'headers' | 'contentType'>;

export async function sendFile(input: string, res: NextApiResponse): Promise<void> {
  const stop = (status: number, error: string): void => {
    res.setHeader('Cache-Control', 'no-store');
    res.status(status).json({ error });
  };
  const start = (about: About): void => {
    const headers = Object.fromEntries(
      HEADERS.flatMap((name) => (about.headers[name] ? [[name, about.headers[name]]] : []))
    );
    // Its own status and headers travel beside those of this answer: a missing file is a result here, not a failure.
    res.setHeader(
      'X-Mirror-Answer',
      encodeURIComponent(
        JSON.stringify({ status: about.status, url: about.url, contentType: about.contentType, headers })
      )
    );
    res.setHeader('Content-Type', 'application/octet-stream');
    res.setHeader('Content-Security-Policy', "default-src 'none'; sandbox");
    res.setHeader('X-Content-Type-Options', 'nosniff');
    res.setHeader(
      'Cache-Control',
      about.status === 200 ? 'public, max-age=300, s-maxage=3600, no-transform' : 'no-store'
    );
    if (about.headers['content-length'] && !about.headers['content-encoding'])
      res.setHeader('X-Mirror-Length', about.headers['content-length']);
    res.status(200);
  };
  try {
    const answer = await request(input, {
      headers: { 'accept-encoding': 'identity' },
      timeoutMs: LONGEST_MS,
      maxBytes: LARGEST,
      permit,
      into: async (piece, about) => {
        if (!res.headersSent) {
          if (Number(about.headers['content-length']) > LARGEST)
            throw new MirrorError('unreadable', 'The response is too large');
          start(about);
        }
        if (res.destroyed) throw new MirrorError('unreachable', 'Nobody waits for it any more');
        if (!res.write(piece)) await Promise.race([once(res, 'drain'), once(res, 'close')]);
      }
    });
    if (!res.headersSent) start(answer);
    res.end();
  } catch (error) {
    // Cut off in the middle: whoever reads it must not take it for the whole.
    if (res.headersSent) return void res.destroy();
    if (error instanceof Disallowed) return stop(403, 'disallowed');
    const reason = error instanceof MirrorError ? error.reason : 'failed';
    stop(reason === 'unreadable' ? 413 : reason === 'busy' ? 429 : reason === 'timeout' ? 504 : 502, reason);
  }
}
