/**
 * What a tab last looked like, for the switcher. A browser gives a page no way to photograph itself, but the page is made
 * of elements, and a still copy of them, drawn small, is the same picture.
 */
export interface PagePicture {
  page: HTMLElement;
  width: number;
  height: number;
  /** How far each part that scrolls was scrolled, in the order of the document. */
  scrolled: [number, number][];
}

const pictures = new Map<string, PagePicture>();
const MOST = 12;
/** A page with more parts than this costs more than its picture is worth. */
const PARTS = 5000;

export const pictureOf = (tabId: string, url: string): PagePicture | undefined =>
  pictures.get(`${tabId} ${url}`);

/** Of every page that is there at the moment, also the ones behind the front one. */
export function photographTabs(urlOf: (tabId: string) => string | undefined): void {
  for (const page of document.querySelectorAll<HTMLElement>('[data-tab]')) {
    const url = urlOf(page.dataset.tab!);
    if (url) takePicture(page.dataset.tab!, url, page);
  }
}

function takePicture(tabId: string, url: string, page: HTMLElement): void {
  const width = page.clientWidth;
  // The page of another website sits in a frame that nobody can look into.
  const framed = [...page.querySelectorAll('iframe')].some(
    (frame) => frame.clientHeight > page.clientHeight / 2
  );
  if (!width || framed || page.querySelectorAll('*').length > PARTS) return;
  const copy = page.cloneNode(true) as HTMLElement;
  copy.removeAttribute('data-tab');
  copy.className = 'relative size-full overflow-hidden bg-white dark:bg-[#1f1f1f]';
  const originals = page.querySelectorAll('*');
  const copies = copy.querySelectorAll('*');
  const scrolled: PagePicture['scrolled'] = [];
  originals.forEach((element, i) => {
    if (element.scrollTop > 0) scrolled.push([i, element.scrollTop]);
    const same = copies[i];
    if (element instanceof HTMLCanvasElement && same instanceof HTMLCanvasElement)
      same.getContext('2d')?.drawImage(element, 0, 0);
    if (element instanceof HTMLInputElement) {
      // A password typed there is no part of a picture.
      if (element.type !== 'password') same.setAttribute('value', element.value);
      same.removeAttribute('name');
    }
  });
  // A copy of a frame, film or sound would load and play a second time.
  for (const live of copy.querySelectorAll('iframe, video, audio, script, object, embed')) {
    const still = document.createElement('span');
    still.className = live.className;
    still.style.background = live.tagName === 'VIDEO' ? '#000' : '#fff';
    live.replaceWith(still);
  }
  for (const animated of copy.querySelectorAll<HTMLElement>('[class*="animate-"]'))
    animated.style.animation = 'none';
  const key = `${tabId} ${url}`;
  for (const old of pictures.keys()) if (old.startsWith(`${tabId} `)) pictures.delete(old);
  pictures.set(key, {
    page: copy,
    width,
    height: page.clientHeight,
    scrolled
  });
  for (const old of [...pictures.keys()].slice(0, -MOST)) pictures.delete(old);
}
