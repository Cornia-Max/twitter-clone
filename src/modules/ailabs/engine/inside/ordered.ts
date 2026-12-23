import { clock } from '@/kernel/clock';
import { liveModels } from '../race/state';
import { namedModel } from '../race/names';
import { dollars } from '../race/price';
import { productOf } from '../chat/rules';
import { labOfActor } from '../race/labs';
import { declareIncident, incidentsOf, isOpen, PAGES, updateIncident } from '../status';
import { carryOutAll } from './change';
import { chairOf } from './lab';
import { productOfLab } from './launch';
import { callOffOpening, licenseIn, LICENSES, morningIn, plannedOpening } from './open';
import { cardsOf, emptyPlan, planById, planProblem, putOnLineup, takeBack, talkOver } from './wanted';
import type { AbilityArgs, Actor } from '@/contracts/actors';
import type { Power } from '@/world/powers';
import type { Change } from './change';
import type { Card, Plan } from './wanted';

/** 'the first words: the rest' */
const halves = (text = ''): [string, string] => {
  const at = text.indexOf(':');
  return at < 0 ? [text.trim(), ''] : [text.slice(0, at).trim(), text.slice(at + 1).trim()];
};

const HOW = `text: "name | what it is for, one sentence | the day as YYYY-MM-DD, or soon | dollars for a million tokens in / out, or usual | closed, or open and the licence | everybody, paying customers, API only or preview | the model it takes the place of, or none"`;

/** One line of an order as a plan of the line-up. What was left open keeps the value it had. */
export function planFrom(labId: string, text = '', before: Plan = emptyPlan(labId)): Plan {
  const [name = '', purpose = '', day = '', price = '', weights = '', who = '', replaces = ''] = text
    .split('|')
    .map((part) => part.trim());
  const at = Date.parse(`${/\d{4}-\d{2}-\d{2}/.exec(day)?.[0]}T09:00:00`);
  const [input, output] = (price.match(/\d+(?:\.\d+)?/g) ?? []).map(Number);
  const app = productOfLab(labId)?.plans ?? [];
  const gone = namedModel(
    replaces,
    liveModels().filter((model) => model.labId === labId)
  )?.model;
  const open = /\bopen\b/i.test(weights) || (!/\bclosed\b/i.test(weights) && before.openWeights);
  return {
    ...before,
    name: name || before.name,
    purpose: purpose || before.purpose,
    ...(Number.isFinite(at) && { at: Math.max(at, new Date(clock.now()).setHours(9, 0, 0, 0)) }),
    ...(input > 0 && { inputPerMUsd: input, outputPerMUsd: Math.max(output || input * 5, input) }),
    openWeights: open,
    license: open ? (licenseIn(weights) ?? before.license ?? 'own') : undefined,
    ...(who && {
      audience: /preview/i.test(who) ? 'preview' : 'all',
      planIds: /api only/i.test(who)
        ? []
        : app.filter(({ monthlyCents }) => monthlyCents > 0 || /every/i.test(who)).map(({ id }) => id)
    }),
    ...(gone && { replaces: gone.id })
  };
}

const dayWords = (at: number): string =>
  new Date(at).toLocaleDateString('en-US', { weekday: 'long', month: 'long', day: 'numeric' });

