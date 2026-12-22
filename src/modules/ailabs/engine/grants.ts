import { oneLine } from '@/brain/quote';
import { clock, DAY } from '@/kernel/clock';
import { clamp } from '@/kernel/rng';
import { accountsOf, restrictAccount } from '@/world/accounts';
import { publishHeadline } from '@/world/headlines';
import { findOrg, orgActor } from '@/world/orgs';
import { grantPowers } from '@/world/powers';
import { announceIn, terms } from './chat/plans';
import { PRODUCT_LIST } from './chat/products';
import { indexOf } from './race/capability';
import { labEntry, labOfActor } from './race/labs';
import { nameKey } from './race/names';
import { decide, nextUp, plan, priceTag, resultsOf } from './race/releases';
import { addResults, allModels, changeModel, liveModels, race } from './race/state';
import { incidentsOf, noteOn, PAGES } from './status';
import type { AbilityArgs, Actor } from '@/contracts/actors';
import type { Unsubscribe } from '@/contracts/common';
import type { LabModel } from '@/contracts/race';
import type { Power } from '@/world/powers';

/** 'Claude Opus 5.6: what they say' → the model, and the rest. */
export function namedModel(text: string, among: LabModel[]): { model: LabModel; words: string } | null {
  const [head, ...rest] = text.split(':');
  const wanted = nameKey(head);
  const model =
    among.find(({ name, id }) => nameKey(name) === wanted || nameKey(id.split('/')[1] ?? '') === wanted) ??
    among.find(({ name }) => nameKey(text).includes(nameKey(name)));
  return model ? { model, words: oneLine(rest.join(':')) } : null;
}
const names = (models: LabModel[]): string =>
  models.map(({ name, outputPerMUsd }) => `${name} ($${outputPerMUsd} out)`).join(', ');

