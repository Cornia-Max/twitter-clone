import { bus } from '@/kernel/bus';
import { clock, DAY, HOUR, MINUTE } from '@/kernel/clock';
import { newId } from '@/kernel/ids';
import { chaos, clamp } from '@/kernel/rng';
import { cancelTask, onTask, pendingTasks, schedule } from '@/kernel/scheduler';
import { tryService } from '@/kernel/services';
import { actors, getActor, rememberActor } from '../actors';
import { officeOf } from '../governments';
import { headlines, publishHeadline } from '../headlines';
import { journal, record } from '../journal';
import { FIRST_NAMES, LAST_NAMES } from '../names';
import { persona, personaAvatar } from '../personas';
import { playerName } from '../player';
import { isAbout } from './match';
import { isOld } from './read';
import { editStory, holds, isOut, matterOf, stories, storyOf } from './state';
import { isPlayersOwn, knowers, settle } from './who';
import type { Id, Ms, Unsubscribe } from '@/contracts/common';
import type { SaidModel } from '@/contracts/race';
import type { Draft, Fact, Proof, Reading, Story } from './state';

declare module '@/kernel/scheduler' {
  interface TaskMap {
    /** Somebody who knows a secret thinks about it again. */
    'story.stirs': { storyId: Id; round: number };
  }
}

/*
 * From the moment it is true the world goes on by itself. This file says to those it concerns that it is so, at the pace
 * at which such things get around, and leaves everything they do to the engines of this world.
 */

const keyOf = (id: Id): string => `story:${id}`;

/** The matter in at most 400 characters, for the memory of the world. */
export const inShort = (story: Pick<Story, 'facts' | 'sinceText'>, most = 380): string => {
  let text = '';
  for (const { text: one } of matterOf(story.facts))
    if (`${text} ${one}`.length <= most) text = `${text} ${one}`.trim();
  return text || story.facts[0]?.text.slice(0, most) || '';
};

const aboutPlayer = (story: Story): boolean =>
  story.parties.some(({ kind, name }) => kind === 'player' || isPlayersOwn(name));

/** Writes it into the memory of the world. */
function remember(story: Story): void {
  const old = story.entryId;
  if (old) journal.set((s) => void (s.entries = s.entries.filter(({ id }) => id !== old)));
  // The memory of a house is read to everybody who works there or writes to it. Those of them who know are told at the door.
  const who = knowers(story).filter((id) => isOut(story) || getActor(id)?.kind !== 'org');
  const entryId =
    story.known === 'me'
      ? undefined
      : record({
          text: inShort(story),
          who,
          public: isOut(story),
          weight: clamp(Math.max(story.size, who.length ? 0.26 : 0), 0.05, 0.9),
          at: story.since,
          mine: aboutPlayer(story),
          key: keyOf(story.id)
        });
  editStory(story.id, (s) => {
    if (entryId) s.entryId = entryId;
    else delete s.entryId;
  });
}

/** Tells those who act by themselves. Who governs hears of it as news and answers through the government. */
function tell(story: Story, about: string, within: Ms, most = 3): void {
  const actorIds = story.parties
    .flatMap(({ actorId }) => actorId ?? [])
    .filter((id) => {
      const actor = getActor(id);
      return actor && !officeOf(actor);
    })
    .slice(0, most);
  if (actorIds.length)
    tryService('agency')?.stir({
      actorIds,
      about,
      within,
      because: story.headlineIds.at(-1),
      pressing: true
    });
}

/** Whoever it is about hears of it before the day is over, and the first of them within the hour: somebody has something to say. */
function tellAtOnce(story: Story, about: string, within: Ms, most?: number): void {
  tell(story, about, 40 * MINUTE, 1);
  tell(story, about, within, most);
}

const titleOf = ({ grave, title }: Story): string => `${grave ? 'SIMULATED: ' : ''}${title}`;