/** The line-up, for whoever the head tells in a chat to put a model on it. */
function lineupPowers(
  labId: string,
  power: (rest: Pick<Power, 'id' | 'what' | 'run'> & Partial<Power>) => Power
): Power[] {
  const cards = cardsOf(labId).filter(({ standing }) => standing !== 'out');
  const cardIn = (text = ''): Card | undefined => {
    const said = text.split('|')[0].trim().toLowerCase();
    return cards.find(
      ({ name }) => said && (name.toLowerCase() === said || said.includes(name.toLowerCase()))
    );
  };
  const list = [
    power({
      id: 'plan_model',
      what: `put a new model on the company's line-up: its name, what it is for, its price and its day. That is what "make", "build" or "launch a new model" comes to here; it goes out by itself on the day. Today is ${new Date(clock.now()).toDateString()}. ${HOW}`,
      public: false,
      allow: ({ text }: AbilityArgs) => planProblem(labId, planFrom(labId, text)) ?? true,
      run: ({ text }) => {
        const plan = planFrom(labId, text);
        if (putOnLineup(labId, plan)) return '';
        const card = cardsOf(labId).find(({ name }) => name === plan.name);
        // Those who have to live with the plan say what they think of it, on its page.
        if (card) void talkOver(labId, card.id).catch(() => undefined);
        return `${plan.name} is on the line-up for ${dayWords(card?.at ?? plan.at)}, ${dollars(plan.inputPerMUsd)} in and ${dollars(plan.outputPerMUsd)} out for a million tokens${plan.openWeights ? ', with open weights' : ''}.`;
      }
    })
  ];
  if (!cards.length) return list;
  const named = cards.map(({ name, at }) => `${name} (${new Date(at).toDateString()})`).join(', ');
  return [
    ...list,
    power({
      id: 'change_planned_model',
      what: `change a model that stands on the line-up but is not out: another day, name, price or purpose. On it: ${named}. amount: 0. text: the name it has now, then =>, then the same line as for plan_model with only what changes filled in, the rest left empty between the bars`,
      public: false,
      allow: ({ text = '' }: AbilityArgs) => {
        const card = cardIn(text.split('=>')[0]);
        if (!card) return `text has to begin with one of: ${named}`;
        return planProblem(labId, planFrom(labId, text.split('=>')[1], planById(card.id)), card.id) ?? true;
      },
      run: ({ text = '' }) => {
        const [now, next] = text.split('=>');
        const card = cardIn(now);
        if (!card) return '';
        const plan = planFrom(labId, next, planById(card.id));
        const problem = putOnLineup(labId, plan, card.id);
        return problem
          ? ''
          : `${card.name} was changed on the line-up: ${plan.name}, ${dayWords(plan.at)}, ${dollars(plan.inputPerMUsd)} in and ${dollars(plan.outputPerMUsd)} out for a million tokens.`;
      }
    }),
    power({
      id: 'call_off_planned_model',
      what: `take a model off the line-up before its day: ${named}. text: its name`,
      public: false,
      allow: ({ text }: AbilityArgs) => (cardIn(text) ? true : `text has to be one of: ${named}`),
      run: ({ text }) => {
        const card = cardIn(text);
        if (!card) return '';
        takeBack(card.id);
        return `${card.name} was taken off the line-up.`;
      }
    })
  ];
}

/**
 * What the staff of a lab can do to its products once the player, who runs it, has ordered it in words. The same
 * changes as on the admin pages, for whoever says it in a chat instead of using a switch.
 */
