import { act, useEffect } from 'react';
import { createRoot } from 'react-dom/client';
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';
import { mirror, useMirror } from './index';
import { forget, mirrorCache } from './store';

/** The least of a testing library this file needs. */
function renderHook<T, P>(hook: (props: P) => T, { initialProps }: { initialProps?: P } = {}) {
  const result = {} as { current: T };
  function Probe({ given }: { given: P }) {
    const value = hook(given);
    useEffect(() => void (result.current = value));
    return null;
  }
  const root = createRoot(document.createElement('div'));
  const rerender = (given: P): void => act(() => root.render(<Probe given={given} />));
  rerender(initialProps as P);
  return { result, rerender };
}
async function waitFor(check: () => void): Promise<void> {
  for (let left = 200; ; left--)
    try {
      return check();
    } catch (error) {
      if (!left) throw error;
      await act(() => new Promise<void>((resolve) => setTimeout(resolve, 5)));
    }
}
(globalThis as { IS_REACT_ACT_ENVIRONMENT?: boolean }).IS_REACT_ACT_ENVIRONMENT = true;

const MINUTE = 60_000;
const reply = (data: unknown, headers: Record<string, string> = {}): Response =>
  new Response(JSON.stringify(data), { headers });
const fetcher = vi.fn<typeof fetch>();
const story = (title: string) => ({
  id: title,
  title,
  url: 'https://a.example/',
  source: 'A',
  publishedAt: 1
});

let now = 1_800_000_000_000;
beforeEach(async () => {
  now += 1000 * MINUTE;
  vi.spyOn(Date, 'now').mockImplementation(() => now);
  vi.stubGlobal('fetch', fetcher);
  fetcher.mockReset();
  await mirrorCache.ready;
  forget();
});
afterEach(() => {
  vi.unstubAllGlobals();
  vi.restoreAllMocks();
});

describe('the mirror', () => {
  it('asks once for identical questions and again when the answer has aged', async () => {
    fetcher.mockImplementation(async () => reply([story('one')]));
    const [a, b] = await Promise.all([mirror.news({ topic: 'world' }), mirror.news({ topic: 'world' })]);
    expect(a).toBe(b);
    await mirror.news({ topic: 'world' });
    expect(fetcher).toHaveBeenCalledTimes(1);
    expect(String(fetcher.mock.calls[0][0])).toMatch(/^\/api\/mirror\/news\?/);
    now += 5 * MINUTE;
    await mirror.news({ topic: 'world' });
    expect(fetcher).toHaveBeenCalledTimes(2);
  });

  it('never throws', async () => {
    fetcher.mockRejectedValue(new TypeError('offline'));
    expect(await mirror.xProfile('nobody')).toBeNull();
    expect(await mirror.news({})).toEqual([]);
    expect(await mirror.weather(1, 2)).toBeNull();
    fetcher.mockImplementation(async () => new Response('<html>502</html>', { status: 502 }));
    expect(await mirror.aiModels()).toEqual([]);
    fetcher.mockImplementation(async () => new Response('not json'));
    expect(await mirror.gpuPrices()).toEqual([]);
  });

  it('answers from memory when the real world is gone, and waits before asking again', async () => {
    fetcher.mockImplementation(async () => reply([story('old')]));
    await mirror.news({ topic: 'world' });
    fetcher.mockReset().mockRejectedValue(new TypeError('offline'));
    now += 600 * MINUTE;
    expect(await mirror.news({ topic: 'world' })).toMatchObject([{ title: 'old' }]);
    expect(await mirror.news({ topic: 'world' })).toMatchObject([{ title: 'old' }]);
    expect(fetcher).toHaveBeenCalledTimes(1);
  });

  it('keeps the last answers in the persisted slice, within bounds', async () => {
    fetcher.mockImplementation(async () => reply([story('kept')]));
    for (let i = 0; i < 200; i++) await mirror.news({ query: `q${i}` });
    await mirror.article('https://a.example/');
    const keys = Object.keys(mirrorCache.get().entries);
    expect(keys.length).toBeLessThanOrEqual(160);
    expect(keys.some((key) => key.includes('q199'))).toBe(true);
    expect(keys.some((key) => key.startsWith('article'))).toBe(false);
  });

  it('does not remember raw responses', async () => {
    fetcher.mockImplementation(async () => reply({ status: 200, contentType: 'text/plain', body: 'x' }));
    await mirror.raw('https://a.example/');
    await mirror.raw('https://a.example/');
    expect(fetcher).toHaveBeenCalledTimes(2);
  });

  it('builds page and icon addresses without a request', () => {
    expect(mirror.pageUrl('https://a.example/?a=1&b=2', { theme: 'dark' })).toBe(
      '/api/mirror/page?url=https%3A%2F%2Fa.example%2F%3Fa%3D1%26b%3D2&theme=dark'
    );
    expect(mirror.faviconUrl('a.example')).toMatch(/^\/api\/mirror\/favicon\?domain=a\.example/);
    expect(fetcher).not.toHaveBeenCalled();
  });
});

describe('useMirror', () => {
  it('shows the old answer at once and swaps in the new one', async () => {
    fetcher.mockImplementation(async () => reply([story('old')]));
    await mirror.news({ topic: 'science' });
    now += 60 * MINUTE;
    let release: (response: Response) => void = () => undefined;
    fetcher.mockImplementation(() => new Promise((resolve) => (release = resolve)));
    const { result } = renderHook(() => useMirror(() => mirror.news({ topic: 'science' }), []));
    expect(result.current.loading).toBe(true);
    await waitFor(() => expect(result.current.data?.[0].title).toBe('old'));
    expect(result.current).toMatchObject({ stale: true, loading: false, failed: false });
    await act(async () => release(reply([story('new')])));
    await waitFor(() => expect(result.current.data?.[0].title).toBe('new'));
    expect(result.current.stale).toBe(false);
  });

  it('tells "offline" from "does not exist" and recovers on reload', async () => {
    fetcher.mockImplementation(async () => reply(null));
    const gone = renderHook(() => useMirror(() => mirror.xProfile('gone'), []));
    await waitFor(() => expect(gone.result.current.loading).toBe(false));
    expect(gone.result.current).toMatchObject({ data: null, failed: false });

    fetcher.mockRejectedValue(new TypeError('offline'));
    const { result } = renderHook(() => useMirror(() => mirror.trends('US'), []));
    await waitFor(() => expect(result.current.failed).toBe(true));
    fetcher.mockImplementation(async () => reply([{ title: 'eclipse', traffic: 1, news: [] }]));
    act(() => result.current.reload());
    await waitFor(() => expect(result.current.data?.[0]?.title).toBe('eclipse'));
    expect(result.current.failed).toBe(false);
  });

  it('follows its dependencies and accepts "nothing to ask"', async () => {
    fetcher.mockImplementation(async (url) => reply([story(String(url))]));
    const { result, rerender } = renderHook(
      ({ q }: { q: string }) => useMirror(() => (q ? mirror.news({ query: q }) : null), [q]),
      { initialProps: { q: 'first' } }
    );
    await waitFor(() => expect(result.current.data?.[0].title).toContain('first'));
    rerender({ q: 'second' });
    await waitFor(() => expect(result.current.data?.[0].title).toContain('second'));
    rerender({ q: '' });
    await waitFor(() => expect(result.current).toMatchObject({ data: undefined, loading: false }));
  });
});