/** What a paper would put above this memory of the world. Nothing for one that does not come from a story. */
export function titleOfMemory(entryId: Id): string | undefined {
  const story = stories.get().items.find((one) => one.entryId === entryId);
  return story && titleOf(story);
}

function announce(story: Story, facts: Fact[], at: Ms): void {
  // Somebody who only sees a picture of it has to see that it is none of this world's business.
  const title = titleOf(story);
  const headline = publishHeadline({
    title,
    // What only one side knows is not in the papers.
    facts: matterOf(facts)
      .map(({ text }) => text)
      .join(' ')
      .slice(0, 900),
    kind: story.accuses ? 'controversy' : 'other',
    about: aboutPlayer(story) ? 'player' : 'world',
    importance: clamp(story.size * 0.7, 0.03, story.grave ? 0.5 : 0.7),
    tags: ['story', ...story.calls.slice(0, 3)],
    at
  });
  editStory(story.id, (s) => {
    s.headlineIds.push(headline.id);
    s.newsAt ??= at;
  });
}

/**
 * A model that is out is out everywhere: its maker says so first, on X and on its own site, and every shop and list has
 * it. True when its release was the news of it, so that nobody publishes a second one.
 */
function bringOut(story: Story, models: SaidModel[] = [], quiet: boolean): boolean {
  if (!models.length || !isOut(story)) return false;
  const now = clock.now();
  const race = tryService('race');
  const facts = matterOf(story.facts)
    .map(({ text }) => text)
    .join(' ')
    .slice(0, 900);
  let told = false;
  for (const model of models) {
    // It is news on the day on which this world hears of it, whatever day the story gives it.
    const at = quiet ? Math.min(story.since, now) : now;
    const id = race?.said(model, { facts, at, size: clamp(story.size * 0.7, 0.03, 0.7), quiet });
    if (!id) continue;
    told = true;
    editStory(story.id, (s) => {
      s.headlineIds.push(id);
      s.newsAt ??= now;
    });
  }
  return told;
}

const nextStir = (story: Story, round: number, from: Ms): void => {
  if (story.known === 'me' || story.endedAt) return;
  // The larger the secret, the sooner somebody cannot sleep. A small one is simply kept.
  if (story.size < 0.15 || !knowers(story).length) return;
  schedule(
    'story.stirs',
    { storyId: story.id, round },
    // A little less often each time, and never not at all: some speak after half a year.
    {
      at: from + chaos.float(0.8, 3.2) * (1 + Math.min(round, 7) * 0.35) * DAY,
      key: `story.stirs:${story.id}`
    }
  );
};

const dotted = (name: string): string =>
  name
    .normalize('NFKD')
    .toLowerCase()
    .replace(/[^a-z]+/g, '.')
    .replace(/^\.|\.$/g, '');

/**
 * Invented and unknown to everybody until they do something: that is why they can be the one who talks. Temper and voice
 * are their own; name, town and addresses belong to somebody who really works there.
 */
function hire({ name, job, city }: NonNullable<Reading['witness']>): Story['witness'] {
  const id = newId('insider');
  const base = persona(id);
  const called = dotted(name) || 'somebody';
  const digits = String(chaos.int(11, 98));
  const actor = rememberActor({
    ...base,
    name,
    occupation: job,
    bio: '',
    // Whoever has worked in such a house for years does not write like somebody in a chat room.
    voice: /language|slang|lowercase|emoji|abbrev/i.test(base.voice ?? '')
      ? 'plain, careful, short sentences'
      : base.voice,
    location: city?.trim() || undefined,
    age: chaos.int(27, 61),
    interests: [],
    avatarUrl: personaAvatar(id, 'something else'),
    handles: {
      email: `${called}${digits}@gmail.com`,
      x: `${called.replace(/\./g, '_').slice(0, 13)}${digits}`,
      discord: called
    }
  });
  return { actorId: actor.id, name: actor.name };
}

