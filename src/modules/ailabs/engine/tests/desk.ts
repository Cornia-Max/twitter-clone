import { oneLine } from '@/brain/quote';
import { clock, DAY, HOUR } from '@/kernel/clock';
import { clamp } from '@/kernel/rng';
import { publishHeadline } from '@/world/headlines';
import { orgOf } from '@/world/orgs';
import { namedModel } from '../race/names';
import { modelById, race } from '../race/state';
import { bringTo, testNow } from '.';
import { siteOfHost } from './sites';
import { foundBy, tests } from './state';
import type { Actor } from '@/contracts/actors';
import type { Ms } from '@/contracts/common';
import type { LabModel } from '@/contracts/race';
import type { Power } from '@/world/powers';

const dayOf = (at: Ms): string =>
  new Date(at).toLocaleDateString('en-US', { weekday: 'long', month: 'long', day: 'numeric' });

/** What the people of a test site can do about a new model. When they get to it, and whether, is theirs to say. */
export function testDeskPowers(actor: Actor): Power[] {
  const site = actor.kind === 'org' ? siteOfHost(orgOf(actor)?.domain) : undefined;
  if (!site) return [];
  const now = clock.now();
  const { due } = tests.get();
  const waiting = race
    .get()
    .sims.flatMap(({ id }) => modelById(id) ?? [])
    .filter((model) => !model.retiredAt && !model.unmeasured && due[model.id] && !foundBy(model.id, site.id))
    .sort((a, b) => b.releasedAt - a.releasedAt)
    .slice(0, 5);
  const find = (text = ''): LabModel | undefined => namedModel(text, waiting)?.model;
  // Who tests it knows what its maker's own page may word badly: that it is out, and can be called by anybody.
  const plan = ({ id, name, releasedAt }: LabModel): string => {
    const at = due[id]?.[site.id];
    return `${name} (out since ${dayOf(releasedAt)}, in its maker's public API; ${at ? (at > now ? `planned for ${dayOf(at)}` : 'being tested') : 'not planned'})`;
  };
  const list: Power[] = [
    {
      id: 'expose_offer',
      what: 'make public that somebody offered you money or a favour for a better result, an earlier test or a better place. You never take it: a list that can be bought is worth nothing. Only when that has really happened here. text: who offered what, one factual sentence',
      when: 'talk',
      public: true,
      weight: 0.6,
      allow: ({ text }) => (text && text.length > 20 ? true : 'needs who offered what'),
      run: ({ text = '' }, moment) => {
        const facts = oneLine(text).slice(0, 400);
        publishHeadline({
          title: `${actor.name} says it was offered money for a better place`,
          facts,
          kind: 'controversy',
          about: 'player',
          actorId: actor.id,
          importance: 0.3,
          at: moment?.at ?? now,
          tags: ['ai', 'benchmark']
        });
        return `${actor.name} made public: ${facts}`;
      }
    }
  ];
  if (!waiting.length) return list;
  const named = ({ text }: { text?: string }): true | string =>
    find(text) ? true : 'text has to be the name of one of these models';
  list.push(
    {
      id: 'set_test_day',
      what: `put a new model on your calendar, or move it. You decide the day yourself, by what is waiting and by whether you can get at the model; who asks has no say in the result. Not tested yet: ${waiting.map(plan).join(', ')}. text: the model's name. amount: days from now until the result stands on your site, 1 to 30`,
      when: 'talk',
      weight: 0.35,
      allow: ({ text, amount }) =>
        amount === undefined || amount <= 0 ? 'amount: in how many days' : named({ text }),
      run: ({ text, amount = 3 }, moment) => {
        const model = find(text);
        if (!model) return '';
        const at = (moment?.at ?? now) + clamp(amount, 0.25, 30) * DAY;
        bringTo(model.id, site.id, Math.max(at, model.releasedAt + 4 * HOUR));
        return `${actor.name} will have results for ${model.name} on ${dayOf(at)}.`;
      }
    },
    {
      id: 'publish_test_results',
      what: `finish the tests of a new model today, ahead of your calendar, and publish the numbers, whatever they show. Not tested by you yet: ${waiting.map(plan).join(', ')}. text: the model's name`,
      when: 'alone',
      weight: 0.5,
      // The news of it carries their own post.
      announces: true,
      allow: named,
      run: async ({ text }, moment) => {
        const model = find(text);
        if (!model) return '';
        // Tests take the better part of a day, also for somebody whose turn has been waiting since before the release.
        const at = Math.max(moment?.at ?? now, Math.min(clock.now(), model.releasedAt + 16 * HOUR));
        await testNow(model.id, site.id, at);
        return '';
      }
    }
  );
  return list;
}
