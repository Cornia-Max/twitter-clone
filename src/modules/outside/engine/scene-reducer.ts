import { clamp } from '@/kernel/rng';
import type { Look } from '../stage/types';
import type { Id, Ms } from '@/contracts/common';
import type { Opening, Turn } from './scene-prompt';
import type { Scene, SceneLine, ScenePerson } from './types';

/* What an answer of the model does to a scene. Pure, so it can be tested without anybody. */

const MOST_PEOPLE = 7;
const LINES = 160;

/** What somebody does is read by the player: 'waits for you', not 'waits for the player'. */
const toYou = (text: string): string =>
  text.replace(/\bthe player's\b/g, 'your').replace(/\bthe player\b/g, 'you');

const clean = (text: string | null | undefined, max = 280): string | undefined =>
  text
    ?.trim()
    .replace(/^["“](.*)["”]$/s, '$1')
    .slice(0, max) || undefined;

/** A tap says it out loud. "Ask the lawyer for a date" is about the player and would be spoken as it stands. */
const ORDER =
  /^((ring|call|phone) (a|the|your)|ask (?!me|us|your)|tell (?!me|us)|say (nothing|that you|you|the|your|yes|no\b)|nod|keep (quiet|silent)|stay (quiet|silent)|remain|thank (the|her|him|them)|refuse|insist|admit|deny|request|whisper|wait for (the|your))\b.*[^?]$/i;

export const ideas = (suggestions: string[]): string[] =>
  [
    ...new Set(suggestions.map((text) => clean(text, 90) ?? '').filter((text) => text && !ORDER.test(text)))
  ].slice(0, 4);

export interface Newcomer {
  name: string;
  role: string;
  presents: Look['presents'];
  age: Look['age'];
  outfit: Look['outfit'];
  spot: string;
  agenda: string;
}

export function personFrom(id: string, who: Newcomer, seed: string, country?: string): ScenePerson {
  const role = clean(who.role, 60) ?? 'someone';
  return {
    id,
    name: clean(who.name, 60) ?? who.role,
    role,
    look: {
      seed,
      outfit: who.outfit,
      presents: who.presents,
      age: who.age,
      words: role,
      ...(country && { country })
    },
    spotId: who.spot,
    gesture: 'none',
    agenda: clean(who.agenda, 200) ?? '',
    present: true
  };
}

let count = 0;
export function line(
  at: Ms,
  by: string,
  name: string,
  say?: string | null,
  doing?: string | null
): SceneLine {
  const said = clean(say, 600);
  const done = clean(doing && toYou(doing));
  return {
    id: `l${at.toString(36)}${(count = (count + 1) % 46656).toString(36)}`,
    at,
    by,
    name,
    ...(said && { say: said }),
    ...(done && { do: done })
  };
}

const wordsOf = (text: string): string[] => text.match(/[\p{L}\p{N}]+/gu) ?? [];

/** A name is known from the moment it is said, or read off a badge. */
function hearNames(people: ScenePerson[], lines: SceneLine[]): void {
  const heard = new Set(lines.flatMap(({ say, do: doing }) => wordsOf(`${say ?? ''} ${doing ?? ''}`)));
  for (const person of people) {
    const [first, ...rest] = wordsOf(person.name).filter((word) => word.length > 1);
    const last = rest.at(-1);
    if ((first && heard.has(first)) || (last && heard.has(last))) person.known = true;
  }
}

/** 'Winsome lifts her tea' under Winsome's name says it twice, and gives away a name nobody has said. */
function deed(text: string | null, name: string): string | null {
  const called = [name, name.split(' ')[0]].find((one) => text?.startsWith(`${one} `));
  const bare = text && called ? text.slice(called.length + 1) : text;
  // Now and then the name of a gesture slips in: 'hand_over the clipboard'.
  const act = bare?.replace(/(?<!\.)\.$/, '').replace(/(?<=\p{L})_(?=\p{L})/gu, ' ');
  return act && /^\p{Lu}\p{Ll}/u.test(act) ? act[0].toLowerCase() + act.slice(1) : (act ?? null);
}

/** What the player calls them. */
export const calledOf = ({ known, actorId, name, role }: ScenePerson): string =>
  (known ?? !!actorId) ? name : role;

const add = (scene: Scene, lines: SceneLine[]): void => {
  scene.lines = [...scene.lines, ...lines.filter(({ say, do: doing }) => say || doing)].slice(-LINES);
};

/** The first moment. `expected` maps the ids the model was given to people already known. */
export function open(scene: Scene, answer: Opening, expected: Record<string, ScenePerson>, now: Ms): Scene {
  const next: Scene = structuredClone(scene);
  const order: (ScenePerson | undefined)[] = [];
  const seen = new Set<string>();
  for (const who of answer.people.slice(0, MOST_PEOPLE)) {
    const known = expected[who.who];
    if (known && seen.has(known.id)) {
      order.push(undefined);
      continue;
    }
    const id = known?.id ?? `p${Object.keys(expected).length + order.length + 1}`;
    seen.add(id);
    const seed = known ? known.look.seed : `${scene.id}:${id}`;
    const person = personFrom(id, who, seed, known ? known.look.country : scene.place.countryCode);
    order.push(known ? { ...person, name: known.name, actorId: known.actorId, known: known.known } : person);
  }
  // Somebody with an appointment does not vanish because the model forgot to list them.
  for (const known of Object.values(expected)) if (!seen.has(known.id)) order.push(known);
  next.people = order.filter((person): person is ScenePerson => !!person);
  next.setting = toYou(clean(answer.setting, 400) ?? '');
  add(
    next,
    answer.beats.slice(0, 3).flatMap((beat, i) => {
      const person = beat.person > 0 ? order[Math.round(beat.person) - 1] : undefined;
      if (person) person.gesture = beat.gesture;
      if (beat.person > 0 && !person) return [];
      return [
        line(
          now + i,
          person?.id ?? 'world',
          person?.name ?? '',
          person ? beat.say : null,
          person ? deed(beat.do, person.name) : (beat.do ?? beat.say)
        )
      ];
    })
  );
  hearNames(next.people, [line(now, 'world', '', null, next.setting), ...next.lines]);
  next.suggestions = ideas(answer.suggestions);
  next.status = 'live';
  next.thinking = false;
  next.problem = undefined;
  next.activeAt = now;
  return next;
}

/** Ids are never used twice in a scene, not even after somebody left. */
const freshId = (people: ScenePerson[]): string =>
  `p${Math.max(0, ...people.map(({ id }) => Number(id.slice(1)) || 0)) + 1}`;

export interface Played {
  scene: Scene;
  /** People who left or were in the room, by what they will remember. */
  memories: { id: string; text: string; feeling: number }[];
}

/** What happens next. Unknown people and empty lines are dropped, everything is kept within bounds. */
export function play(scene: Scene, answer: Turn, now: Ms, spots: Set<string>): Played {
  const next: Scene = structuredClone(scene);
  const present = new Map(
    next.people.filter((person) => person.present).map((person) => [person.id, person])
  );
  for (const person of next.people) person.gesture = 'none';

  add(
    next,
    answer.beats.slice(0, 4).flatMap((beat, i) => {
      if (beat.who === 'world') return [line(now + i, 'world', '', null, beat.do ?? beat.say)];
      const person = present.get(beat.who);
      if (!person) return [];
      person.gesture = beat.gesture;
      if (beat.spot && spots.has(beat.spot)) person.spotId = beat.spot;
      return [line(now + i, person.id, person.name, beat.say, deed(beat.do, person.name))];
    })
  );
  for (const [i, who] of answer.enters.slice(0, 2).entries()) {
    if (present.size + i >= MOST_PEOPLE) break;
    const id = freshId(next.people);
    const person = personFrom(id, who, `${scene.id}:${id}`, scene.place.countryCode);
    if (!spots.has(person.spotId)) person.spotId = [...spots][0] ?? 'door';
    next.people.push(person);
    add(next, [line(now + 10 + i, id, person.name, who.say, who.say ? null : 'comes in')]);
  }
  for (const id of new Set(answer.leaves)) {
    const person = present.get(id);
    if (person) person.present = false;
  }
  hearNames(next.people, next.lines.slice(-12));
  if (answer.player_spot && spots.has(answer.player_spot)) next.near = answer.player_spot;
  next.suggestions = ideas(answer.suggestions);
  next.conduct = answer.conduct;
  next.thinking = false;
  next.problem = undefined;
  next.activeAt = now;
  next.turns += 1;
  const everybody = new Set(next.people.map(({ id }) => id));
  return {
    scene: next,
    memories: answer.memories
      .filter(({ who, text }) => everybody.has(who) && text.trim())
      .map(({ who, text, feeling }) => ({
        id: who,
        text: text.trim().slice(0, 240),
        feeling: clamp(Number.isFinite(feeling) ? feeling : 0, -20, 20)
      }))
  };
}

/** The player's own turn enters the record as they wrote it. */
export function spoken(scene: Scene, text: string, to: string | undefined, name: string, now: Ms): Scene {
  const target = scene.people.find(({ id }) => id === to);
  const next: Scene = {
    ...scene,
    thinking: true,
    problem: undefined,
    suggestions: [],
    silences: 0,
    activeAt: now,
    ...(target && { near: target.id }),
    lines: [
      ...scene.lines,
      line(now, 'player', name, text.slice(0, 600), target ? `to ${calledOf(target)}` : null)
    ].slice(-LINES)
  };
  return next;
}

/** Silence is also something. Each time it takes longer until the others go on without the player. */
export const silenceAfter = (silences: number): Ms | null =>
  [35_000, 75_000, 150_000, 300_000][silences] ?? null;

/** What has been said and done, for a prompt. */
export function transcript(scene: Pick<Scene, 'lines'>, limit = 28): string {
  return scene.lines
    .slice(-limit)
    .map(({ by, name, say, do: doing }) =>
      by === 'player'
        ? `PLAYER${doing ? ` (${doing})` : ''}: ${say ?? ''}`
        : by === 'world'
          ? `(${doing ?? say})`
          : `${name} [${by}]${doing ? ` (${doing})` : ''}${say ? `: ${say}` : ''}`
    )
    .join('\n');
}

export const presentIds = (scene: Scene): Id[] => scene.people.filter((p) => p.present).map(({ id }) => id);
