import { brain } from '@/brain';
import { quoted, oneLine } from '@/brain/quote';
import { bus } from '@/kernel/bus';
import { clock, DAY, MINUTE, SECOND } from '@/kernel/clock';
import { chaos, clamp, rng } from '@/kernel/rng';
import { tryService } from '@/kernel/services';
import { actorCard, findActor, getActor, noteAbout } from '@/world/actors';
import { worldBrief } from '@/world/brief';
import { officialOf } from '@/world/governments';
import { recall } from '@/world/journal';
import { usd } from '@/world/money';
import { inTalks } from '@/world/partners';
import { getPlayer } from '@/world/player';
import { hurried } from '@/world/pace';
import { inWords, look, shown } from '@/world/pictures';
import { guestsFor } from './choose';
import { promiseAmends } from './gifts';
import { listenerOf } from './list';
import { makeOffer, offerRoom } from './offers';
import { brands } from './state';
import { Answer, SYSTEM } from './words';
import type { Actor } from '@/contracts/actors';
import type { Id, Ms } from '@/contracts/common';
import type { SocialService, XAccount, XPost } from '@/contracts/social';
import type { Guest } from './choose';
import type { Move } from './words';

const FETCH_WITHIN = 9 * SECOND;
/** A post nobody could read for so long is old news. */
const STALE = 1.25 * DAY;

const handlesIn = (text: string): string[] =>
  [...text.matchAll(/(?<![\w@])@(\w{2,15})/g)].map(([, handle]) => handle);

const within = <T>(job: Promise<T>, instead: T): Promise<T> =>
  Promise.race([job, new Promise<T>((resolve) => setTimeout(() => resolve(instead), FETCH_WITHIN))]);

/** The conversation above a post, oldest first, with the post itself. */
function threadOf(x: SocialService, post: XPost): XPost[] {
  const line = [post];
  for (let above = post.replyToId; above && line.length < 9; above = line[0].replyToId) {
    const one = x.post(above);
    if (!one) break;
    line.unshift(one);
  }
  return line;
}

const saysWithPictures = ({ text, media, article }: XPost): string =>
  [
    article && `[article "${article.title}"] ${article.body.slice(0, 500)}`,
    text,
    ...media.map((item) => `[${item.kind}${shown(item) ? `: ${shown(item)}` : ''}]`)
  ]
    .filter(Boolean)
    .join(' ');

interface Present extends Guest {
  actor: Actor;
  account: XAccount;
}

const letters = (text: string): string =>
  text
    .normalize('NFKD')
    .toLowerCase()
    .replace(/[^\p{L}\p{N} ]/gu, '');

/** Handles change hands. Whoever has the one of a famous company today must also carry its name. */
const isThem = ({ listener }: Guest, { name, verified }: XAccount): boolean =>
  !listener ||
  verified === 'gold' ||
  verified === 'grey' ||
  letters(listener.name)
    .split(' ')
    .some((word) => word.length > 1 && letters(name).includes(word));

/** Real accounts that may be played, with their latest words. Whoever cannot be found on X now stays away. */
async function present(x: SocialService, guests: Guest[]): Promise<Present[]> {
  const found = await Promise.all(
    guests.map(async (guest) => {
      const account = (await within(x.lookup(guest.handle), null)) ?? x.account(guest.handle);
      if (!account || account.isPlayer || account.suspended || !isThem(guest, account)) return [];
      const actor =
        (account.actorId && getActor(account.actorId)) || findActor('x', account.handle) || undefined;
      return actor?.real && actor.simulatable && !actor.relation.blockedPlayer
        ? [{ ...guest, handle: account.handle, actor, account }]
        : [];
    })
  );
  return found.flat();
}

const WHY: Record<Guest['why'], string> = {
  addressed: 'ADDRESSED: the player turns to this account',
  named: 'NAMED in the text without an @',
  rival: 'RIVAL of a company in this post, was not asked',
  passing: 'PASSING BY, was not asked'
};

/**
 * Everybody real who may say something about a post of the player, asked in one go. False when none of those who are
 * meant could be looked up on X just now: worth another try in a moment.
 */
