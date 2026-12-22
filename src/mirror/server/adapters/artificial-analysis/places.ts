import type { Flight, Props, Value } from '../flight';
import { escape } from './html';
import { recordsIn } from './sources';

/** What the page's script needs to know to move around in it. */
export interface Places {
  /** The icon of every category of the home page. */
  categories: string[];
  languages: { name: string; href: string; isChosen: boolean }[];
}

const LANGUAGES = ['en', 'es', 'zh', 'de', 'ko', 'ja', 'pt'];
const nameOf = (language: string): string => {
  const name = new Intl.DisplayNames(language, { type: 'language' }).of(language) ?? language;
  return name.charAt(0).toLocaleUpperCase(language) + name.slice(1);
};

/** An icon as it stands in the data of the page: a list of shapes with their attributes. */
function iconOf(element: Value): string {
  const { iconNode } = (Array.isArray(element) ? element[3] : {}) as Props;
  const shapes = (iconNode ?? []) as [tag: string, attributes: Record<string, string>][];
  const drawn = shapes.map(([tag, attributes]) => {
    const given = Object.entries(attributes).filter(([name]) => name !== 'key');
    return `<${tag} ${given.map(([name, value]) => `${name}="${escape(value)}"`).join(' ')}/>`;
  });
  return `<svg viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="2" stroke-linecap="round" stroke-linejoin="round" class="h-4 w-4 shrink-0" aria-hidden="true">${drawn.join('')}</svg>`;
}

export function fillPlaces(document: Document, flight: Flight, path: string): Places {
  // The server shows one of the four parts of the home page, and presses the others flat.
  const bar = document.querySelector('.sticky.z-40');
  for (const panel of bar?.parentElement?.querySelectorAll('[class*="--anchor-offset:140px"]') ?? []) {
    panel.setAttribute('data-aa-category', '');
    if (!panel.hasAttribute('inert')) continue;
    panel.removeAttribute('inert');
    panel.setAttribute('hidden', '');
    panel.classList.remove('relative', 'invisible', 'h-0', 'overflow-clip');
  }
  document
    .querySelector('[role=region][data-state=open]')
    ?.parentElement?.parentElement?.setAttribute('data-aa-single', '');

  const tabs = flight.components().find(({ name }) => name === 'HomeCategoryTabs')?.props.tabs;
  const language = document.documentElement.lang || 'en';
  const plain = LANGUAGES.includes(path.split('/')[1]) ? path.slice(3) || '/' : path;
  return {
    categories: recordsIn(tabs).map(({ icon }) => iconOf(flight.read(icon))),
    languages: LANGUAGES.map((one) => ({
      name: nameOf(one),
      href: one === 'en' ? plain : `/${one}${plain === '/' ? '' : plain}`,
      isChosen: one === language
    }))
  };
}