/**
 * A large secret among offices and companies needs a person who carries it, or it could never get out. Claude names one;
 * when it does not, it is somebody at the first house that knows.
 */
function somebodyWho({
  witness,
  parties,
  known,
  size
}: Pick<Reading, 'witness' | 'parties' | 'known' | 'size'>): Reading['witness'] {
  if (known !== 'involved') return undefined;
  if (witness?.name.trim()) return witness;
  const house = parties.find(
    ({ kind, knows, name }) => kind === 'organisation' && knows && !isPlayersOwn(name)
  );
  if (!house || size < 0.15) return undefined;
  const work = house.who.split(',')[0].trim();
  return {
    name: `${chaos.pick(FIRST_NAMES)} ${chaos.pick(LAST_NAMES)}`,
    job: `${work ? `works in ${work}` : 'office worker'} at ${house.name.replace(/^The /, 'the ')}`,
    city: ''
  };
}

/** What the player has confirmed becomes true. Returns the id of the story. */
export function makeTrue(draft: Draft, reading: Reading, proof: Proof[]): Id {
  const now = clock.now();
  const before = storyOf(draft.storyId);
  const words = draft.text.trim();
  const id = before?.id ?? newId('story');
  if (before)
    editStory(id, (s) => {
      if (words) s.words.push({ at: now, text: words });
      s.facts.push(...reading.facts);
      for (const party of reading.parties)
        if (!s.parties.some(({ name }) => name === party.name)) s.parties.push(party);
      s.calls = [...new Set([...s.calls, ...reading.calls])].slice(0, 20);
      s.size = Math.max(s.size, reading.size);
      s.accuses ||= reading.accuses;
      s.grave ||= reading.grave;
      s.proof.push(...proof);
      if (reading.models) s.models = [...(s.models ?? []), ...reading.models].slice(-8);
      if (reading.known !== s.known) s.known = reading.known;
      if (draft.picked.length) s.picked = draft.picked;
    });
  else {
    const story: Story = {
      id,
      at: now,
      title: reading.title,
      words: words ? [{ at: now, text: words }] : [],
      since: reading.since,
      sinceText: reading.sinceText,
      known: reading.known,
      picked: draft.picked,
      facts: reading.facts,
      parties: reading.parties,
      witness: undefined,
      calls: reading.calls,
      size: reading.size,
      accuses: reading.accuses,
      grave: reading.grave,
      proof,
      came: [],
      headlineIds: [],
      ...(reading.models && { models: reading.models })
    };
    const witness = somebodyWho(reading);
    if (witness) story.witness = hire(witness);
    stories.set((s) => void s.items.unshift(story));
  }
  const story = storyOf(id)!;
  remember(story);
  const large = story.size >= 0.12;
  const news = reading.news ?? !isOld(story.since, now);
  if (!isOut(story)) nextStir(story, 0, now);
  else if (bringOut(story, reading.models, !news))
    tell(storyOf(id)!, `${inShort(story)} It is out since today.`, 10 * HOUR);
  else if (before) {
    // Something new about a thing people know is news again, unless only one side knows it.
    if (large && reading.facts.some(({ of }) => !of))
      announce(story, [...reading.facts, ...story.facts.slice(0, 2)], now);
  } else if (!large) {
    // A small thing is simply so. Who has a part in it hears of what is new.
    if (story.sinceText && !isOld(story.since, now)) tell(story, inShort(story), DAY, 2);
  } else if (news) {
    // However long it has been so: in this world nobody had read about it.
    announce(story, story.facts, now);
    tellAtOnce(story, `${inShort(story)} It has just become known.`, 10 * HOUR);
  } else
    // The world has known it for long: nothing breaks today, but it goes on, and somebody always has something to say.
    tellAtOnce(story, `Still going on, and widely known: ${inShort(story)}`, 3 * DAY, 2);
  return id;
}