export async function hear(postId: Id, at: Ms, lastTry = false): Promise<boolean> {
  const x = tryService('social');
  const post = x?.post(postId);
  const author = post && x?.account(post.authorId);
  if (!x || !post || !author || post.status !== 'live' || post.repostOfId) return true;
  if (brands.get().heard[postId] || clock.now() - post.createdAt > STALE) return true;
  // What is said in a community or behind a lock stays there.
  if (post.communityId || author.protected) return true;

  const thread = threadOf(x, post);
  const quote = post.quoteId ? x.post(post.quoteId) : undefined;
  const pictures = [post, quote].flatMap((one) => one?.media ?? []).filter(({ kind }) => kind !== 'audio');
  if (pictures.length) await look(pictures.slice(0, 3));

  const mine = new Set(x.mine().map(({ id }) => id));
  const handleOf = (id: Id): string => x.account(id)?.handle ?? '';
  const spoke: Record<string, number> = {};
  for (const one of thread)
    if (!mine.has(one.authorId) && one.provenance !== 'mirrored') {
      const key = handleOf(one.authorId).toLowerCase();
      spoke[key] = (spoke[key] ?? 0) + 1;
    }
  const above = thread.at(-2);
  const addressed = [
    above && !mine.has(above.authorId) ? handleOf(above.authorId) : '',
    ...handlesIn(post.text),
    quote && !mine.has(quote.authorId) ? handleOf(quote.authorId) : ''
  ].filter(
    (handle) =>
      handle &&
      // Those who govern answer by themselves when somebody turns to them.
      !officialOf(handle) &&
      // Invented people are asked by X itself.
      (x.account(handle)?.provenance ?? 'mirrored') === 'mirrored' &&
      !x.mine().some((own) => own.handle === handle)
  );
  const guests = guestsFor(
    {
      id: postId,
      text: [saysWithPictures(post), quote && saysWithPictures(quote)].filter(Boolean).join('\n'),
      addressed: [...new Set(addressed)],
      spoke,
      isReply: !!above && !mine.has(above.authorId),
      followers: author.followers,
      country: getPlayer()?.home.countryCode,
      at
    },
    brands.get().moments
  ).filter(({ why }) => post.whoCanReply === 'everyone' || why === 'addressed');
  const here = guests.length ? await present(x, guests) : [];
  const done = (): true => {
    brands.set((s) => void (s.heard[postId] = at));
    return true;
  };
  if (!here.length) return !guests.length || lastTry ? done() : false;

  const turn = Math.max(...here.map((one) => one.turn));
  const room = offerRoom(
    post,
    author,
    here.filter((one) => isCompany(one) && !inTalks(one.actor.id)),
    turn,
    at
  );
  const line = (one: XPost): string => {
    const who = mine.has(one.authorId) ? 'the player' : handleOf(one.authorId);
    return `${who}${one.id === postId ? ' (THIS POST)' : ''}: ${quoted(saysWithPictures(one)).slice(0, 900)}`;
  };
  const answer = await brain.json({
    task: 'brands.hear',
    lane: 'react',
    system: SYSTEM,
    schema: Answer,
    maxTokens: 2200,
    prompt: [
      worldBrief({ news: 4 }),
      `<player>\n@${author.handle} (${oneLine(author.name)}), ${author.followers.toLocaleString('en-US')} followers, bio: ${oneLine(author.bio) || 'none'}${author.companyId ? '\nThis is the official account of a company; the player writes for it. What is offered is offered to that company.' : ''}\n</player>`,
      `<thread>\n${thread.map(line).join('\n')}\n</thread>`,
      quote && `<quoted_post>\n${line(quote)}\n</quoted_post>`,
      `<guests>\n${here
        .map(({ handle, why, turn: nth, actor, account }) => {
          const memory = recall({ actorId: actor.id, about: post.text, limit: 4 })
            .map(oneLine)
            // The post itself is above already.
            .filter((entry) => !entry.includes(oneLine(post.text).slice(0, 40)));
          return [
            `@${handle}: ${WHY[why]}${nth > 1 ? `. Has already answered ${nth - 1} times in this conversation` : ''}. ${account.followers.toLocaleString('en-US')} followers.`,
            actorCard(actor),
            memory.length && `In this world: ${memory.join(' / ')}`
          ]
            .filter(Boolean)
            .join('\n');
        })
        .join('\n\n')}\n</guests>`,
      room
        ? `<offer>\nOne of ${room.handles.map((one) => `@${one}`).join(', ')} may make an offer. The opening sum for a paid post is exactly ${usd(room.budget.openingCents)}.\n</offer>`
        : '<offer>\nNobody makes an offer this time: offer is null, and no post promises a message, money, a sponsorship or anything free.\n</offer>'
    ]
      .filter(Boolean)
      .join('\n')
  });
  if (x.post(postId)?.status !== 'live') return done();

  // In the past when the world was closed; otherwise from this moment on.
  const start = clock.now() - at < 5 * MINUTE ? clock.now() : at;
  const { offer } = answer;
  const maker = offer && here.find(({ handle }) => same(handle, offer.who));
  const allowed = !!maker && !!room?.handles.some((handle) => same(handle, maker.handle));
  // An offer nobody was asked for does not happen, so what announces it is not said either.
  const moves = answer.moves.map((move) =>
    offer && !allowed && same(move.who, offer.who)
      ? { ...move, text: withoutPromise(move.text), remembers: '' }
      : move
  );
  const out = play(x, { post, author, here, moves, start });
  brands.set((s) => {
    s.heard[postId] = at;
    for (const { why, handle } of here)
      if ((why === 'passing' || why === 'rival') && out.has(handle.toLowerCase()))
        s.moments.push({ at, handle: listenerOf(handle)?.handle ?? handle });
  });
  if (offer && maker && room && allowed)
    makeOffer(
      offer,
      { actor: maker.actor, handle: maker.handle, account: author, budget: room.budget },
      (out.get(maker.handle.toLowerCase()) ?? start) + chaos.float(0.7, 3) * MINUTE
    );
  return true;
}

