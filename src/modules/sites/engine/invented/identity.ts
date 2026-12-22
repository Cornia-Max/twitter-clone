import { brain } from '@/brain';
import { mirror } from '@/mirror';
import { svgDataUrl } from '@/ui/safe-svg';
import { actors, getActor, rememberActor } from '@/world/actors';
import { findOrg } from '@/world/orgs';
import { inventedOwner, inventedSite, inventedWeb, siteOf } from '@/world/sites';
import { publicFacts } from './facts';
import type { Id } from '@/contracts/common';

const LOGO = `You draw the mark of an organisation or person as SVG. Answer with one <svg viewBox="0 0 64 64"> and nothing else.
One idea that belongs to this owner and nobody else: a letter treated in a particular way, a thing from their work reduced to a few shapes, a pattern with a reason. It is read at 20 pixels, on white and on black, so: two or three flat colours, thick shapes, no thin lines, no text beyond one or two letters drawn as paths, no gradients, no shadow. The background is a full square or absent. Nothing that resembles the mark of a real company.`;

export async function drawLogo(actorId: Id): Promise<string | null> {
  const actor = getActor(actorId);
  if (!actor || actor.real) return null;
  if (actor.avatarUrl) return actor.avatarUrl;
  const host = siteOf(actorId) ?? '';
  try {
    const svg = await brain.text({
      task: 'sites.logo',
      lane: 'react',
      system: LOGO,
      prompt: publicFacts(actor, host),
      maxTokens: 1500
    });
    const url = svgDataUrl(svg);
    if (!url) return null;
    rememberActor({ ...getActor(actorId)!, avatarUrl: url });
    return url;
  } catch {
    return null;
  }
}

const slugOf = (name: string): string =>
  name
    .normalize('NFKD')
    .toLowerCase()
    .replace(/\b(inc|llc|ltd|gmbh|corp|co|limited|the)\b\.?/g, '')
    .replace(/&/g, 'and')
    .replace(/[^a-z0-9]+/g, '')
    .slice(0, 30);

/** An address that nobody has in reality either. */
export async function openSite(actorId: Id): Promise<string | null> {
  const actor = getActor(actorId);
  if (!actor) return null;
  const known = siteOf(actorId);
  if (known || actor.real) return known ?? null;
  const slug = slugOf(actor.name);
  if (slug.length < 2) return null;
  const endings =
    actor.kind === 'persona'
      ? ['.com', '.net', '.me', '.page', '.blog']
      : ['.com', '.io', '.co', '.net', 'hq.com', '.works', 'group.com'];
  for (const ending of endings) {
    const host = `${slug}${ending}`;
    if (findOrg(host) || inventedSite(host) || inventedOwner(host) || inventedWeb.get().items[host]) continue;
    const status = await mirror.domain(host).catch(() => null);
    if (!status) return null;
    if (status.registered) continue;
    actors.set((s) => {
      const one = s.byId[actorId];
      one.website = `https://${host}`;
      if (one.kind !== 'persona') one.handles.email ??= `hello@${host}`;
    });
    return host;
  }
  return null;
}