function labPowers(actor: Actor): Power[] {
  const lab = labOfActor(actor);
  if (!lab || actor.kind !== 'org') return [];
  const own = liveModels().filter((model) => model.labId === lab.id);
  if (!own.length) return [];
  const now = clock.now();
  const list: Power[] = [];
  const needs =
    (check: (found: { model: LabModel; words: string }, args: AbilityArgs) => true | string) =>
    (args: AbilityArgs): true | string => {
      const found = namedModel(args.text ?? '', own);
      return found
        ? check(found, args)
        : `text has to begin with one of your models: ${names(own.slice(0, 8))}`;
    };

  const next = nextUp(lab.id);
  if (next && next.readyAt - now < 24 * DAY && now - (own[0]?.releasedAt ?? 0) > 4 * DAY)
    list.push({
      id: 'release_model',
      what: 'cut the last tests short and release the model that is nearly finished now, for example to answer a rival. It really ships, with name, price and results.',
      when: 'alone',
      weight: 0.7,
      announces: true,
      run: async (_, moment) => {
        const at = moment?.at ?? clock.now();
        const outcome = await decide(
          { ...next, seed: `${next.seed}:early`, gain: next.gain * 0.85 },
          at,
          true
        );
        if (!outcome || !('shipped' in outcome)) return '';
        plan(lab.id);
        const { shipped } = outcome;
        return `${lab.name} released ${shipped.name} at ${priceTag(shipped)}.`;
      }
    });
  list.push(
    {
      id: 'change_model_price',
      what: `change the API price of one of your models: ${names(own.slice(0, 8))}. text: the model's name, a colon, the reason. amount: the new output price in dollars per million tokens`,
      when: 'alone',
      public: true,
      weight: 0.5,
      allow: needs(({ model }, { amount }) =>
        amount === undefined
          ? 'needs the new price'
          : amount < model.outputPerMUsd * 0.1 ||
              amount > model.outputPerMUsd * 4 ||
              amount === model.outputPerMUsd
            ? `between $${(model.outputPerMUsd * 0.1).toFixed(2)} and $${(model.outputPerMUsd * 4).toFixed(2)}, and not what it costs already`
            : true
      ),
      run: ({ amount = 0, text = '' }, moment) => {
        const found = namedModel(text, own);
        if (!found) return '';
        const { model } = found;
        const factor = amount / model.outputPerMUsd;
        const inputPerMUsd = Math.max(0.01, Math.round(model.inputPerMUsd * factor * 1000) / 1000);
        changeModel(model.id, { inputPerMUsd, outputPerMUsd: amount, at: moment?.at ?? clock.now() });
        return `${lab.name} ${factor < 1 ? 'cut' : 'raised'} the API price of ${model.name} from ${priceTag(model)} to ${priceTag({ inputPerMUsd, outputPerMUsd: amount })}.`;
      }
    },
    {
      id: 'retire_model',
      what: `switch off one of your older models for good. Programs that use it stop working. text: its name, a colon, the reason. Yours, oldest first: ${names([...own].reverse().slice(0, 6))}`,
      when: 'alone',
      public: true,
      weight: 0.5,
      allow: needs(({ model }) => (own.length > 1 && model !== own[0] ? true : 'your newest model stays')),
      run: ({ text = '' }, moment) => {
        const found = namedModel(text, own);
        if (!found) return '';
        const at = moment?.at ?? clock.now();
        changeModel(found.model.id, { retiredAt: at, at });
        return `${lab.name} retired ${found.model.name}${found.words ? `: ${found.words}` : '.'}`;
      }
    }
  );
  const page = PAGES.find(({ labId }) => labId === lab.id);
  const silent =
    page &&
    incidentsOf(page.host, 6).find(
      ({ to, impact, updates }) => to < now && impact !== 'minor' && updates.length <= 4
    );
  if (silent)
    list.push({
      id: 'explain_incident',
      what: `publish what really caused the incident "${silent.title}" of ${new Date(silent.from).toUTCString()} on your status page, and what you change because of it. text: the report, two to five sentences`,
      when: 'alone',
      public: true,
      weight: 0.3,
      allow: ({ text }) => (text && text.length > 40 ? true : 'needs the report'),
      run: ({ text = '' }, moment) => {
        noteOn(silent.id, oneLine(text).slice(0, 900), moment?.at ?? clock.now());
        return `${lab.name} published a report about its incident "${silent.title}": ${oneLine(text).slice(0, 200)}`;
      }
    });
  const product = PRODUCT_LIST.find(({ labId }) => labId === lab.id);
  if (!product) return list;
  list.push(
    {
      id: 'announce_in_app',
      public: true,
      announces: true,
      what: `tell the people who use ${product.name} about something inside the app itself: a change, a new model, an apology. text: a short title, a colon, one or two sentences`,
      when: 'alone',
      weight: 0.2,
      allow: ({ text }) => (text?.includes(':') ? true : 'needs a title, a colon and the text'),
      run: ({ text = '' }, moment) => {
        const [title, ...rest] = text.split(':');
        announceIn(
          product.id,
          oneLine(title).slice(0, 80),
          oneLine(rest.join(':')).slice(0, 400),
          moment?.at ?? clock.now()
        );
        return `${lab.name} told the users of ${product.name}: ${oneLine(text).slice(0, 200)}`;
      }
    },
    {
      id: 'change_app_limits',
      what: `change how much people may use ${product.name} on every plan. amount: percent of what the plans promise, now ${Math.round((terms.get().generosity[product.id] ?? 1) * 100)}; 50 halves the limits, 200 doubles them. text: the reason`,
      when: 'alone',
      public: true,
      weight: 0.4,
      allow: ({ amount }) =>
        amount && amount >= 25 && amount <= 400 ? true : 'amount has to be between 25 and 400',
      run: ({ amount = 100, text = '' }) => {
        const before = terms.get().generosity[product.id] ?? 1;
        const factor = clamp(amount, 25, 400) / 100;
        terms.set((s) => void (s.generosity[product.id] = factor));
        return `${lab.name} ${factor < before ? 'lowered' : 'raised'} the usage limits of ${product.name} to ${Math.round(factor * 100)}% of what the plans promise${text ? `: ${oneLine(text)}` : '.'}`;
      }
    }
  );
  const account = accountsOf(product.id).find(({ restriction }) => !restriction);
  if (account)
    list.push({
      id: `suspend_${product.id}_account`,
      what: `suspend the player's ${product.name} account for breaking the terms of use. Only with a cause you can name. text: the reason given to the player, one sentence`,
      weight: 0.7,
      allow: ({ text }) => (text && text.length > 15 ? true : 'needs the reason'),
      run: ({ text = '' }) => {
        restrictAccount(account.id, {
          kind: 'suspended',
          reason: oneLine(text),
          label: product.name,
          contact: SUPPORT[product.id]
        });
        return `${lab.name} suspended the player's ${product.name} account: ${oneLine(text)}`;
      }
    });
  return list;
}
export const SUPPORT = {
  claude: 'support@anthropic.com',
  chatgpt: 'support@openai.com',
  gemini: 'gemini-support@google.com',
  grok: 'support@x.ai'
} as const;

