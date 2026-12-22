import { useEffect, useRef, useState } from 'react';
import { vfs } from '@/kernel/vfs';
import { parseVfsUrl, useMediaUrl } from './media';
import { Spinner } from './spinner';

/* Browsers on phones do not show a PDF inside of a page: Android's shows a button, the iPhone's the first page. */

const HOME = 'https://cdn.jsdelivr.net/npm/pdfjs-dist@5.4.296';
/** Sharp enough to read, small enough for the memory of a phone. */
const WIDEST = 1600;
const MOST_PAGES = 60;

interface Page {
  getViewport: (options: { scale: number }) => { width: number; height: number };
  render: (options: { canvas: HTMLCanvasElement; viewport: { width: number; height: number } }) => {
    promise: Promise<void>;
  };
}
interface PdfJs {
  GlobalWorkerOptions: { workerSrc: string };
  getDocument: (options: { data: Uint8Array; standardFontDataUrl: string; isEvalSupported: boolean }) => {
    promise: Promise<{ numPages: number; getPage: (number: number) => Promise<Page> }>;
    destroy: () => Promise<void>;
  };
}
let library: Promise<PdfJs> | undefined;
const pdfjs = (): Promise<PdfJs> =>
  (library ??= (
    import(
      /* webpackIgnore: true */ /* turbopackIgnore: true */ /* @vite-ignore */ `${HOME}/legacy/build/pdf.min.mjs`
    ) as Promise<PdfJs>
  ).then(
    (loaded) => {
      loaded.GlobalWorkerOptions.workerSrc = `${HOME}/legacy/build/pdf.worker.min.mjs`;
      return loaded;
    },
    (error: unknown) => {
      library = undefined;
      throw error;
    }
  ));

async function read(url: string): Promise<Uint8Array> {
  const place = parseVfsUrl(url);
  if (place) return vfs.read(place.volume, place.path);
  return new Uint8Array(await (await fetch(url)).arrayBuffer());
}

/** Every page of a PDF, wherever it lies: a file of a volume (vfsUrl), a data URL or an address. */
export function Pdf({ url, name }: { url: string; name: string }): React.JSX.Element | null {
  const pages = useRef<HTMLDivElement>(null);
  const [state, setState] = useState<'loading' | 'shown' | 'failed'>('loading');
  const plainUrl = useMediaUrl(state === 'failed' ? url : undefined);

  useEffect(() => {
    const holder = pages.current;
    if (!holder) return;
    let alive = true;
    let close: (() => Promise<void>) | undefined;
    void (async () => {
      const [js, data] = await Promise.all([pdfjs(), read(url)]);
      if (!alive) return;
      const task = js.getDocument({
        // The reader takes the bytes over; the file has to keep its own.
        data: data.slice(),
        standardFontDataUrl: `${HOME}/standard_fonts/`,
        isEvalSupported: false
      });
      close = () => task.destroy();
      const file = await task.promise;
      for (let number = 1; number <= Math.min(file.numPages, MOST_PAGES) && alive; number++) {
        const page = await file.getPage(number);
        const plain = page.getViewport({ scale: 1 });
        const wide = Math.min(WIDEST, Math.max(holder.clientWidth, 600) * Math.max(2, devicePixelRatio));
        const viewport = page.getViewport({ scale: wide / plain.width });
        const canvas = document.createElement('canvas');
        canvas.width = Math.round(viewport.width);
        canvas.height = Math.round(viewport.height);
        canvas.className = 'block h-auto w-full bg-white shadow-[0_1px_3px_rgb(0_0_0/.35)]';
        canvas.setAttribute('role', 'img');
        canvas.setAttribute('aria-label', `Page ${number} of ${file.numPages}`);
        await page.render({ canvas, viewport }).promise;
        if (!alive) return;
        holder.append(canvas);
        setState('shown');
      }
    })().catch((error: unknown) => {
      console.warn('[pdf]', error);
      if (alive) setState('failed');
    });
    return () => {
      alive = false;
      void close?.().catch(() => undefined);
      holder.replaceChildren();
    };
  }, [url]);

  if (state === 'failed')
    return plainUrl ? (
      <iframe title={name} src={plainUrl} className='h-full w-full border-0 bg-white' />
    ) : null;
  return (
    <div className='thin-scrollbar relative h-full touch-manipulation overflow-auto bg-[#e4e6ea] dark:bg-[#2a2c30]'>
      {state === 'loading' && (
        <div className='absolute inset-0 grid place-items-center'>
          <Spinner size={30} />
        </div>
      )}
      <div ref={pages} className='mx-auto flex max-w-[820px] flex-col gap-2.5 p-2.5' />
    </div>
  );
}
