import { clock, DAY } from '@/kernel/clock';
import { currentCompany, founded } from '@/world/company';
import { controls } from '@/world/holdings';
import { orgOf } from '@/world/orgs';
import { fields, newest, no, OFF, plain, report } from '@/world/orders';
import { draw } from '@/world/pictures';
import { grantPowers } from '@/world/powers';
import { BOARD_NAMES, boardJobs } from './boards';
import { deletePost, editPost, publish, removeComment } from './feed';
import { savePage } from './network';
import {
  addressOf,
  authorOf,
  changePage,
  layJobs,
  pageOf,
  pinPost,
  postOpening,
  putBack,
  takeOff
} from './pages';
import { linkedin, PAGE, posts, hiring } from './state';
import { setJobStatus } from './jobs';
import type { Actor } from '@/contracts/actors';
import type { Id, Unsubscribe } from '@/contracts/common';
import type { Line } from '@/world/orders';
import type { Power } from '@/world/powers';
import type { Post } from './types';

/*
 * The LinkedIn page of a company the player runs, in the hands of its people: they post, change and delete there when
 * they are told to, and it is the same as when the head does it on the page.
 */

const linkOf = (path: string): string => `https://www.linkedin.com${path}`;
const postsOf = (author: Id): Post[] =>
  posts
    .get()
    .items.filter(({ authorId, deleted }) => authorId === author && !deleted)
    .sort((a, b) => b.at - a.at);

const art = async (actor: Actor, brief: string): Promise<Awaited<ReturnType<typeof draw>>> =>
  draw({ brief, by: actor, task: 'people.art', lane: 'react' }).catch(() => null);

async function post(actor: Actor, text: string): Promise<string> {
  const author = authorOf(actor.id);
  const wish = fields(text, ['text', 'picture', 'pin'], ['text']);
  const words = [wish.text, wish.head].filter(Boolean).join('\n\n').trim();
  if (!words) return no('there is nothing to say yet');
  if (words.length > 3000)
    return no(`a post on LinkedIn has at most 3,000 characters, this has ${words.length}`);
  const media = wish.picture
    ? await art(
        actor,
        `${wish.picture}\nThe picture goes with this post on LinkedIn: "${words.slice(0, 500)}"`
      )
    : null;
  const made = publish({ text: words, as: author, ...(media && { media: [media] }) });
  const pinned = !!wish.pin && !OFF.test(wish.pin);
  if (pinned) pinPost(author, made.id);
  return `${actor.name} posted on its LinkedIn page${pinned ? ' and pinned it to the top' : ''}: "${words.slice(0, 240)}"${wish.picture && !media ? ' (without the picture, which nobody could draw just now)' : ''} ${linkOf(`/feed/update/${made.id}`)}`;
}

const DAY_NAMES: [RegExp, number][] = [
  [/\btoday\b/i, 0],
  [/\byesterday\b/i, 1]
];
/** The posts somebody means who says it in passing. A text when they have to say more. */
export function whichPosts(all: Post[], said: string): Post[] | string {
  const words = plain(said);
  const exact = words.length > 6 ? all.filter(({ text }) => plain(text).includes(words)) : [];
  if (exact.length) return exact;
  const day = DAY_NAMES.find(([name]) => name.test(said));
  if (day) {
    const at = new Date(clock.now() - day[1] * DAY).toDateString();
    const then = all.filter((one) => new Date(one.at).toDateString() === at);
    return then.length ? then : `nothing was posted there ${day[1] ? 'yesterday' : 'today'}`;
  }
  const last = newest(said) ?? (/\b(?:last|latest|newest)\b/i.test(said) ? 1 : null);
  if (last) return all.slice(0, last);
  if (/\b(?:all|every)\b/i.test(said)) return all;
  const told = words
    .split(' ')
    .filter((word) => word.length > 3 && !/^(post|about|with|that|linkedin)$/.test(word));
  const about = told.length ? all.filter(({ text }) => told.every((word) => plain(text).includes(word))) : [];
  if (about.length === 1 || (!about.length && all.length === 1)) return about.length ? about : all;
  return `it is not clear which post is meant. There are ${(about.length ? about : all)
    .slice(0, 5)
    .map(({ text }) => `"${text.replace(/\s+/g, ' ').slice(0, 60)}"`)
    .join(', ')}`;
}

