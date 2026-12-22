import { clock, DAY, MINUTE } from '@/kernel/clock';
import { schedule } from '@/kernel/scheduler';
import { noteAbout } from '@/world/actors';
import { playerEmail } from '@/world/comms';
import { headlines } from '@/world/headlines';
import { orgOf } from '@/world/orgs';
import { playerName } from '@/world/player';
import { grantPowers } from '@/world/powers';
import { askForComment, REAL_PRESS, startStory } from './desk';
import { outletOfActor, staff } from './outlets';
import { press } from './state';
import { amend, correctable } from './write';
import type { Actor } from '@/contracts/actors';
import type { Ms, Unsubscribe } from '@/contracts/common';
import type { Headline } from '@/world/headlines';
import type { Power } from '@/world/powers';

const short = (text: string, length = 110): string =>
  text.length > length ? `${text.slice(0, length)}...` : text;

/** The newest thing about the player this newsroom has not written about. */
function uncovered(outlet: string, now: Ms, least: number): Headline | undefined {
  const covered = new Set(press.get().stories.flatMap((s) => (s.outlet === outlet ? [s.headlineId] : [])));
  return headlines
    .get()
    .items.find(
      (e) => e.about === 'player' && now - e.at < 10 * DAY && e.importance >= least && !covered.has(e.id)
    );
}

/** What reporters, their papers and real news organisations can do. */
function powersOfPress(actor: Actor): Power[] {
  const outlet = outletOfActor(actor.id);
  const org = outlet ? undefined : orgOf(actor);
  const real = org?.sector === 'media' && actor.kind === 'org';
  if (!outlet && !real) return [];
  const key = outlet?.id ?? org!.domain;
  const name = outlet?.name ?? org!.name;
  const now = clock.now();
  const reporter = outlet ? (staff(outlet).find(({ id }) => id === actor.id) ?? staff(outlet)[0]) : actor;
  const list: Power[] = [];

  const fresh = press
    .get()
    .stories.some((s) => s.outlet === key && now - s.startedAt < DAY && s.stage !== 'spiked');
  const event = uncovered(key, now, outlet ? 0.02 : REAL_PRESS - 0.05);
  if (event && !fresh) {
    if (outlet && playerEmail())
      list.push({
        id: 'ask_for_comment',
        what: `Write to the player as a reporter and ask for comment before running a story about: "${short(event.title)}". text: the mail, two to five sentences with one to three concrete questions, no greeting formula and no signature. amount: hours they get to answer, 3 to 30.`,
        when: 'alone',
        weight: 0.35,
        run: ({ text, amount }, moment) => {
          const at = moment?.at ?? clock.now();
          const story = startStory({
            outlet: key,
            event,
            angle: text ?? event.title,
            kind: 'article',
            authorId: reporter.id,
            at
          });
          const mail = askForComment(story.id, {
            subject: `Question about ${short(event.title, 70)}`,
            letter: text || `I am working on a story about this: ${event.title} What is your side of it?`,
            hours: amount ?? 8,
            at
          });
          return mail ? '' : `${name} is working on a story about ${event.title}`;
        }
      });
    list.push({
      id: 'publish_story',
      what: `Have ${name} write about: "${short(event.title)}". text: the angle in one sentence.`,
      weight: 0.4,
      announces: true,
      run: ({ text }, moment) => {
        startStory({
          outlet: key,
          event,
          angle: text || event.title,
          kind: real ? 'brief' : 'article',
          authorId: real ? undefined : reporter.id,
          at: moment?.at ?? clock.now()
        });
        return `${name} is writing about ${short(event.title)}`;
      }
    });
  }
  // A tip in a conversation is a story of its own: told by a source, and written up as told.
  if (outlet && !fresh)
    list.push({
      id: 'write_up_tip',
      what: `Turn what the player has just told you into a story in ${name}. Only when it is news for its readers and you believe it. text: what they said, factual, with every number and name, starting with who said it.`,
      when: 'talk',
      weight: 0.4,
      announces: true,
      allow: ({ text }) => (text && text.length > 40 ? true : 'there is nothing to write yet'),
      run: ({ text = '' }, moment) => {
        startStory({
          outlet: key,
          title: `What ${playerName()} told ${name}`,
          facts: text,
          angle: 'What is claimed, what of it can be checked, and why it matters to the readers.',
          kind: 'brief',
          importance: 0.08,
          authorId: reporter.id,
          at: moment?.at ?? clock.now()
        });
        return `${actor.name} is writing up what ${playerName()} told them`;
      }
    });

  const domain = outlet?.domain ?? org!.domain;
  const articles = correctable(domain, now);
  const [latest] = articles;
  if (latest) {
    const about = `"${short(latest.title)}"`;
    list.push(
      {
        id: 'correct_story',
        what: `Print a correction to ${articles.map(({ title }) => `"${short(title, 70)}"`).join(' or ')}. Only when the article is really wrong and somebody showed it. text: the correction as printed: what was wrong and what is right.`,
        when: 'talk',
        public: true,
        weight: 0.35,
        announces: true,
        allow: ({ text }) => (text && text.length > 15 ? true : 'say what was wrong and what is right'),
        run: ({ text = '' }, moment) => {
          schedule('chrome.press.correct', { outletDomain: domain, text }, { at: moment?.at ?? clock.now() });
          return `${name} printed a correction: ${short(text)}`;
        }
      },
      {
        id: 'follow_up',
        what: `Add something new to ${about}. text: the addition as printed, one or two sentences, only what is known.`,
        weight: 0.3,
        announces: true,
        allow: ({ text }) => {
          if (!text || text.length < 30) return 'there is nothing new to add';
          const last = latest.updates?.at(-1)?.at ?? 0;
          return clock.now() - last > 60 * MINUTE ? true : 'it was updated a moment ago';
        },
        run: ({ text = '' }, moment) => {
          amend(latest.id, 'update', text, moment?.at ?? clock.now());
          noteAbout(actor.id, `Updated ${about}: ${short(text)}`);
          return `${name} added to its article ${about}: ${short(text)}`;
        }
      }
    );
  }
  return list;
}

export const grantPressPowers = (): Unsubscribe => grantPowers('chrome', powersOfPress);
