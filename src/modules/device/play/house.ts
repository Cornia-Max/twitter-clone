import { controls, holdingOf } from '@/world/holdings';
import { orgOf } from '@/world/orgs';
import { fields, no, OFF, plain, report } from '@/world/orders';
import { grantPowers } from '@/world/powers';
import { answerReview, appsOf, changeApp, changed, isOff, takeOff } from './changed';
import { play, storeApps, writeReviews } from './store';
import type { Actor } from '@/contracts/actors';
import type { Unsubscribe } from '@/contracts/common';
import type { Line } from '@/world/orders';
import type { Power } from '@/world/powers';
import type { StoreApp } from './catalogue';

/* The page of a company's app on Google Play, in the hands of its people. */

const linkOf = (app: StoreApp): string => `https://play.google.com/store/apps/details?id=${app.id}`;
const appsFor = (actor: Actor): StoreApp[] => {
  const ids = appsOf(holdingOf(actor.id)?.domain ?? orgOf(actor)?.domain);
  return storeApps().filter(({ id }) => ids.includes(id));
};

async function change(actor: Actor, text: string): Promise<string> {
  const wish = fields(text, ['app', 'summary', 'description', 'store', 'review', 'answer']);
  const apps = appsFor(actor);
  const said = plain(wish.app ?? wish.head);
  const app = apps.length === 1 ? apps[0] : apps.find(({ name }) => said.includes(plain(name)));
  if (!app) return no(`it was not said which app: ${apps.map(({ name }) => name).join(', ')}`);
  const lines: Line[] = [];
  if (wish.summary) {
    changeApp(app.id, (one) => void (one.summary = wish.summary!.slice(0, 80)));
    lines.push({ what: `changed the short text of ${app.name}, ${linkOf(app)}` });
  }
  if (wish.description) {
    changeApp(app.id, (one) => void (one.description = wish.description!.slice(0, 4000)));
    lines.push({ what: `changed the description of ${app.name}, ${linkOf(app)}` });
  }
  if (wish.store) {
    const off = OFF.test(wish.store) || /out|remove|take|down|unpublish/i.test(wish.store);
    if (off === isOff(app.id))
      lines.push({
        what: `take ${app.name} ${off ? 'out' : 'in'}`,
        error: `it is ${off ? 'out' : 'in'} already`
      });
    else {
      takeOff(app.id, off);
      lines.push({
        what: off
          ? `took ${app.name} out of the store: nobody can install it now, who has it keeps it`
          : `put ${app.name} back into the store, ${linkOf(app)}`
      });
    }
  }
  if (wish.answer) {
    await writeReviews(app);
    const list = play.get().reviews[app.id] ?? [];
    const { replies = {} } = changed.get().byApp[app.id] ?? {};
    const open = list.filter(({ id }) => !replies[id]);
    const words = plain(wish.review ?? '');
    const review =
      list.find((one) => !!words && (plain(one.text).includes(words) || plain(one.name) === words)) ??
      (/worst|angriest|bad/i.test(wish.review ?? '')
        ? [...open].sort((a, b) => a.stars - b.stars)[0]
        : (!words && open.length === 1) || /last|latest|newest/i.test(wish.review ?? '')
          ? [...open].sort((a, b) => b.at - a.at)[0]
          : undefined);
    if (review) answerReview(app.id, review.id, wish.answer);
    lines.push({
      what: `answered the review of ${review?.name ?? 'somebody'}: "${wish.answer.slice(0, 160)}", ${linkOf(app)}`,
      ...(!review && {
        error: !list.length
          ? 'the reviews cannot be read right now'
          : `${words ? 'no such review is there' : 'it was not said which review'}. Open are ${open
              .slice(0, 5)
              .map(({ name, stars, text: said_ }) => `${name} (${stars} stars): "${said_.slice(0, 60)}"`)
              .join(', ')}`
      })
    });
  }
  return report(actor.name, 'Google Play', lines);
}

export function housePowers(actor: Actor): Power[] {
  const apps = controls(actor.id) ? appsFor(actor) : [];
  if (!apps.length) return [];
  const known = apps
    .flatMap(({ id }) => play.get().reviews[id] ?? [])
    .slice(0, 5)
    .map(({ name, stars, text }) => `${name} (${stars} stars): "${text.replace(/\s+/g, ' ').slice(0, 70)}"`);
  return [
    {
      id: 'play_app',
      what: `the page of ${apps.map(({ name }) => name).join(', ')} on Google Play. text: on lines of their own "app: name", then "summary: up to 80 characters", "description:", "store: out" or "in", or "review: whose, or words of it, or the worst, or the latest" with "answer: up to 350 characters". Apple's App Store has no page here. Reviews known: ${known.join('; ') || 'none read yet'}`,
      when: 'ordered',
      public: true,
      announces: false,
      weight: 0.2,
      allow: ({ text }) => (text?.trim() ? true : 'needs a text'),
      run: ({ text = '' }) => change(actor, text)
    }
  ];
}
export const startHouse = (): Unsubscribe[] => [grantPowers('play.house', housePowers)];
