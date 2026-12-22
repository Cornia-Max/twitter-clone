import { tryService } from '@/kernel/services';
import { currentCompany } from '@/world/company';
import { overlap } from '@/world/journal';
import { change } from './docket';
import { law } from './state';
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

/** The player's things that this case is really about: named in the claim, or clearly the same subject. */
export function touchables(file: LegalCase): Touchable[] {
  if (file.playerIs !== 'defendant') return [];
  const about = `${file.facts} ${file.relief ?? ''} ${file.entries.map(({ text = '' }) => text.slice(0, 600)).join(' ')}`;
  const named = (name: string): boolean => about.toLowerCase().includes(name.toLowerCase());
  const found: Omit<Touchable, 'ref'>[] = [];
  for (const repo of tryService('hub')?.repos({ mine: true }) ?? [])
    if (named(repo.id) || named(repo.id.split('/')[1] ?? repo.id))
      found.push({
        what: `the ${repo.type} ${repo.id} on Hugging Face`,
        touches: { kind: 'repo', ref: `${repo.type}:${repo.id}` }
      });
  const social = tryService('social');
  if (social)
    for (const post of law.get().posts)
      if (overlap(post.text, about) > 0.45 && social.post(post.id))
        found.push({
          what: `the post on X "${post.text.slice(0, 90)}"`,
          touches: { kind: 'post', ref: post.id }
        });
  for (const project of tryService('web')?.projects() ?? []) {
    const hosts = [...project.domains.map(({ name }) => name), project.defaultHost];
    if ([project.name, ...hosts].some(named))
      found.push({ what: `the website ${hosts[0]}`, touches: { kind: 'website', ref: project.id } });
  }
  const company = currentCompany();
  if (company && /name|trade ?mark|brand|confus/i.test(`${file.cause} ${file.relief ?? ''}`))
    found.push({ what: `the name "${company.name}"`, touches: { kind: 'name', ref: company.name } });
  return found.slice(0, 8).map((item, i) => ({ ...item, ref: `t${i + 1}` }));
}

/** Whether it is still there. Null when nobody can tell from outside, and the other side would have to complain. */
export async function stillThere({ kind, ref }: Touch): Promise<boolean | null> {
  switch (kind) {
    case 'repo': {
      const [type, ...id] = ref.split(':');
      const hub = tryService('hub');
      return hub ? hub.repos({ mine: true }).some((r) => r.type === type && r.id === id.join(':')) : null;
    }
    case 'post': {
      const social = tryService('social');
      return social ? !!social.post(ref) : null;
    }
    case 'website': {
      const web = tryService('web');
      return web ? !!web.project(ref) : null;
    }
    case 'name':
      return currentCompany()?.name.trim().toLowerCase() === ref.trim().toLowerCase();
    default:
      return null;
  }
}

/** Platforms follow a court order themselves when the party does not. Returns how, or null when they cannot be made to. */
export async function carryOut({ kind, ref }: Touch): Promise<string | null> {
  switch (kind) {
    case 'post': {
      const social = tryService('social');
      if (!social?.post(ref)) return null;
      social.deletePost(ref);
      return 'X removed the post after it was served with the order.';
    }
    case 'website': {
      const web = tryService('web');
      const project = web?.project(ref);
      if (!web || !project) return null;
      await web.removeProject(ref);
      return `The hosting company took ${project.domains[0]?.name ?? project.defaultHost} offline after it was served with the order.`;
    }
    default:
      return null;
  }
}

export function markDone(caseId: Id, orderId: Id, how: string, at: Ms): void {
  change(caseId, (draft) => {
    const order = draft.orders.find(({ id }) => id === orderId);
    if (order && !order.doneAt) Object.assign(order, { doneAt: at, how });
  });
}