/** After the player has changed what it says or who knows it. */
export function changed(id: Id, how: { opened?: boolean } = {}): void {
  const story = storyOf(id);
  if (!story || !holds(story)) return;
  remember(story);
  cancelTask(`story.stirs:${id}`);
  if (!isOut(story)) nextStir(story, 0, clock.now());
  else if (how.opened && !bringOut(story, story.models, false) && story.size >= 0.12)
    announce(story, story.facts, clock.now());
}

/** It was so until today. */
export function endStory(id: Id): void {
  editStory(id, (s) => void (s.endedAt = clock.now()));
  cancelTask(`story.stirs:${id}`);
  const story = storyOf(id);
  if (story && isOut(story)) tell(story, `This is over since today: ${inShort(story, 300)}`, DAY, 2);
}
export function goOn(id: Id): void {
  editStory(id, (s) => void delete s.endedAt);
  const story = storyOf(id);
  if (story && !isOut(story)) nextStir(story, 0, clock.now());
}

/** Nobody knows of it any more. What was printed stays, as the rumour it was. */
export function neverHappened(id: Id): void {
  const story = storyOf(id);
  if (!story) return;
  cancelTask(`story.stirs:${id}`);
  const keys = new Set([keyOf(id), `leak:${story.entryId}`]);
  const { headlineIds } = story;
  journal.set(
    (s) =>
      void (s.entries = s.entries.filter(
        (entry) => entry.id !== story.entryId && !(entry.key && keys.has(entry.key))
      ))
  );
  tryService('agency')?.forget?.((heard) => isAbout(story, heard));
  // What somebody has set in motion because of it stops as well, and so does an article nobody has read yet.
  for (const { id: task, payload } of pendingTasks('deeds.later'))
    if (isAbout(story, `${payload.what} ${payload.cause ?? ''}`)) cancelTask(task);
  tryService('press')?.drop?.(headlineIds);
  if (story.models) tryService('race')?.unsaid(story.models);
  // What people were still going to say about the news of it.
  for (const news of headlineIds) for (const wave of ['', ':1', ':2']) cancelTask(`x.story:${news}${wave}`);
  const printed = headlineIds.length > 0;
  stories.set((s) => {
    s.tips = s.tips.filter(({ storyId }) => storyId !== id);
    // Something went through the papers: then it stays on the list as what it was.
    if (!printed) s.items = s.items.filter((one) => one.id !== id);
  });
  if (printed)
    editStory(id, (s) => {
      s.goneAt = clock.now();
      delete s.entryId;
    });
}

export const forget = (id: Id): void =>
  stories.set((s) => void (s.items = s.items.filter((one) => one.id !== id)));

/** One of those who know thinks about it. Most of the time nothing comes of it, and that is the point of a secret. */
function stirs(storyId: Id, round: number, at: Ms): void {
  const found = storyOf(storyId);
  if (!found || !holds(found) || isOut(found) || found.endedAt) return;
  // Worlds from before 23 December have secrets that only houses know.
  const missing = found.witness ? undefined : somebodyWho({ ...found, witness: undefined });
  if (missing) {
    const witness = hire(missing);
    editStory(storyId, (s) => void (s.witness = witness));
    remember(storyOf(storyId)!);
  }
  const story = storyOf(storyId)!;
  nextStir(story, round + 1, at);
  const who = knowers(story).flatMap((id) => {
    const actor = getActor(id);
    // A house has no bad nights. It is a person who talks.
    return actor && actor.kind !== 'org' && !officeOf(actor) ? [actor] : [];
  });
  // Whoever saw it and has no part in it is the first who cannot bear it.
  const actor =
    who.find(({ id }) => id === story.witness?.actorId && round < 3) ?? who[round % (who.length || 1)];
  if (!actor) return;
  const days = Math.round((at - story.at) / DAY);
  const carried = round > 0 && days > 1 ? ` You have said nothing for ${days} days.` : '';
  // Asked whether they would talk, everybody says 'not today', for months. When the day has come is a matter of chance, of
  // how large the thing is and of how long they have carried it; what they do on that day is theirs alone.
  const cannotAnyMore = chaos.float(0, 1) < Math.min(0.85, (0.15 + 0.18 * round) * (0.6 + story.size));
  const ways =
    'tell a reporter without their name, warn whoever it is done to, ' +
    `write to somebody outside like ${playerName()}, make what could be found disappear, or speak up inside.`;
  tryService('agency')?.stir({
    actorIds: [actor.id],
    // All of it has to fit into what somebody can have on their mind (agency cuts at 700).
    about: `You are one of the few who know this, and it weighs on you: ${inShort(story, 230)} Nobody outside knows.${carried} ${
      cannotAnyMore
        ? `Today you cannot carry it any longer and do something about it. People in your place ${ways} Which it is, or what else,`
        : `Most people keep quiet most days. Others ${ways} What you do`
    } follows from what you believe, fear and have to lose.`,
    within: 12 * HOUR,
    // No headline tells of it. What they do can still be followed back to here.
    because: storyId,
    pressing: true
  });
}

