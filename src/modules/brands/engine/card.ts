import { oneLine } from '@/brain/quote';
import { isHelpDesk } from '@/world/desks';
import { knownFor } from '@/world/fame';
import { officeCard } from '@/world/governments/voice';
import { readJournal } from '@/world/journal';
import { standpoint } from '@/world/partners';
import { insideMark } from '@/world/story/door';
import type { Actor } from '@/contracts/actors';
import type { Id } from '@/contracts/common';
import type { XAccount } from '@/contracts/social';
import type { Guest } from './choose';

export interface Present extends Guest {
  actor: Actor;
  account: XAccount;
}

/** Many a brand's profile reads like that of a person. Whoever stands on our list as a company is one. */
export const isCompany = ({ actor, listener }: Pick<Present, 'actor' | 'listener'>): boolean =>
  listener ? !listener.person : actor.kind === 'org' || actor.kind === 'service';

const WHY: Record<Guest['why'], string> = {
  addressed: 'ADDRESSED: the player turns to this account',
  named: 'NAMED in the text without an @',
  rival: 'OPPONENT of a company this post is about, was not asked',
  passing: 'PASSING BY, was not asked',
  house: 'SAME HOUSE: an account of a company the player runs, kept by colleagues'
};

const feels = (sentiment: number): string =>
  sentiment < -25
    ? 'cannot stand them'
    : sentiment < -8
      ? 'is wary of them'
      : sentiment < 15
        ? 'has no feelings for them either way'
        : sentiment < 45
          ? 'likes them'
          : 'is a real fan of them';

/** Below this a company is a name one has to explain. */
const WELL_KNOWN = 500_000;
const nameOfCompany = (author: XAccount): Id | undefined => author.companyId?.replace(/^co:/, '');
/** The account speaks for a company everybody has heard of, not for the player. */
export const isBig = (author: XAccount): boolean => !!author.companyId && author.followers >= WELL_KNOWN;

/** What somebody knows about whoever wrote the post. Everybody has heard of Anthropic; nobody has of a new account. */
function knows(actor: Actor, author: XAccount, runs: XAccount[]): string {
  const { relation } = actor;
  const met = relation.familiarity >= 3 || relation.notes.length > 0;
  if (isBig(author)) {
    const known = knownFor(nameOfCompany(author)!, author.name);
    return `${author.name}: ${known || `everybody here knows ${author.name}`}. ${met ? `This account ${feels(relation.sentiment)}.` : ''}`;
  }
  const known = runs.filter(isBig).map(({ name }) => name);
  if (known.length)
    return `The player: runs ${known.join(' and ')}, as everybody knows who follows the news, and writes here under their own name.${met ? ` This account ${feels(relation.sentiment)}.` : ''}`;
  return met
    ? `The player: has come across them before and ${feels(relation.sentiment)}.`
    : 'The player: somebody they have not come across before. That is nothing to remark on.';
}

/** Their own words, without what they write under complaints: worlds saved long ago still have those among the samples. */
function samplesOf({ voice }: Actor): string {
  const samples = [...voice.matchAll(/"([^"]+)"/g)].map(([, text]) => text);
  if (!samples.length) return voice;
  const own = [...new Set(samples)].filter((text) => text.trim().length > 8 && !isHelpDesk(text));
  return own.map((text) => `"${text}"`).join(' / ');
}

/** Who has the post in front of them: what the public knows of them, how they talk, and what they remember. */
export function cardOf(guest: Present, author: XAccount, runs: XAccount[] = []): string {
  const { handle, why, speaks, turn, listener, actor, account } = guest;
  const office = officeCard(actor);
  const samples = samplesOf(actor);
  const lived = readJournal({ actorId: actor.id, everything: true, limit: 3 }).entries;
  const notes = actor.relation.notes.slice(-5).map(({ text }) => text);
  return [
    `@${handle}: ${WHY[why]}.${speaks ? ' SPEAKS.' : ''}${turn > 1 ? ` Has already answered ${turn - 1} times in this conversation.` : ''}`,
    `${account.name}, ${isCompany(guest) ? `a company${listener ? ` (${listener.line})` : ''}` : 'a person'}, real, simulated here. ${account.followers.toLocaleString('en-US')} followers.${account.bio ? ` Profile: ${account.bio}` : ''}`,
    ...office,
    listener?.manner && !office.length && `Known for: ${listener.manner}`,
    !!samples && `Lately wrote: ${samples}`,
    knows(actor, author, runs),
    standpoint(actor.id),
    insideMark(actor),
    notes.length > 0 && `Remembers: ${notes.join(' / ')}`,
    lived.length > 0 && `Took part in: ${lived.map(({ text }) => text.slice(0, 160)).join(' / ')}`
  ]
    .filter((line): line is string => !!line)
    .map(oneLine)
    .join('\n');
}