async function change(actor: Actor, text: string): Promise<string> {
  const author = authorOf(actor.id);
  const wish = fields(text, ['do', 'text', 'comment'], ['text', 'comment']);
  const all = postsOf(author);
  if (!all.length) return no(`${actor.name} has no posts on LinkedIn`);
  const meant = whichPosts(all, wish.head);
  if (typeof meant === 'string') return no(meant);
  if (!meant.length) return no(`no post there fits "${wish.head.slice(0, 60)}"`);
  const act = wish.do ?? (wish.text ? 'edit' : '');
  const lines: Line[] = [];
  for (const one of meant.slice(0, 20)) {
    const quoted = `the post "${one.text.slice(0, 70)}"`;
    const link = linkOf(`/feed/update/${one.id}`);
    if (/unpin/i.test(act)) {
      if (pageOf(author)?.pinnedId !== one.id)
        lines.push({ what: `unpin ${quoted}`, error: 'it is not pinned' });
      else {
        pinPost(author, undefined);
        lines.push({ what: `unpinned ${quoted}, ${link}` });
      }
    } else if (/pin/i.test(act)) {
      pinPost(author, one.id);
      lines.push({ what: `pinned ${quoted} to the top, ${link}` });
    } else if (/comment/i.test(act)) {
      const wanted = plain(wish.comment ?? '');
      const comment = one.comments.find(({ text: said }) => !!wanted && plain(said).includes(wanted));
      if (comment) removeComment(one.id, comment.id);
      lines.push({
        what: `removed a comment under ${quoted}, ${link}`,
        ...(!comment && { error: 'no such comment is there' })
      });
    } else if (/delete|remove|take/i.test(act)) {
      deletePost(one.id);
      lines.push({ what: `deleted ${quoted}` });
    } else if (wish.text) {
      editPost(one.id, wish.text.slice(0, 3000));
      lines.push({ what: `changed ${quoted}, ${link}` });
    } else return no('it was not said what happens to the post');
  }
  return report(actor.name, 'its LinkedIn page', lines);
}

async function page(actor: Actor, text: string): Promise<string> {
  const author = authorOf(actor.id);
  const wish = fields(text, ['tagline', 'about', 'website', 'picture', 'cover']);
  const own = author === PAGE ? linkedin.get().page : null;
  if (author === PAGE && !own) return no(`${actor.name} has no page on LinkedIn yet`);
  const [logo, cover] = await Promise.all([
    wish.picture ? art(actor, `${wish.picture}\nA square logo picture for ${actor.name} on LinkedIn.`) : null,
    wish.cover
      ? art(
          actor,
          `${wish.cover}\nA very wide cover banner (6:1) for the LinkedIn page of ${actor.name}. No small text.`
        )
      : null
  ]);
  const patch = {
    ...(wish.tagline && { tagline: wish.tagline.slice(0, 120) }),
    ...(wish.about && { about: wish.about.slice(0, 2000) }),
    ...(wish.website && { website: wish.website }),
    ...(logo && { logoUrl: logo.url }),
    ...(cover && { coverUrl: cover.url })
  };
  const lines: Line[] = [];
  const named: Record<string, string> = { logoUrl: 'picture', coverUrl: 'cover' };
  if (Object.keys(patch).length) {
    if (own) savePage({ ...own, ...patch });
    else changePage(author, (one) => void Object.assign(one, patch));
    lines.push({
      what: `changed the ${Object.keys(patch)
        .map((key) => named[key] ?? key)
        .join(' and the ')} of the page, ${linkOf(`/company/${own?.slug ?? addressOf(actor.id)}`)}`
    });
  }
  if ((wish.picture && !logo) || (wish.cover && !cover))
    lines.push({ what: 'change the picture', error: 'nobody could draw it just now' });
  return report(actor.name, 'its LinkedIn page', lines);
}

const boardOf = async (actor: Actor): Promise<ReturnType<typeof layJobs>> => {
  const domain = orgOf(actor)?.domain;
  const real = (await Promise.all(BOARD_NAMES.map((name) => boardJobs(name).catch(() => [])))).flat();
  return layJobs(real).filter((job) => !!domain && job.domain === domain);
};