/** Nobody's friend: they run the tests themselves, and get slightly other numbers than the maker did. */
function testerPowers(actor: Actor): Power[] {
  if (actor.kind !== 'org' || findOrg(actor.name)?.sector !== 'evaluator') return [];
  const now = clock.now();
  const untested = race
    .get()
    .sims.filter(
      (model) => now - model.releasedAt < 40 * DAY && !model.results?.some(({ by }) => by === actor.name)
    )
    .slice(-5);
  if (!untested.length) return [];
  return [
    {
      id: 'publish_test_results',
      what: `run your own tests on a new model and publish the numbers, whatever they show. Not tested by you yet: ${names(untested)}. text: the model's name`,
      when: 'alone',
      public: true,
      weight: 0.5,
      allow: ({ text = '' }) =>
        namedModel(text, untested) ? true : 'text has to be the name of one of these models',
      run: ({ text = '' }, moment) => {
        const found = namedModel(text, untested);
        if (!found) return '';
        const at = moment?.at ?? clock.now();
        const { model } = found;
        const results = resultsOf(model.capability, actor.name, at, model.id, -0.9);
        if (!results.length) return '';
        addResults(model.id, results);
        const lab = labEntry(model.labId);
        const compared = results
          .map(({ test, score }) => {
            const claim = model.results?.find((entry) => entry.test === test && entry.by === lab?.name);
            return `${test} ${score}%${claim ? ` (${lab?.name} says ${claim.score}%)` : ''}`;
          })
          .join(', ');
        const stronger = liveModels().filter(
          (other) => indexOf(other.capability) > indexOf(model.capability)
        ).length;
        const facts = `${actor.name} tested ${model.name}: ${compared}. Overall it places ${stronger + 1} of ${liveModels().length} models.`;
        publishHeadline({
          title: `${actor.name} publishes independent results for ${model.name}`,
          facts,
          kind: 'research',
          about: 'rival',
          actorId: actor.id,
          importance: clamp((lab?.fame ?? 0.3) * 0.35, 0.08, 0.35),
          at,
          tags: ['ai', 'benchmark', model.labId]
        });
        return facts;
      }
    }
  ];
}

const SKILLS = ['reasoning', 'coding', 'math', 'writing', 'chat', 'multilingual'] as const;
/** People pick up new models by themselves. What they notice comes from what the model can do. */
function personPowers(actor: Actor): Power[] {
  if (actor.kind === 'org' || actor.traits.techSavvy < 0.55) return [];
  const now = clock.now();
  const { tried } = race.get();
  const fresh = allModels()
    .filter(
      (model) =>
        !model.retiredAt &&
        now - model.releasedAt < 12 * DAY &&
        (labEntry(model.labId)?.fame ?? 0) > 0.3 &&
        !tried.some((entry) => entry.actorId === actor.id && entry.modelId === model.id)
    )
    .slice(0, 5);
  if (!fresh.length) return [];
  return [
    {
      id: 'try_new_model',
      what: `spend an evening with a new AI model on something you really work on, to know what it is good for. text: the model's name, a colon, what you try it on. New: ${fresh.map(({ name }) => name).join(', ')}`,
      when: 'alone',
      weight: 0.25,
      allow: ({ text = '' }) =>
        namedModel(text, fresh) ? true : 'text has to begin with the name of one of these models',
      run: ({ text = '' }, moment) => {
        const found = namedModel(text, fresh);
        if (!found) return '';
        const { model, words } = found;
        race.set((s) => {
          s.tried = [{ modelId: model.id, actorId: actor.id, at: moment?.at ?? clock.now() }, ...s.tried];
        });
        const rivals = liveModels().filter(
          (other) =>
            other.id !== model.id &&
            other.outputPerMUsd < model.outputPerMUsd * 2 &&
            other.labId !== model.labId
        );
        const against = (key: (typeof SKILLS)[number]): number =>
          model.capability[key] - Math.max(0, ...rivals.map(({ capability }) => capability[key]));
        const ranked = [...SKILLS].sort((a, b) => against(b) - against(a));
        const verdict = (key: (typeof SKILLS)[number]): string => {
          const gap = against(key);
          return gap > 1.5
            ? 'clearly ahead of everything at its price'
            : gap > -1
              ? 'about as good as the best at its price'
              : gap > -5
                ? 'a step behind the best at its price'
                : 'far behind others at its price';
        };
        const [best, worst] = [ranked[0], ranked[ranked.length - 1]];
        return `${actor.name} tried ${model.name}${words ? ` on ${words}` : ''}: ${best} is ${verdict(best)}, ${worst} is ${verdict(worst)}.`;
      }
    }
  ];
}

export const startGrants = (): Unsubscribe[] => [
  grantPowers('ailabs.labs', labPowers),
  grantPowers('ailabs.testers', testerPowers),
  grantPowers('ailabs.people', personPowers)
];

/** The lab as an actor of the world, for links to its people and posts. */
export const actorOfLab = (labId: string): Actor | undefined => {
  const entry = labEntry(labId);
  const org = entry && findOrg(entry.xHandle ?? entry.name);
  return org && orgActor(org);
};
