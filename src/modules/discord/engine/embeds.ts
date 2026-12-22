import { tryService } from '@/kernel/services';
import { mirror } from '@/mirror';
import { linksIn } from './markdown';
import type { Embed } from './types';

const hostOf = (url: string): string => {
  try {
    return new URL(url).host.replace(/^www\./, '');
  } catch {
    return '';
  }
};
const shorten = (text: string, max: number): string =>
  text.length > max ? `${text.slice(0, max - 1).trimEnd()}…` : text;

/** Open Graph data out of a page's head. Text only: nothing from the page is ever rendered as markup. */
export function readMeta(html: string, url: string): Embed | null {
  const page = new DOMParser().parseFromString(html.slice(0, 400_000), 'text/html');
  const meta = (...names: string[]): string | undefined => {
    for (const name of names) {
      const value = page
        .querySelector(`meta[property="${name}"], meta[name="${name}"]`)
        ?.getAttribute('content')
        ?.trim();
      if (value) return value;
    }
    return undefined;
  };
  const title = meta('og:title', 'twitter:title') ?? page.querySelector('title')?.textContent?.trim();
  const description = meta('og:description', 'twitter:description', 'description');
  const image = meta('og:image', 'og:image:url', 'twitter:image');
  if (!title && !description && !image) return null;
  let imageUrl: string | undefined;
  try {
    imageUrl = image && /^https?:/.test(new URL(image, url).href) ? new URL(image, url).href : undefined;
  } catch {
    imageUrl = undefined;
  }
  return {
    url,
    site: shorten(meta('og:site_name') ?? hostOf(url), 80),
    title: title && shorten(title, 160),
    description: description && shorten(description, 320),
    imageUrl,
    large: meta('twitter:card') === 'summary_large_image',
    color: /^#[0-9a-f]{3,8}$/i.test(meta('theme-color') ?? '') ? meta('theme-color') : undefined,
    provenance: 'mirrored'
  };
}

async function embedFor(url: string): Promise<Embed | null> {
  const host = hostOf(url);
  // Invites and ways to pay have their own card, drawn from this world. Nobody real is asked about them.
  if (
    !host ||
    /^(discord\.gg|discord\.com|paypal\.me|buy\.stripe\.com|invoice\.stripe\.com|wallet\.google\.com)$/.test(
      host
    )
  )
    return null;
  const post = /^https?:\/\/(?:www\.)?(?:x|twitter)\.com\/(\w+)\/status\/([\w-]+)/.exec(url);
  if (post) {
    const own = tryService('social')?.post(post[2]);
    if (own) {
      const author = tryService('social')?.account(own.authorId);
      return {
        url,
        author: {
          name: `${author?.name ?? post[1]} (@${author?.handle ?? post[1]})`,
          iconUrl: author?.avatarUrl
        },
        description: own.text,
        imageUrl: own.media.find(({ kind }) => kind === 'image')?.url,
        large: true,
        color: '#1d9bf0',
        footer: 'X',
        provenance: own.provenance
      };
    }
    const real = /^\d+$/.test(post[2]) ? await mirror.xPost(post[2], post[1]) : null;
    if (!real) return null;
    return {
      url,
      author: { name: `${real.name} (@${real.handle})`, iconUrl: real.avatarUrl },
      description: real.text,
      imageUrl: real.media.find(({ kind }) => kind === 'image')?.url ?? real.card?.imageUrl,
      large: true,
      color: '#1d9bf0',
      footer: 'X',
      provenance: 'mirrored'
    };
  }
  if (/\.(png|jpe?g|gif|webp)(\?|$)/i.test(url))
    return { imageUrl: url, large: true, provenance: 'mirrored' };
  const net = tryService('net');
  try {
    if (net && tryService('web')?.resolve(url).kind === 'deployment') {
      const answer = await net.fetch({ url, method: 'GET', origin: 'app' });
      const embed = answer.status < 400 ? readMeta(answer.body, url) : null;
      return embed && { ...embed, provenance: 'player' };
    }
  } catch {
    return null;
  }
  const page = await mirror.raw(url);
  return page && page.status < 400 && /html/.test(page.contentType)
    ? readMeta(page.body, page.url ?? url)
    : null;
}

export async function embedsFor(text: string): Promise<Embed[]> {
  const found = await Promise.all(linksIn(text).map((url) => embedFor(url).catch(() => null)));
  return found.flatMap((embed) => embed ?? []);
}

/** 'https://discord.gg/abc123' or 'discord.com/invite/abc123' to 'abc123'. */
export function inviteCodesIn(text: string): string[] {
  const codes = [
    ...text.matchAll(/(?:discord\.gg|discord(?:app)?\.com\/invite)\/([\p{L}\p{N}_-]{2,100})/giu)
  ].map(([, code]) => code);
  return [...new Set(codes)];
}