async function job(actor: Actor, text: string): Promise<string> {
  const wish = fields(text, ['do', 'location', 'text'], ['text']);
  const title = wish.head.split('\n')[0].trim();
  if (!title) return no('it was not said which position');
  const back = /back|reopen/i.test(wish.do ?? '');
  if (/post|new|publish/i.test(wish.do ?? '') || (!wish.do && wish.text)) {
    if (authorOf(actor.id) === PAGE)
      return no('its positions are posted in Hiring on LinkedIn, with the pay and who gets the applications');
    if (!wish.text) return no('the advertisement has no words yet');
    const made = postOpening(actor.id, { title, location: wish.location ?? '', text: wish.text });
    return `${actor.name} posted the position "${made.title}" on LinkedIn: ${linkOf(`/jobs/view/${made.id}`)}`;
  }
  if (authorOf(actor.id) === PAGE) {
    const mine = Object.values(hiring.get().jobs).find((one) => plain(one.title).includes(plain(title)));
    if (!mine) return no(`no position of ${actor.name} is called "${title.slice(0, 60)}"`);
    setJobStatus(mine.id, back ? 'open' : 'closed');
    return `${actor.name} ${back ? 'opened' : 'closed'} the position "${mine.title}" on LinkedIn. ${linkOf(`/jobs/view/${mine.id}`)}`;
  }
  if (back) {
    const off = (pageOf(actor.id)?.jobsOff ?? []).filter(
      (one) => /\ball\b/i.test(title) || plain(one.title).includes(plain(title))
    );
    if (!off.length) return no(`no position called "${title.slice(0, 60)}" was taken down`);
    for (const { id } of off) putBack(actor.id, id);
    return report(
      actor.name,
      'its LinkedIn page',
      off.map((one) => ({ what: `put the position "${one.title}" back, ${linkOf(`/jobs/view/${one.id}`)}` }))
    );
  }
  const all = await boardOf(actor);
  if (!all.length) return no(`no open positions of ${actor.name} are known`);
  const words = plain(title);
  const hit =
    /^\W*all\b/i.test(title) && words.split(' ').length < 4
      ? all
      : all.filter((one) => plain(one.title).includes(words));
  if (!hit.length)
    return no(
      `no open position is called "${title.slice(0, 60)}". There are ${all.length}, among them ${all
        .slice(0, 5)
        .map((one) => `"${one.title}"`)
        .join(', ')}`
    );
  if (hit.length > 12 && hit.length !== all.length)
    return no(`${hit.length} positions fit "${title.slice(0, 60)}", say which`);
  for (const one of hit) takeOff(actor.id, one);
  return hit.length > 6
    ? `${actor.name} took ${hit.length} open positions off LinkedIn. They can be put back.`
    : report(
        actor.name,
        'its LinkedIn page',
        hit.map((one) => ({ what: `took the position "${one.title}" down` }))
      );
}

export function housePowers(actor: Actor): Power[] {
  const own = !!founded(actor.id);
  if (own && founded(actor.id)?.id !== currentCompany()?.id) return [];
  if (own ? !linkedin.get().page : !controls(actor.id) || actor.kind !== 'org') return [];
  const pinned = posts.get().items.find(({ id }) => id === pageOf(authorOf(actor.id))?.pinnedId);
  const recent = postsOf(authorOf(actor.id))
    .slice(0, 5)
    .map(({ text }) => `"${text.replace(/\s+/g, ' ').slice(0, 60)}"`);
  const power = (rest: Pick<Power, 'id' | 'what' | 'run'> & Partial<Power>): Power => ({
    when: 'ordered',
    public: true,
    announces: false,
    weight: 0.15,
    allow: ({ text }) => (text?.trim() ? true : 'needs a text'),
    ...rest
  });
  return [
    power({
      id: 'li_post',
      what: `post on the LinkedIn page of ${actor.name}. text: the post in its final words, up to 3,000 characters; before it, if wanted, on lines of their own "picture: what is on it", "pin: yes", then "text: the post"`,
      weight: 0.3,
      announces: true,
      run: ({ text = '' }) => post(actor, text)
    }),
    power({
      id: 'li_change',
      what: `posts on the LinkedIn page of ${actor.name}. text: first line which, by words out of it or "our last post"; then "do: delete", "pin", "unpin" or "edit" with "text: the new words", or "do: comment" with "comment: words of the one to remove". There now: ${recent.join(', ') || 'none'}${pinned ? `; pinned: "${pinned.text.slice(0, 40)}"` : ''}`,
      run: ({ text = '' }) => change(actor, text)
    }),
    power({
      id: 'li_page',
      what: `the LinkedIn page of ${actor.name} itself. text: on lines of their own "tagline:", "about:", "website:", "picture: what is on it", "cover: what is on it"`,
      run: ({ text = '' }) => page(actor, text)
    }),
    power({
      id: 'li_job',
      what: `open positions of ${actor.name} on LinkedIn. text: first line the title; then "do: post" with "location:" and "text: the advertisement", or "do: down", or "do: back" for one that was taken down. "all" means every one`,
      run: ({ text = '' }) => job(actor, text)
    })
  ];
}

export const startHouse = (): Unsubscribe[] => [grantPowers('people.house', housePowers)];
