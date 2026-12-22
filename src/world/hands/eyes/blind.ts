/* Has to run in the hidden window before anything else of this world is loaded there. It takes away everything by which
   a page that is only looked at could be noticed by the player, or change their world. */

/** The saved world. The hidden window finds an empty one in its place and is told what it may know. */
const SAVED = 'mirrorworld';

export function blind(win: Window & typeof globalThis): void {
  const nothing = (): undefined => undefined;
  const open = win.indexedDB.open.bind(win.indexedDB);
  win.indexedDB.open = (name, version) => open(name === SAVED ? `${SAVED}-eyes` : name, version);

  // Neither the focus nor the place where the player reads.
  const local = function (this: Element): void {
    for (let around = this.parentElement; around; around = around.parentElement)
      if (
        around.scrollHeight > around.clientHeight &&
        /auto|scroll/.test(win.getComputedStyle(around).overflowY)
      )
        return void (around.scrollTop +=
          this.getBoundingClientRect().top - around.getBoundingClientRect().top);
  };
  win.Element.prototype.scrollIntoView = local;
  win.HTMLElement.prototype.focus = nothing;
  win.SVGElement.prototype.focus = nothing;
  win.focus = nothing;
  win.open = () => null;
  win.alert = nothing;
  win.print = nothing;
  win.confirm = () => false;
  win.prompt = () => null;
  // The history of the browser is shared by all its frames.
  win.history.pushState = win.history.replaceState = nothing;
  win.history.back = win.history.forward = win.history.go = nothing;

  // No sound, no voice, no buzz, no microphone.
  win.HTMLMediaElement.prototype.play = () => Promise.resolve();
  win.HTMLMediaElement.prototype.load = nothing;
  for (const [name, value] of Object.entries({
    AudioContext: undefined,
    webkitAudioContext: undefined,
    speechSynthesis: undefined,
    Notification: undefined,
    BroadcastChannel: undefined
  }))
    Object.defineProperty(win, name, { value, configurable: true });
  for (const name of [
    'vibrate',
    'mediaDevices',
    'geolocation',
    'locks',
    'share',
    'clipboard',
    'sendBeacon',
    'wakeLock'
  ])
    Object.defineProperty(win.navigator, name, { value: undefined, configurable: true });
  const kept = new Map<string, string>();
  for (const name of ['localStorage', 'sessionStorage'])
    Object.defineProperty(win, name, {
      configurable: true,
      value: {
        getItem: (key: string) => kept.get(name + key) ?? null,
        setItem: (key: string, value: string) => void kept.set(name + key, String(value)),
        removeItem: (key: string) => void kept.delete(name + key),
        clear: () => kept.clear(),
        key: () => null,
        length: 0
      }
    });

  // Sandboxed pages get somebody inside who can say what they look like (agent.ts). React sets the document as an
  // attribute, so this is the only place it always passes.
  const set = win.Element.prototype.setAttribute;
  win.HTMLIFrameElement.prototype.setAttribute = function (name, value) {
    set.call(this, name, name.toLowerCase() === 'srcdoc' ? withAgent(String(value)) : value);
  };
  const { srcdoc } = Object.getOwnPropertyDescriptors(win.HTMLIFrameElement.prototype);
  if (srcdoc?.set)
    Object.defineProperty(win.HTMLIFrameElement.prototype, 'srcdoc', {
      ...srcdoc,
      set(this: HTMLIFrameElement, value: string) {
        srcdoc.set!.call(this, withAgent(String(value)));
      }
    });
}

let agent = '';
export const useAgent = (script: string): void => void (agent = script);

/** First of all, so that no policy of the page itself keeps it out. */
export const withAgent = (page: string): string => {
  const script = `<script>${agent.replace(/<\/script/gi, '<\\/script')}</script>`;
  const start = /^\s*(?:<!--[\s\S]*?-->\s*)*<!doctype[^>]*>/i.exec(page)?.[0];
  return start ? start + script + page.slice(start.length) : script + page;
};
