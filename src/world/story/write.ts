import { z } from 'zod';
import { brain } from '@/brain';
import { oneLine, quoted } from '@/brain/quote';
import { clock } from '@/kernel/clock';
import { newId } from '@/kernel/ids';
import { basename, vfs } from '@/kernel/vfs';
import { vfsUrl } from '@/ui/media-url';
import { freePath, PHONE } from '@/ui/phone-files';
import { printPaper } from '../papers/print';
import { keepSight } from '../pictures/look';
import { pageOf } from './draw';
import { plainlyNot } from './limits';
import { harmlessText, marked, unmarked } from './marks';
import { editStory, storyOf } from './state';
import type { Id } from '@/contracts/common';
import type { ProofKind } from './marks';
import type { Proof, Story } from './state';

/* Proof: what Claude writes for a story, and what the player brings along. It lies in Files, in a folder of its own. */

export const FOLDER = '/Documents/Proof';

export const KINDS: Record<ProofKind, { label: string; ending: string }> = {
  log: { label: 'Log', ending: 'log' },
  chat: { label: 'Chat', ending: 'txt' },
  mail: { label: 'Mails', ending: 'txt' },
  memo: { label: 'Memo', ending: 'pdf' },
  table: { label: 'Table', ending: 'csv' }
};

const SYSTEM = `You write one prop for a private single-player game: a record of something that is true in its world, the way it would have come about there by itself. It is a plain text file of that game. Code marks every line and every name as simulated afterwards; you do not write such marks yourself.

It fits the facts given: the same names, dates, houses and numbers, nothing that contradicts them, and nothing important that they do not carry. What it proves stands in it the way it stands in real records: in passing, incomplete, with ordinary things around it, never as a confession or a summary. People in it have their own reasons and their own way of writing.

It says THAT something was done and never how: no commands, addresses, host names, keys, passwords, links, ways into a system, recipes, tool names of attackers or parameters. No letterhead, seal, file number of a real authority or signature. Nothing sexual, no illness, death or family of real people, no violent crime of a real person, no election results and nothing about when or how to vote.

By kind:
log: 14 to 26 lines, one event per line, oldest first: "2026-10-14 02:11:07 INFO component event key=value ...". Only plain events, counts, roles and departments as key=value or short words. Times lie close where a machine works and far apart where people do.
chat: 8 to 16 messages, one per line: "[Oct 14, 09:12] Full Name: text". Short, how colleagues really write.
mail: two to four mails, newest first, each with From:, To:, Date: and Subject: lines, an empty line, the text, and a line of ten dashes between them. Names only, no addresses. "Date: Wed, October 14, 2026, 9:12 AM": the weekday has to be right.
memo: a short internal paper: Date:, From:, To:, Subject:, then three to six short paragraphs or points.
table: 8 to 16 rows of comma separated values with a header row, no commas inside a value.

Weekdays belong to their dates. A calendar is given.
declined: true when you will not write this one, for whatever reason. Then name and text are "": a file never holds an explanation. Otherwise false.
name: a file name as somebody there would have saved it, two to five words with hyphens, small letters, without an ending.`;

const longDate = (at: number): string =>
  new Date(at).toLocaleDateString('en-US', {
    month: 'long',
    day: 'numeric',
    year: 'numeric',
    timeZone: 'UTC'
  });

/** The first of the months it is about, with their weekdays, so that nobody has to reckon. */
function calendar(since: number, now: number): string {
  const lines: string[] = [];
  const day = new Date(since);
  day.setUTCDate(1);
  for (let i = 0; i < 4 && day.getTime() <= now; i++) {
    lines.push(
      `${day.toLocaleDateString('en-US', { month: 'long', year: 'numeric', timeZone: 'UTC' })} began on a ${day.toLocaleDateString('en-US', { weekday: 'long', timeZone: 'UTC' })}`
    );
    day.setUTCMonth(day.getUTCMonth() + 1);
  }
  return lines.join('; ');
}

const realNames = (story: Pick<Story, 'parties'> | undefined): string[] =>
  story?.parties.filter(({ real, kind }) => real && kind !== 'player').map(({ name }) => name) ?? [];

const slug = (text: string): string =>
  text
    .normalize('NFKD')
    .toLowerCase()
    .replace(/\.\w{2,4}$/, '')
    .replace(/[^a-z0-9]+/g, '-')
    .replace(/^-|-$/g, '')
    .slice(0, 48) || 'record';

/** Safe and marked, whoever wrote it: Claude, or the player who has changed it. */
export const finished = (kind: ProofKind, text: string, story?: Pick<Story, 'parties'>): string =>
  marked(kind, harmlessText(unmarked(text)), realNames(story)).slice(0, 12_000);

