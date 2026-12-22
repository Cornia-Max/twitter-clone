import { clock } from '@/kernel/clock';
import { mirror } from '@/mirror';
import { getActor } from '@/world/actors';
import { frontOf, keepFront, placeOf } from '@/world/sites';
import { documentOf, localCss } from './invented/shell';
import { dataUrl, pixelsOfUrl } from './pictures';
import { tone, withoutBackdrop } from './pixels';
import { escapeText } from './plan';
import type { SiteFront } from '@/contracts/sites';

/* Some real sites cannot be shown in another browser: they are empty without their programs, or refuse visitors that
   are not one of the big browsers. When their owner puts a partner on such a front page, this is the page it goes on: what
   the site says about itself in its head (or, where even that is refused, what an encyclopedia says), in its colours. */

/** What a page says about itself without running anything. */
export interface Said {
  title: string;
  description: string;
  image?: string;
  icon?: string;
  color?: string;
  /** Links to its own pages, as in a menu. */
  menu: { text: string; url: string }[];
}

const NAV_WORDS = /^[\p{L}\p{N}][\p{L}\p{N} &+/'-]{1,22}$/u;

/** Reads the head of a document. It is only parsed, nothing in it runs or loads. */
export function saidBy(html: string, url: string): Said {
  const page = new DOMParser().parseFromString(html, 'text/html');
  const meta = (...names: string[]): string => {
    for (const name of names) {
      const found = page
        .querySelector(`meta[property="${name}"], meta[name="${name}"]`)
        ?.getAttribute('content')
        ?.trim();
      if (found) return found;
    }
    return '';
  };
  const absolute = (address: string | null | undefined): string | undefined => {
    if (!address) return undefined;
    try {
      const found = new URL(address, url);
      return /^https:|^data:image\//.test(found.href) ? found.href : undefined;
    } catch {
      return undefined;
    }
  };
  const icons = [...page.querySelectorAll('link[rel~="icon" i], link[rel="apple-touch-icon" i]')].sort(
    (a, b) => rank(b) - rank(a)
  );
  const { host } = new URL(url);
  const menu = new Map<string, string>();
  for (const a of page.querySelectorAll('nav a[href], header a[href]')) {
    const text = (a.textContent ?? '').replace(/\s+/g, ' ').trim();
    const to = absolute(a.getAttribute('href'));
    if (to && NAV_WORDS.test(text) && new URL(to).host === host && !menu.has(text)) menu.set(text, to);
  }
  return {
    title: meta('og:title', 'twitter:title') || page.title.trim(),
    description: meta('og:description', 'description', 'twitter:description'),
    image: absolute(meta('og:image', 'twitter:image') || undefined),
    icon: absolute(icons[0]?.getAttribute('href')),
    color: meta('theme-color') || undefined,
    menu: [...menu].slice(0, 6).map(([text, to]) => ({ text, url: to }))
  };
}

const bareHost = (url: string): string => {
  try {
    return new URL(url).hostname.replace(/^www\./, '');
  } catch {
    return '';
  }
};

/**
 * What a search engine shows of the front page of a site that turned us away. With `star`, only when it speaks of them:
 * an address with the name of a star in it may belong to anybody.
 */
export function saidInSearch(
  results: { url: string; title: string; snippet: string }[],
  host: string,
  star?: string
): Said | undefined {
  const hit = results.find(
    ({ url }) => bareHost(url) === bareHost(`https://${host}`) && /^\/?$/.test(new URL(url).pathname)
  );
  if (!hit || (star && !`${hit.title} ${hit.snippet}`.toLowerCase().includes(star.toLowerCase())))
    return undefined;
  // A snippet is cut off somewhere; what is left are its whole sentences.
  const cut = hit.snippet.replace(/\s*(\.{2,}|…)\s*$/, '');
  const whole = cut === hit.snippet ? cut : (/^[\s\S]*[.!?](?=\s)/.exec(cut)?.[0] ?? cut);
  return { title: hit.title, description: whole.trim(), menu: [] };
}

/** Drawings are sharp at every size, a touch icon is large, the rest is made for a tab. */
const rank = (icon: Element): number =>
  /svg/.test(`${icon.getAttribute('type')} ${icon.getAttribute('href')}`)
    ? 1000
    : /apple/.test(icon.getAttribute('rel') ?? '')
      ? 180
      : Number.parseInt(icon.getAttribute('sizes') ?? '16', 10) || 16;

/** 'Acme | Clouds for everybody' and 'Clouds for everybody - Acme' say one thing besides the name. */
export function sloganIn(title: string, name: string): string {
  const parts = title.split(/\s+[|–—·:-]\s+|:\s+/).map((part) => part.trim());
  const plain = (text: string): string => text.toLowerCase().replace(/[^\p{L}\p{N}]/gu, '');
  const rest = parts.filter((part) => part && plain(part) !== plain(name) && !/^home( ?page)?$/i.test(part));
  return rest.sort((a, b) => b.length - a.length)[0] ?? '';
}

const sentences = (text: string, most: number): string => {
  let kept = '';
  for (const sentence of text.replace(/\s+/g, ' ').match(/[^.!?]+[.!?]+(?=\s|$)|[^.!?]+$/g) ?? []) {
    if (kept && kept.length + sentence.length > most) break;
    kept += sentence;
  }
  return kept.trim().slice(0, most + 200);
};

const luminance = ([r, g, b]: number[]): number => (r * 299 + g * 587 + b * 114) / 255_000;
const CSS_COLOR = /^(#[\da-f]{3}(?:[\da-f]{3})?|rgba?\([\d\s.,%/]+\))$/i;

export interface FrontFacts {
  host: string;
  name: string;
  said?: Said;
  /** What a star says about themselves in their public profile, and where that is. */
  own?: { bio: string; url: string; handle: string };
  /** From the encyclopedia. */
  about?: { extract: string; url: string };
  icon?: string;
  /** Colour of the mark. */
  color?: string;
  dark: boolean;
  onColor: string;
  picture?: string;
}

/** The page itself. Every text is one that stands there really or in the encyclopedia that is named. */
export function frontFrom(facts: FrontFacts, at: number): SiteFront {
  const { host, name, said, own, about, icon, picture, dark, onColor } = facts;
  const color = facts.color && CSS_COLOR.test(facts.color) ? facts.color : dark ? '#ffffff' : '#111111';
  const [back, ink] = dark ? ['#0b0b0c', '#f4f4f5'] : ['#ffffff', '#16181d'];
  const text = escapeText;
  const slogan = sloganIn(said?.title ?? '', name) || name;
  const lead = said?.description && said.description !== slogan ? said.description : '';
  const extract = about ? sentences(about.extract, 620) : '';
  const first = lead || own?.bio || sentences(extract, 220);
  const more = extract && extract !== first ? extract : '';
  const home = `https://${host}/`;
  const go = said?.menu[0] ?? (own ? { text: `@${own.handle}`, url: own.url } : { text: name, url: home });
  return {
    title: said?.title || name,
    css: localCss(`
*{box-sizing:border-box}
body{margin:0;background:${back};color:${ink};font:17px/1.6 Inter,"Helvetica Neue",Arial,system-ui,sans-serif;-webkit-font-smoothing:antialiased}
a{color:inherit;text-decoration:none}
header{display:flex;align-items:center;gap:28px;padding:18px 28px;border-bottom:1px solid ${dark ? '#ffffff1a' : '#0000001a'}}
header .home{display:flex;align-items:center;gap:11px;font-weight:650;font-size:19px;letter-spacing:-.01em;white-space:nowrap}
header .home img{width:30px;height:30px;object-fit:contain;border-radius:7px}
header nav{display:flex;gap:22px;font-size:15px;opacity:.8;overflow:hidden}
main{max-width:1080px;margin:0 auto;padding:0 28px}
.top{padding:84px 0 56px;max-width:820px}
h1{margin:0 0 20px;font-size:clamp(34px,6vw,60px);line-height:1.08;letter-spacing:-.025em;font-weight:680;text-wrap:balance}
.top p{margin:0 0 30px;font-size:clamp(17px,2.2vw,21px);line-height:1.5;opacity:.78}
.go{display:inline-block;padding:13px 24px;border-radius:10px;background:${color};color:${onColor};font-weight:600;font-size:16px}
.shot{display:block;width:100%;max-height:520px;object-fit:cover;border-radius:18px;margin:0 0 64px}
section.about{padding:52px 0 76px;border-top:1px solid ${dark ? '#ffffff1a' : '#0000001a'}}
h2{margin:0 0 14px;font-size:28px;letter-spacing:-.015em;line-height:1.2}
section.about p{margin:0 0 12px;max-width:720px}
.small{font-size:13.5px;opacity:.6}
footer{padding:30px 28px 44px;border-top:1px solid ${dark ? '#ffffff1a' : '#0000001a'};font-size:14px;opacity:.7}
@media(max-width:640px){header{padding:14px 20px}header nav{display:none}main{padding:0 20px}.top{padding:52px 0 40px}.shot{border-radius:12px;margin-bottom:44px}footer{padding:26px 20px 60px}}`),
    header: `<header><a class="home" href="${text(home)}">${icon ? `<img src="${text(icon)}" alt="">` : ''}<span>${text(name)}</span></a>${
      said?.menu.length
        ? `<nav>${said.menu.map((one) => `<a href="${text(one.url)}">${text(one.text)}</a>`).join('')}</nav>`
        : ''
    }</header>`,
    main: `<main><section class="top"><h1>${text(slogan)}</h1>${first ? `<p>${text(first)}</p>` : ''}<a class="go" href="${text(go.url)}">${text(go.text)}</a></section>${
      picture ? `<img class="shot" src="${text(picture)}" alt="${text(name)}">` : ''
    }${
      more && about
        ? `<section class="about"><h2>About ${text(name)}</h2><p>${text(more)}</p><p class="small">From <a href="${text(about.url)}">Wikipedia</a></p></section>`
        : ''
    }</main>`,
    footer: `<footer><span>© ${new Date(at).getFullYear()} ${text(name)}</span></footer>`,
    ...(icon && { icon }),
    ...(facts.color && CSS_COLOR.test(facts.color) && { themeColor: facts.color }),
    at
  };
}

/** A picture small enough to live in a saved world. */
async function small(url: string, side: number): Promise<string | undefined> {
  const image = await pixelsOfUrl(url, side);
  if (!image) return undefined;
  const canvas = document.createElement('canvas');
  canvas.width = image.width;
  canvas.height = image.height;
  canvas
    .getContext('2d')
    ?.putImageData(new ImageData(new Uint8ClampedArray(image.data), image.width, image.height), 0, 0);
  return canvas.toDataURL('image/webp', side > 300 ? 0.8 : 0.92);
}

const hex = (rgb: number[]): string =>
  `#${rgb.map((c) => Math.round(c).toString(16).padStart(2, '0')).join('')}`;

/**
 * The page that stands in for the front of a site, made on first use. `refused`: the site turned our visit away, so it
 * is not asked again and only others are quoted.
 */
export async function makeFront(host: string, byId: string, refused: boolean): Promise<SiteFront> {
  const known = frontOf(host);
  // One that says nothing was made while nobody answered, so it gets another chance.
  if (known && /<p>/.test(known.main)) return known;
  const { host: place } = placeOf(host);
  const actor = getActor(byId);
  const name = actor?.name ?? place;
  const url = `https://${place}/`;
  const answer = refused ? null : await mirror.raw(url);
  const star = actor?.kind === 'public_figure' && actor.real ? actor : undefined;
  let said = answer?.status === 200 && !answer.encoding ? saidBy(answer.body, answer.url ?? url) : undefined;
  if (!said?.description) {
    const found = saidInSearch(await mirror.webSearch(place).catch(() => []), place, star?.name);
    said = said ? { ...said, description: found?.description ?? '' } : found;
  }
  const wiki = await mirror.wikiSummary(name.replace(/\s*\([^)]*\)$/, ''));
  // The encyclopedia knows many things of one name; only an article about somebody like this is about them.
  const about = wiki?.extract.toLowerCase().includes(name.toLowerCase().split(' ')[0]) ? wiki : undefined;
  const face = star?.avatarUrl;
  const iconSource =
    (said?.icon && (await dataUrl(said.icon))) ||
    (face && (await dataUrl(face))) ||
    (await dataUrl(mirror.faviconUrl(place, 128)));
  const icon = iconSource ? await small(iconSource, 128) : undefined;
  const pixels = icon ? await pixelsOfUrl(icon, 96) : null;
  const mark = pixels && tone(withoutBackdrop(pixels));
  const theme = said?.color && CSS_COLOR.test(said.color) ? said.color : undefined;
  const themeRgb =
    theme && /^#[\da-f]{6}$/i.test(theme) ? [1, 3, 5].map((i) => parseInt(theme.slice(i, i + 2), 16)) : null;
  const dark = !!themeRgb && luminance(themeRgb) < 0.18;
  const colour =
    mark && mark.colourful > 0.1
      ? mark.color
      : themeRgb && luminance(themeRgb) < 0.85 && !dark
        ? themeRgb
        : null;
  const front = frontFrom(
    {
      host: place,
      name,
      said,
      ...(star?.bio &&
        star.handles.x && {
          own: {
            // The last line of a profile is often a bare address.
            bio: star.bio
              .replace(/https?:\/\/\S+/g, '')
              .replace(/\s+/g, ' ')
              .trim(),
            url: `https://x.com/${star.handles.x}`,
            handle: star.handles.x
          }
        }),
      about: about ? { extract: about.extract, url: about.url } : undefined,
      icon,
      color: colour ? hex(colour) : undefined,
      dark,
      onColor: colour ? (luminance(colour) > 0.62 ? '#111111' : '#ffffff') : dark ? '#111111' : '#ffffff',
      picture: said?.image ? await small(said.image, 1000) : undefined
    },
    clock.now()
  );
  keepFront(place, front);
  return front;
}

/** The stand-in as a document for the sandbox. */
export const documentOfFront = (host: string, front: SiteFront): string =>
  documentOf(
    { ...front, fonts: '', bodyClass: '' },
    { url: `https://${host}/`, title: front.title, css: '', main: front.main }
  );

export function standIn(host: string): string | null {
  const front = frontOf(host);
  return front ? documentOfFront(placeOf(host).host, front) : null;
}
