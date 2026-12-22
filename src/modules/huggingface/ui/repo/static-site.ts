import { useEffect, useState } from 'react';
import { mimeOf } from '@/ui/mime';
import { vfs } from '@/kernel/vfs';
import type { RepoRecord } from '../../engine/types';

const local = (url: string): string | null =>
  /^(?:[a-z]+:|\/\/|#)/i.test(url) || !url ? null : url.replace(/^\.?\//, '').replace(/[?#].*$/, '');

function base64(bytes: Uint8Array): string {
  let out = '';
  for (let i = 0; i < bytes.length; i += 0x8000) out += String.fromCharCode(...bytes.subarray(i, i + 0x8000));
  return btoa(out);
}

/** One page with its own styles, scripts and pictures put inside, because a sandboxed frame cannot read the volume. */
export async function bundle(
  read: (path: string) => Promise<Uint8Array | null>,
  entry: string
): Promise<string | null> {
  const page = await read(entry);
  if (!page) return null;
  const decode = (bytes: Uint8Array): string => new TextDecoder().decode(bytes);
  const dir = entry.includes('/') ? entry.slice(0, entry.lastIndexOf('/') + 1) : '';
  const document = new DOMParser().parseFromString(decode(page), 'text/html');
  const fetchLocal = async (url: string | null): Promise<{ path: string; bytes: Uint8Array } | null> => {
    const path = local(url ?? '');
    const bytes = path && (await read(dir + path));
    return path && bytes ? { path, bytes } : null;
  };
  for (const node of document.querySelectorAll('link[rel~="stylesheet"][href]')) {
    const file = await fetchLocal(node.getAttribute('href'));
    if (!file) continue;
    const style = document.createElement('style');
    style.textContent = decode(file.bytes);
    node.replaceWith(style);
  }
  for (const node of document.querySelectorAll('script[src]')) {
    const file = await fetchLocal(node.getAttribute('src'));
    if (!file) continue;
    node.removeAttribute('src');
    // What ran after the page was parsed still has to: inline scripts ignore `defer`.
    if (node.hasAttribute('defer')) document.body.append(node);
    node.textContent = decode(file.bytes).replace(/<\/script/gi, '<\\/script');
  }
  for (const node of document.querySelectorAll(
    'img[src], audio[src], video[src], source[src], link[rel~="icon"][href]'
  )) {
    const name = node.hasAttribute('src') ? 'src' : 'href';
    const file = await fetchLocal(node.getAttribute(name));
    if (file) node.setAttribute(name, `data:${mimeOf(file.path)};base64,${base64(file.bytes)}`);
  }
  return `<!doctype html>\n${document.documentElement.outerHTML}`;
}

export function useStaticSite(record: RepoRecord | undefined): { html: string | null; loading: boolean } {
  const id = record ? `${record.key}:${record.head}` : null;
  const [state, setState] = useState<{ id: string | null; html: string | null }>({ id: null, html: null });
  useEffect(() => {
    if (!record || !id) return;
    let alive = true;
    const entry = record.meta.appFile ?? 'index.html';
    void bundle(
      async (path) =>
        record.files.some((file) => file.path === path)
          ? vfs.read(record.volume, `/${path}`).catch(() => null)
          : null,
      entry
    ).then((html) => alive && setState({ id, html }));
    return () => {
      alive = false;
    };
  }, [id, record]);
  return { html: state.id === id ? state.html : null, loading: !!id && state.id !== id };
}