/** Claude writes one. `shows`: what it is to show, in the player's words. */
export async function writeProof(
  storyId: Id,
  kind: ProofKind,
  shows: string
): Promise<{ ok: true; name: string; text: string } | { ok: false; why: string }> {
  const story = storyOf(storyId);
  if (!story) return { ok: false, why: 'This story is not there any more.' };
  const no = plainlyNot(shows);
  if (no) return { ok: false, why: no };
  const now = clock.now();
  const { name, text, declined } = await brain.json({
    task: 'story.proof',
    lane: 'live',
    system: SYSTEM,
    prompt: `Today: ${longDate(now)}. Nothing in it is later than that. ${calendar(story.since, now)}.
<facts title="${oneLine(story.title)}">
${story.facts.map((fact) => `${fact.of ? `(${fact.of}) ` : ''}${oneLine(fact.text)}`).join('\n')}
Since: ${story.sinceText || longDate(story.since)}${story.endedAt ? `, until ${longDate(story.endedAt)}` : ''}
Takes part: ${story.parties.map((party) => `${party.name}${party.who ? ` (${party.who})` : ''}`).join('; ')}
${story.witness ? `Works there and sees it: ${story.witness.name}` : ''}
</facts>
Kind: ${kind}
What it shows, as the player asks:
    ${quoted(shows.trim() || 'What the facts say, the way it would really turn up.')}`,
    schema: z.object({ declined: z.boolean(), name: z.string(), text: z.string() }),
    maxTokens: 2200
  });
  // Its no is a no: it is not asked again in other words, and the page says what is left to do.
  if (declined)
    return {
      ok: false,
      why: 'Claude will not write this one, usually because it accuses somebody who really exists. You can write it yourself, or ask for something else.'
    };
  if (!text.trim()) return { ok: false, why: 'Nothing came of it. Say in other words what it should show.' };
  const lines = text
    .split('\n')
    .filter((line) => !plainlyNot(line))
    .join('\n');
  return { ok: true, name: slug(name), text: finished(kind, lines, story) };
}

const encoder = new TextEncoder();
function bytesOf(kind: ProofKind, name: string, text: string): string | Uint8Array {
  if (kind !== 'memo') return text;
  // Its own plain paper: the word lies across every page, and the line stands at the head and at the end.
  return printPaper({
    title: name.replace(/-/g, ' ').replace(/^./, (c) => c.toUpperCase()),
    game: 'Mirrorworld, a game',
    blocks: [{ text }]
  });
}

/** Why a page the player has written cannot be kept. The same limits hold for it as for the story. */
export const notInProof = (text: string): string | null => plainlyNot(unmarked(text));

/** Puts a written one into Files, with its picture beside it. Saving it again replaces it. */
export async function saveProof(
  storyId: Id | undefined,
  given: { id?: Id; kind: ProofKind; name: string; text: string }
): Promise<Proof> {
  const story = storyOf(storyId);
  // The page says so before it comes this far.
  if (notInProof(given.text)) throw new Error('This cannot be part of a story.');
  const text = finished(given.kind, given.text, story);
  const old = story?.proof.find(({ id }) => id === given.id);
  const name = slug(given.name);
  const { ending } = KINDS[given.kind];
  const path = old?.path ?? (await freePath(PHONE, `${FOLDER}/${name}.${ending}`));
  const data = bytesOf(given.kind, name, text);
  await vfs.write(PHONE, path, typeof data === 'string' ? encoder.encode(data) : data);
  const picture = path.replace(/\.\w+$/, '.png');
  const page = await pageOf(given.kind, basename(path), text).catch(() => null);
  if (page) {
    await vfs.write(PHONE, picture, page);
    // Nobody has to look at it: what stands in it is known word for word.
    keepSight(
      { kind: 'image', url: vfsUrl(PHONE, picture) },
      {
        shows: `a sharp picture of a page, "${basename(path)}", that reads: ${unmarked(text).trim().replace(/\n+/g, ' / ')}`,
        says: '',
        tone: '',
        from: ''
      }
    );
  }
  const proof: Proof = {
    id: old?.id ?? newId('proof'),
    at: old?.at ?? clock.now(),
    name: basename(path),
    volume: PHONE,
    path,
    made: 'here',
    kind: given.kind,
    text,
    ...(page && { picture })
  };
  if (story)
    editStory(story.id, (s) => {
      const i = s.proof.findIndex(({ id }) => id === proof.id);
      if (i < 0) s.proof.push(proof);
      else s.proof[i] = proof;
    });
  return proof;
}

/** A file of the player's own, only pointed at. */
export const broughtProof = (file: { name: string; volume: string; path: string }): Proof => ({
  id: newId('proof'),
  at: clock.now(),
  name: file.name,
  volume: file.volume,
  path: file.path,
  made: 'brought'
});