export function orderedPowers(actor: Actor): Power[] {
  const lab = actor.kind === 'org' ? labOfActor(actor) : undefined;
  if (!lab || !chairOf(lab.id)) return [];
  const own = liveModels().filter(({ labId }) => labId === lab.id);
  const app = productOfLab(lab.id);
  const product = app && productOf(app.id);
  const page = PAGES.find(({ labId }) => labId === lab.id);
  const power = (rest: Pick<Power, 'id' | 'what' | 'run'> & Partial<Power>): Power => ({
    when: 'ordered',
    public: true,
    weight: 0.4,
    // The change writes itself into the journal and the news.
    recorded: true,
    ...rest
  });
  const make = (change: Change | undefined): string =>
    change ? carryOutAll(lab.id, [change]).join(' ') || 'It was like that already.' : '';
  const list: Power[] = lineupPowers(lab.id, power);

  if (product) {
    const planIn = (text = ''): { id: string; monthlyCents: number } | undefined => {
      const head = halves(text)[0].toLowerCase();
      return product.plans.find(({ id, name }) => head === id || head.includes(name.toLowerCase()));
    };
    const plans = product.plans.map(({ name }) => name).join(', ');
    list.push(
      power({
        id: 'set_app_banner',
        what: `put a line across the top of ${product.name}, or take it off. text: exactly the words of the line, or "off"`,
        allow: ({ text }) => (text?.trim() ? true : 'needs the words of the line'),
        run: ({ text = '' }) => {
          const words = text.trim().replaceAll('"', '');
          return make({ kind: 'banner', text: words.toLowerCase() === 'off' ? '' : words });
        }
      }),
      power({
        id: 'set_plan_usage',
        what: `change how much a plan of ${product.name} includes. text: the plan (${plans}). amount: percent of what it was first sold with; 200 is twice as much`,
        allow: ({ text, amount }: AbilityArgs) =>
          !planIn(text)
            ? `text has to name a plan: ${plans}`
            : amount && amount > 0
              ? true
              : 'needs the percentage',
        run: ({ text, amount = 100 }) => {
          const plan = planIn(text);
          return make(plan && { kind: 'usage', planId: plan.id, percent: amount });
        }
      }),
      power({
        id: 'set_plan_price',
        what: `change what a plan of ${product.name} costs a month. text: the plan (${plans}). amount: US dollars a month`,
        allow: ({ text, amount }: AbilityArgs) =>
          !planIn(text)?.monthlyCents
            ? 'text has to name a plan that costs something'
            : amount && amount > 0
              ? true
              : 'needs the price',
        run: ({ text, amount = 0 }) => {
          const plan = planIn(text);
          return make(plan && { kind: 'price', planId: plan.id, monthlyCents: amount * 100 });
        }
      })
    );
  }

  if (own.length) {
    const priced = own
      .slice(0, 8)
      .map(
        ({ name, inputPerMUsd, outputPerMUsd }) =>
          `${name} (${dollars(inputPerMUsd)} in, ${dollars(outputPerMUsd)} out)`
      )
      .join(', ');
    list.push(
      power({
        id: 'set_model_price',
        what: `change the API price of a model: ${priced}. text: the model's name, a colon, the new input price per million tokens in dollars. amount: the new output price`,
        allow: ({ text, amount }: AbilityArgs) =>
          !namedModel(text ?? '', own)
            ? 'text has to begin with one of your models'
            : amount && amount > 0
              ? true
              : 'needs the output price',
        run: ({ text = '', amount = 0 }) => {
          const model = namedModel(text, own)?.model;
          if (!model) return '';
          const input = Number.parseFloat(halves(text)[1].replace('$', ''));
          return make({
            kind: 'model_price',
            modelId: model.id,
            inputPerMUsd: input > 0 ? input : (model.inputPerMUsd * amount) / model.outputPerMUsd,
            outputPerMUsd: amount
          });
        }
      })
    );
  }

  // All of them: it is mostly an old one that is given away.
  const closed = own.filter(({ openWeights }) => !openWeights);
  if (closed.length)
    list.push(
      power({
        id: 'open_weights',
        what: `give the weights of a model away on Hugging Face, for good: ${closed.map(({ name }) => name).join(', ')}. Anybody can then copy, change and run it, and no copy can ever be called back. When it is ordered you do it, and say once, in your own words, what that means. text: the model's name, a colon, the licence (${Object.values(
          LICENSES
        )
          .map(({ name }) => name)
          .join(
            ', '
          )}), and conditions if there are any; without a licence it goes out under your own terms. amount: in how many days, when a later day was named; nothing for right now`,
        allow: ({ text = '' }: AbilityArgs) =>
          !namedModel(text, closed)
            ? `text has to begin with one of: ${closed.map(({ name }) => name).join(', ')}`
            : true,
        run: ({ text = '', amount }) => {
          const model = namedModel(text, closed)?.model;
          // Nobody is asked for a licence: whoever names none keeps the terms in their own hands.
          const license = licenseIn(text) ?? 'own';
          return make(
            model && {
              kind: 'open_weights',
              modelId: model.id,
              license,
              gated: /\bgated?\b|name and (an )?(e-?mail|address)/i.test(text),
              text: licenseIn(text) === 'own' ? halves(text)[1] : '',
              ...(amount && amount > 0 && { at: morningIn(amount) })
            }
          );
        }
      })
    );
  const planned = own.filter(({ id }) => plannedOpening(id));
  if (planned.length)
    list.push(
      power({
        id: 'call_off_open_weights',
        what: `call off that the weights of a model are given away on the day that was set: ${planned.map(({ name }) => name).join(', ')}. text: the model's name`,
        public: false,
        allow: ({ text = '' }: AbilityArgs) =>
          namedModel(text, planned)
            ? true
            : `text has to be one of: ${planned.map(({ name }) => name).join(', ')}`,
        run: ({ text = '' }) => {
          const model = namedModel(text, planned)?.model;
          return model && callOffOpening(lab.id, model.id)
            ? `The weights of ${model.name} stay with ${lab.name}: the opening was called off.`
            : '';
        }
      })
    );

  if (page) {
    const running = incidentsOf(page.host, 90).find(isOpen);
    list.push(
      power({
        id: 'open_incident',
        recorded: false,
        what: `open an incident on your status page. From then on that part really fails for people. text: a title like "Elevated errors on ${page.components[0]}" with what is affected (${page.components.join(', ')}), a colon, the first update`,
        allow: ({ text }) => (text?.trim() ? true : 'needs a title'),
        run: ({ text = '' }) => {
          const [head, update] = halves(text);
          // Sometimes only the part is named before the colon. That says where, not what.
          const title = page.components.includes(head) ? `Problems with ${head}` : head;
          const said = text.toLowerCase();
          const hit = page.components.filter((name) => said.includes(name.split(' (')[0].toLowerCase()));
          const id = declareIncident(page.host, {
            title: title.slice(0, 120),
            impact: /unavailable|outage|offline/i.test(title) ? 'critical' : 'minor',
            components: hit.length ? hit : page.components.slice(0, 1),
            text: update || 'We are currently investigating this issue.'
          });
          return id ? `${lab.name} opened an incident on its status page: ${title.slice(0, 120)}.` : '';
        }
      })
    );
    if (running)
      list.push(
        power({
          id: 'close_incident',
          recorded: false,
          what: `close the open incident "${running.title}" on your status page, running since ${new Date(running.from).toUTCString()}. text: the last update, what it was and that it is over`,
          run: ({ text }) => {
            updateIncident(running.id, 'resolved', text?.trim() || 'This incident has been resolved.');
            const minutes = Math.max(1, Math.round((clock.now() - running.from) / 60_000));
            return `${lab.name} closed its incident "${running.title}" after ${minutes} minutes.`;
          }
        })
      );
  }
  return list;
}