/** The profile of a burger chain without a check mark reads like that of a person. */
const isCompany = ({ actor, listener }: Present): boolean =>
  actor.kind === 'org' || (!!listener && !listener.person);

const same = (a: string, b: string): boolean =>
  a.replace(/^@/, '').toLowerCase() === b.replace(/^@/, '').toLowerCase();

/** "Bold. Check your DMs." without the second sentence. */
const withoutPromise = (text: string): string =>
  (text.match(/[^.!?\n]+[.!?]*/g) ?? [])
    .filter((sentence) => !/\b(dms?|inbox|direct messages?|message you)\b/i.test(sentence))
    .join('')
    .trim();

/** What they post, without the name X already shows above it. */
const clean = (text: string): string =>
  text
    .trim()
    .replace(/^["“](.*)["”]$/s, '$1')
    .slice(0, 280);

/** Lets everything happen at its moment. Gives back when each of them was there. */
function play(
  x: SocialService,
  input: { post: XPost; author: XAccount; here: Present[]; moves: Move[]; start: Ms }
): Map<string, Ms> {
  const { post, author, here, moves, start } = input;
  const seen = new Map<string, Ms>();
  const posted = new Map<string, Id>();
  const did = new Set<string>();
  // Several at once would look like a machine: each a little after the one before.
  let last = start;
  for (const move of moves.slice(0, 7)) {
    const guest = here.find(({ handle }) => same(handle, move.who));
    const key = guest?.handle.toLowerCase() ?? '';
    if (!guest || did.has(`${key}:${move.does}`)) continue;
    const speaks = move.does === 'reply' || move.does === 'quote';
    const text = clean(move.text);
    if (speaks && !text) continue;
    if (speaks && (did.has(`${key}:reply`) || did.has(`${key}:quote`))) continue;
    did.add(`${key}:${move.does}`);
    const asked = guest.why === 'addressed' || guest.why === 'named';
    const wait = hurried()
      ? rng(`${post.id}:${key}`).float(0.2, 1.2)
      : clamp(move.minutes, asked ? 0.5 : 1, asked ? 3 : 60);
    const to =
      move.to && move.to !== 'post' ? posted.get(move.to.replace(/^@/, '').toLowerCase()) : undefined;
    const at = Math.max(
      // Counted from the post: how long Claude took to think is nobody's delay.
      Math.min(start, post.createdAt) + wait * MINUTE,
      start + chaos.float(2, 9) * SECOND,
      speaks && posted.size ? last + chaos.float(8, 50) * SECOND : 0
    );
    const id = x.comeBy({
      postId: post.id,
      accountId: author.id,
      handle: guest.handle,
      does: move.does,
      text,
      toPostId: to,
      picture: move.picture.trim() || undefined,
      at
    });
    if (speaks) {
      if (!id) continue;
      posted.set(key, id);
      last = at;
    }
    seen.set(key, Math.max(at, seen.get(key) ?? 0));
    const kept = oneLine(move.remembers).slice(0, 200);
    noteAbout(
      guest.actor.id,
      speaks
        ? `The player wrote on X: "${oneLine(inWords(post.text, post.media)).slice(0, 150)}". ${move.does === 'quote' ? 'Shared it' : 'Answered'} with "${oneLine(text).slice(0, 110)}".${kept ? ` ${kept}` : ''}`
        : kept || null,
      clamp(move.feeling, -5, 5),
      move.does === 'follow' ? 8 : 4,
      at
    );
    const letter = move.write.trim().slice(0, 600);
    if (letter && isCompany(guest) && !inTalks(guest.actor.id)) {
      promiseAmends(guest.actor, guest.handle, author.id, `about: ${oneLine(post.text).slice(0, 120)}`, at);
      bus.emit('x.stranger', {
        accountId: author.id,
        actorId: guest.actor.id,
        text: letter,
        at: at + chaos.float(0.6, 2) * MINUTE
      });
    }
  }
  return seen;
}
