import { currentCompany } from '@/world/company';
import { overlap } from '@/world/journal';
import { findPublished, platformOf, publishedByPlayer } from '@/world/published';
import { change } from './docket';
import { recordLink } from './steps';
import type { Published } from '@/world/published';
import type { CourtOrder, LegalCase } from '@/contracts/law';
import type { Id, Ms } from '@/contracts/common';

/* What a court can order about things that exist here, and how one can see whether it was done. */

type Touch = NonNullable<CourtOrder['touches']>;

export interface Touchable {
  /** Short name for the model: 't1'. */
  ref: string;
  what: string;
  touches: Touch;
}

const KIND: Record<Published['kind'], Touch['kind']> = {
  post: 'post',
  picture: 'post',
  model: 'repo',
  dataset: 'repo',
  app: 'repo',
  code: 'repo',
  website: 'website',
  product: 'sale',
  campaign: 'sale'
};

/** The player's things that this case is really about: named in the claim, or clearly the same subject. */
export function touchables(file: LegalCase): Touchable[] {
  if (file.playerIs !== 'defendant') return [];
  const about = `${file.facts} ${file.relief ?? ''} ${file.entries.map(({ text = '' }) => text.slice(0, 600)).join(' ')}`;
  const named = (name: string): boolean =>
    name.length > 3 && about.toLowerCase().includes(name.toLowerCase());
  const found: Omit<Touchable, 'ref'>[] = publishedByPlayer()
    .filter(({ kind, title, url, shows }) =>
      kind === 'post' || kind === 'picture'
        ? named(url) || overlap(shows, about) > 0.45
        : [url.replace(/^https?:\/\//, ''), title, title.split('/').pop() ?? title].some(named)
    )
    .map(({ kind, title, url, platform, ref }) => ({
      what: `the ${kind} "${title}" on ${platformOf(platform)?.name ?? platform} (${url})`,
      touches: { kind: KIND[kind], ref }
    }));
  const company = currentCompany();
  if (company && /name|trade ?mark|brand|confus/i.test(`${file.cause} ${file.relief ?? ''}`))
    found.push({ what: `the name "${company.name}"`, touches: { kind: 'name', ref: company.name } });
  return found.slice(0, 8).map((item, i) => ({ ...item, ref: `t${i + 1}` }));
}

/** What a judge named, who may write 't1' or 't1: the repository'. */
export const touchedBy = (list: Touchable[], said: string | null | undefined): Touch | undefined => {
  const ref = /\bt\d+\b/i.exec(said ?? '')?.[0].toLowerCase();
  return list.find((item) => item.ref === ref)?.touches;
};

/** Whether it is still there. Null when nobody can tell from outside, and the other side would have to complain. */
export function stillThere({ kind, ref }: Touch): boolean | null {
  if (kind === 'name') return currentCompany()?.name.trim().toLowerCase() === ref.trim().toLowerCase();
  return kind === 'accounts' ? null : !!findPublished(ref);
}

/** Platforms follow a court order themselves when the party does not. Returns how, or null when they cannot be made to. */
export async function carryOut(file: LegalCase, { ref }: Touch, at: Ms): Promise<string | null> {
  const item = findPublished(ref);
  const platform = item && platformOf(item.platform);
  if (!item || !platform) return null;
  const gone = await platform.takeDown(ref, {
    reason: 'court',
    by: file.docket ? `${file.title}, ${file.docket}` : file.title,
    at,
    noticeUrl: recordLink(file)
  });
  return gone ? `${platform.name} took ${item.url} offline after it was served with the order.` : null;
}

export function markDone(caseId: Id, orderId: Id, how: string, at: Ms): void {
  change(caseId, (draft) => {
    const order = draft.orders.find(({ id }) => id === orderId);
    if (order && !order.doneAt) Object.assign(order, { doneAt: at, how });
  });
}
