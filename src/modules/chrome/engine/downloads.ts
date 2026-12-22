import { clock } from '@/kernel/clock';
import { newId } from '@/kernel/ids';
import { tryService } from '@/kernel/services';
import { vfs } from '@/kernel/vfs';
import { mirror } from '@/mirror';
import { isOnline } from '@/os/api';
import { extensionFor } from '@/ui/mime';
import { fileNameOf } from './address';
import { library } from './browser';
import type { Id } from '@/contracts/common';
import type { Download } from './browser';

const FOLDER = '/Download';

/** 'report.pdf' → 'report (1).pdf' when there is one already. */
async function freePath(name: string): Promise<string> {
  const dot = name.lastIndexOf('.');
  const [stem, ending] = dot > 0 ? [name.slice(0, dot), name.slice(dot)] : [name, ''];
  for (let n = 0; ; n++) {
    const path = `${FOLDER}/${n ? `${stem} (${n})` : stem}${ending}`;
    if (!(await vfs.exists('phone', path))) return path;
  }
}

const bytesOf = (base64: string): Uint8Array => Uint8Array.from(atob(base64), (c) => c.charCodeAt(0));

const change = (id: Id, patch: Partial<Download>): void =>
  library.set((s) => {
    const item = s.downloads.find((d) => d.id === id);
    if (item) Object.assign(item, patch);
  });

async function fetchBytes(url: string): Promise<{ data: Uint8Array | string; mime: string }> {
  const page = tryService('web')?.resolve(url);
  if (page && page.kind !== 'external') {
    const answer = await tryService('net')?.fetch({ url, origin: 'app' });
    if (!answer || answer.status >= 400)
      throw new Error(answer ? `Server error ${answer.status}` : 'No connection');
    return {
      data: answer.encoding === 'base64' ? bytesOf(answer.body) : answer.body,
      mime: answer.headers['content-type'] ?? 'application/octet-stream'
    };
  }
  const raw = await mirror.raw(url, { base64: true });
  if (!raw) throw new Error('Network error');
  if (raw.status >= 400)
    throw new Error(raw.status === 404 ? 'File not found on the server' : `Server error ${raw.status}`);
  if (raw.truncated) throw new Error('File too large to mirror');
  return { data: raw.encoding === 'base64' ? bytesOf(raw.body) : raw.body, mime: raw.contentType };
}

/** Saves a file from the web (or `content` made here) into the phone's Download folder. */
export async function download(input: {
  url: string;
  title?: string;
  name?: string;
  content?: string;
  mime?: string;
}): Promise<Download> {
  const id = newId('dl');
  const path = await freePath(input.name ?? fileNameOf(input.url, input.title));
  const item: Download = {
    id,
    url: input.url,
    name: path.slice(FOLDER.length + 1),
    path,
    mime: input.mime ?? '',
    sizeBytes: 0,
    at: clock.now(),
    status: 'running'
  };
  library.set((s) => void s.downloads.unshift(item));
  try {
    if (!input.content && !isOnline()) throw new Error('No internet connection');
    const { data, mime } = input.content
      ? { data: input.content, mime: input.mime ?? 'text/html' }
      : await fetchBytes(input.url);
    // '/pdf/2305.18290' does not say what it is; the server does.
    const ending = /\.html$/.test(path) && !/html/.test(mime) ? extensionFor(mime) : undefined;
    const real = ending
      ? await freePath(`${path.slice(FOLDER.length + 1, -'.html'.length)}.${ending}`)
      : path;
    if (ending) change(id, { path: real, name: real.slice(FOLDER.length + 1) });
    await vfs.mkdir('phone', FOLDER);
    await vfs.write('phone', real, data);
    const sizeBytes = typeof data === 'string' ? new TextEncoder().encode(data).length : data.length;
    change(id, { status: 'done', mime: mime.split(';')[0], sizeBytes });
  } catch (error) {
    change(id, { status: 'failed', error: error instanceof Error ? error.message : 'Failed' });
  }
  return library.get().downloads.find((d) => d.id === id) ?? item;
}

export async function removeDownload(item: Download, withFile: boolean): Promise<void> {
  library.set((s) => void (s.downloads = s.downloads.filter(({ id }) => id !== item.id)));
  if (withFile && item.status === 'done' && (await vfs.exists('phone', item.path)))
    await vfs.rm('phone', item.path);
}
