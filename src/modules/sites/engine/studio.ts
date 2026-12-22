import { mirror } from '@/mirror';
import { frameName } from '@/contracts/mirror';
import type { PageCommand, PageInspection, PageMessage } from '@/contracts/mirror';
import type { PageEdit } from '@/contracts/sites';

/** A page opened out of sight, the way a designer has it open to try things. */
export interface Studio {
  /** After redirects. */
  url: string;
  title: string;
  /** Why the page cannot be shown: 'needs-js', 'forbidden', 'dns'... */
  error?: string;
  /** Puts the page back as it was and lays these edits over it. For each: could it be done? */
  apply: (edits: PageEdit[]) => Promise<boolean[]>;
  inspect: () => Promise<PageInspection>;
  close: () => void;
}

const PATIENCE = 15_000;
let desk: HTMLDivElement | undefined;

/** Rendered, because only a browser knows what is visible, how large it is and which colour it has; but never seen. */
function place(frame: HTMLIFrameElement, width: number): void {
  if (!desk?.isConnected) {
    desk = document.createElement('div');
    desk.setAttribute('aria-hidden', 'true');
    desk.inert = true;
    desk.style.cssText =
      'position:fixed;left:0;top:0;width:1px;height:1px;overflow:hidden;opacity:0;pointer-events:none;z-index:-1';
    document.body.append(desk);
  }
  frame.style.cssText = `display:block;border:0;width:${width}px;height:900px`;
  desk.append(frame);
}

type Answer<T extends PageMessage['type']> = Extract<PageMessage, { type: T }>;

/** `html` shows a page that is not on the web (an invented site) instead of loading `url`. */
export async function openStudio(
  url: string,
  options: { width?: number; html?: string } = {}
): Promise<Studio> {
  const frame = document.createElement('iframe');
  frame.setAttribute('sandbox', 'allow-scripts');
  frame.referrerPolicy = 'no-referrer';
  frame.name = frameName([]);
  if (options.html === undefined) frame.src = mirror.pageUrl(url);
  else frame.srcdoc = options.html;

  const next = <T extends PageMessage['type']>(type: T, patience = PATIENCE): Promise<Answer<T>> =>
    new Promise((resolve, reject) => {
      const stop = (): void => {
        window.removeEventListener('message', receive);
        clearTimeout(timer);
      };
      const receive = (event: MessageEvent): void => {
        const message = event.data as PageMessage | undefined;
        if (event.source !== frame.contentWindow || message?.type !== type) return;
        stop();
        resolve(message as Answer<T>);
      };
      const timer = setTimeout(() => {
        stop();
        reject(new Error(`${url} did not answer`));
      }, patience);
      window.addEventListener('message', receive);
    });
  const send = (command: PageCommand): void => frame.contentWindow?.postMessage(command, '*');

  const ready = next('mirror:loaded', 25_000);
  // Style sheets come after the document; pictures may take as long as they like.
  const styled = new Promise<void>((done) => {
    frame.addEventListener('load', () => done(), { once: true });
    void ready.then(() => setTimeout(done, 5000)).catch(() => done());
  });
  place(frame, options.width ?? 1280);
  try {
    const loaded = await ready;
    if (!loaded.error) await styled;
    return {
      url: loaded.url,
      title: loaded.title,
      error: loaded.error,
      apply: async (edits) => {
        const answer = next('mirror:edited');
        send({ type: 'mirror:edit', edits });
        return (await answer).results.map(({ ok }) => ok);
      },
      inspect: async () => {
        const answer = next('mirror:inspected');
        send({ type: 'mirror:inspect' });
        return answer;
      },
      close: () => frame.remove()
    };
  } catch (error) {
    frame.remove();
    throw error;
  }
}
