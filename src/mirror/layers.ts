import type { MirrorApi } from '@/contracts/mirror';

/*
 * What somebody changes here on a real platform, a deleted repository, a new name, another text, lies over the real one:
 * whoever asks, on whichever way, gets the answer of this world. The module that owns the platform puts its layer here.
 */

type Layer = { [K in keyof MirrorApi]?: (real: MirrorApi[K]) => MirrorApi[K] };

const layers = new Map<string, Layer>();

export function layOver(id: string, layer: Layer): () => void {
  layers.set(id, layer);
  return () => {
    if (layers.get(id) === layer) layers.delete(id);
  };
}

export function layered(real: MirrorApi): MirrorApi {
  const wrapped = Object.entries(real).map(([name, ask]) => [
    name,
    (...args: unknown[]) => {
      let next = ask as (...all: unknown[]) => unknown;
      for (const layer of layers.values()) {
        const over = layer[name as keyof MirrorApi] as ((below: typeof next) => typeof next) | undefined;
        if (over) next = over(next);
      }
      return next(...args);
    }
  ]);
  return Object.fromEntries(wrapped) as unknown as MirrorApi;
}