/** It has come out: through somebody who talked, or because a newsroom could show it. */
export function cameOut(id: Id, headlineId: Id | undefined, at: Ms): void {
  editStory(id, (s) => {
    s.outAt ??= at;
    if (headlineId && !s.headlineIds.includes(headlineId)) s.headlineIds.push(headlineId);
  });
  cancelTask(`story.stirs:${id}`);
  const { entryId } = storyOf(id) ?? {};
  if (entryId)
    journal.set((s) => {
      const entry = s.entries.find((one) => one.id === entryId);
      if (entry) entry.public = true;
    });
}

/** Worlds from before 23 December: the memory of a house gave its secret away to everybody who works there. */
function keepFromHouses(): void {
  const secret = new Set(
    stories.get().items.flatMap((story) => (holds(story) && !isOut(story) && story.entryId) || [])
  );
  const isHouse = (id: Id): boolean => getActor(id)?.kind === 'org';
  if (!journal.get().entries.some(({ id, who }) => secret.has(id) && who.some(isHouse))) return;
  journal.set((s) => {
    for (const entry of s.entries)
      if (secret.has(entry.id)) entry.who = entry.who.filter((id) => !isHouse(id));
  });
}

/** Worlds from before 23 December, noon: what somebody knew stood in the way they talk, and stayed there for good. */
function loosenTongues(): void {
  const told = / ?Careful: knows about "[^"]*" from work and has told nobody\./;
  if (Object.values(actors.get().byId).some(({ voice }) => told.test(voice ?? '')))
    actors.set((s) => {
      for (const actor of Object.values(s.byId))
        if (told.test(actor.voice ?? '')) actor.voice = actor.voice.replace(told, '').trim();
    });
}

export function startAfter(): Unsubscribe[] {
  keepFromHouses();
  loosenTongues();
  return listeners();
}

const listeners = (): Unsubscribe[] => [
  onTask('story.stirs', ({ storyId, round }, task) => stirs(storyId, round, task.at)),
  // Whoever gives a secret away does it in the memory of the world, right before the headline.
  bus.on('headline', ({ id, at, tags }) => {
    if (!tags.includes('leak')) return;
    const told = new Set(
      stories
        .get()
        .items.filter((story) => holds(story) && !isOut(story))
        .flatMap(({ entryId }) => entryId ?? [])
    );
    if (!told.size) return;
    const open = new Set(
      journal
        .get()
        .entries.filter((entry) => entry.public && told.has(entry.id))
        .map((entry) => entry.id)
    );
    for (const story of stories.get().items)
      if (story.entryId && open.has(story.entryId) && !isOut(story)) cameOut(story.id, id, at);
  })
];

/** A name the player adds or corrects by hand. */
export const partyNamed = settle;

/** The headlines a story has made, newest last. */
export const headlinesOf = (story: Story) =>
  headlines.get().items.filter(({ id }) => story.headlineIds.includes(id));
