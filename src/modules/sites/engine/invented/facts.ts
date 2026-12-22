import { actors, getActor } from '@/world/actors';
import { holdingOf } from '@/world/holdings';
import { readJournal } from '@/world/journal';
import { inHomeTime } from '@/world/brief';
import { currentCompany } from '@/world/company';
import { inventedSite, inventedWeb, placeOf } from '@/world/sites';
import type { Actor } from '@/contracts/actors';

const ownDomain = (actor: Actor, host: string): boolean =>
  !!actor.website && placeOf(actor.website).host === host;

/** 'janedoe.com' is Jane Doe's own, 'brightforge.io' somebody she works for. */
const namesake = ({ name }: Actor, host: string): boolean => {
  const last =
    name
      .toLowerCase()
      .normalize('NFKD')
      .split(/\s+/)
      .at(-1)
      ?.replace(/[^a-z]/g, '') ?? '';
  return (
    last.length > 2 &&
    host
      .replace(/[^a-z.]/g, '')
      .split('.')[0]
      .includes(last)
  );
};

/** A person whose address is there but whose own site it is not works for whoever runs it. */
export const isStaff = (actor: Actor, host: string): boolean =>
  (actor.kind === 'persona' || actor.kind === 'public_figure') &&
  !ownDomain(actor, host) &&
  !namesake(actor, host);

/** What the public may know about the owner of an invented site: never what they told somebody in private. */
export function publicFacts(owner: Actor, host: string): string {
  const staff = Object.values(actors.get().byId)
    .filter(
      (actor) =>
        actor.id !== owner.id && !actor.real && actor.handles.email?.toLowerCase().endsWith(`@${host}`)
    )
    .slice(0, 6);
  const { business, control } = holdingOf(owner.id) ?? {};
  const employed = isStaff(owner, host);
  const said = inventedSite(host) ? [] : (inventedWeb.get().said?.[host] ?? []);
  const lines = [
    employed
      ? `The site belongs to the organisation at ${host}. Its name follows from the people below and the address.`
      : `Name: ${owner.name}`,
    !employed && owner.kind === 'persona' && 'A private person; this is their own site.',
    !employed && owner.occupation && `Work: ${owner.occupation}`,
    !employed &&
      (owner.headline ?? owner.bio) &&
      `About: ${[owner.headline, owner.bio].filter(Boolean).join('. ')}`,
    !employed && owner.location && `Place: ${owner.location}`,
    !employed && owner.interests.length && `Interests: ${owner.interests.join(', ')}`,
    !employed && `Tone: ${owner.voice}`,
    business &&
      `Business: ${business.description}. Sector: ${business.sector}.${business.foundedYear ? ` Founded ${business.foundedYear}.` : ''} About ${business.staff} people. Built with ${business.techStack.slice(0, 5).join(', ')}.`,
    ...said,
    control && `Belongs to ${currentCompany()?.name ?? 'a new owner'} now.`,
    ...[...(employed ? [owner] : []), ...staff].map(
      ({ name, headline, occupation, location }) =>
        `Works there: ${name}${headline || occupation ? `, ${headline || occupation}` : ''}${location ? ` (${location})` : ''}`
    ),
    ...readJournal({ actorId: owner.id, limit: 30 })
      .entries.filter((entry) => entry.public)
      .slice(0, 6)
      .map(({ at, text }) => `${inHomeTime(at, { dateStyle: 'medium' })}: ${text}`)
  ];
  return lines.filter(Boolean).join('\n');
}

export const mailOf = (ownerId: string, host: string): string => {
  const known = getActor(ownerId)?.handles.email;
  return known?.includes('@') ? known : `hello@${host}`;
};
