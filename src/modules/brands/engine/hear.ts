import { brain } from '@/brain';
import { quoted, oneLine } from '@/brain/quote';
import { bus } from '@/kernel/bus';
import { clock, DAY, MINUTE, SECOND } from '@/kernel/clock';
import { chaos, clamp, rng } from '@/kernel/rng';
import { tryService } from '@/kernel/services';
import { findActor, getActor, noteAbout, rememberActor } from '@/world/actors';
import { agreementsWith } from '@/world/agreements';
import { worldBrief } from '@/world/brief';
import { asksForProof } from '@/world/doubt';
import { leaderOf, officialOf } from '@/world/governments';
import { inTalks } from '@/world/partners';
import { getPlayer } from '@/world/player';
import { hurried } from '@/world/pace';
import { inWords, look, shown } from '@/world/pictures';
import { cardOf, isBig, isCompany } from './card';
import { guestsFor, namedIn } from './choose';
import { promiseAmends } from './gifts';
import { listenerOf } from './list';
import { FOR_FOUNDERS, LAUNCH, makeOffer, offerRoom, openBid, roomInWords } from './offers';
import { brands } from './state';
import { Answer, asMessage, asPost, atMost, isWho, promisesFree, same, SYSTEM, wrongWay } from './words';
import type { Id, Ms } from '@/contracts/common';
import type { SocialService, XAccount, XPost } from '@/contracts/social';
import type { Present } from './card';
import type { Guest } from './choose';
import type { AnswerOf } from './words';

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

const letters = (text: string): string =>
  text
    .normalize('NFKD')
    .toLowerCase()
    .replace(/[^\p{L}\p{N}]/gu, '');

/** Handles change hands. Whoever has the one of a famous company today must also carry its name. */
const isThem = ({ listener }: Guest, { name, verified }: XAccount): boolean =>
  !listener ||
  verified === 'gold' ||
  verified === 'grey' ||
  same(listener.name, name) ||
  listener.name.split(' ').some((word) => word.length > 1 && letters(name).includes(letters(word)));

/** Real accounts that may be played, with their latest words. Whoever cannot be found on X now stays away. */
async function present(x: SocialService, guests: Guest[]): Promise<Present[]> {
  const found = await Promise.all(
    guests.map(async (guest) => {
      const account = (await within(x.lookup(guest.handle), null)) ?? x.account(guest.handle);
      if (!account || account.isPlayer || account.suspended || !isThem(guest, account)) return [];
      const met =
        (account.actorId && getActor(account.actorId)) || findActor('x', account.handle) || undefined;
      // Without the golden badge X cannot tell a burger chain from a person: it would shake hands and write from Gmail.
      const actor =
        met?.real && met.kind === 'public_figure' && guest.listener && !guest.listener.person
          ? rememberActor({ ...met, kind: 'org' })
          : met;
      return actor?.real && actor.simulatable && !actor.relation.blockedPlayer
        ? [{ ...guest, handle: account.handle, actor, account }]
        : [];
    })
  );
  return found.flat();
}

/** Whoever has a contract about a post with the player reads it as the one who pays, see the `deals` module. */
const waitsForPost = (actorId: Id, handle: string, text: string): boolean =>
  text.toLowerCase().includes(handle.toLowerCase()) &&
  agreementsWith(actorId).some(
    ({ status, obligations }) =>
      status === 'signed' &&
      obligations.some(
        (duty) => duty.by === 'player' && duty.check?.kind === 'x_post' && duty.status !== 'met'
      )
  );

/** So long an account that is turned to is looked for while others stand there already. */
const PATIENCE = 4 * MINUTE;
const GIVES_UP = 15 * MINUTE;

/**
 * Everybody real who may say something about a post of the player, asked in one go. False when somebody who is meant
 * could not be looked up on X just now: worth another try in a moment. `waited`: how long it has been tried.
 */
export async function hear(postId: Id, at: Ms, waited: Ms = 0): Promise<boolean> {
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
  const turnedTo = [
    above && !mine.has(above.authorId) ? handleOf(above.authorId) : '',
    ...handlesIn(post.text),
    quote && !mine.has(quote.authorId) ? handleOf(quote.authorId) : ''
  ];
  const addressed = turnedTo.filter(
    (handle) =>
      handle &&
      // Those who govern answer by themselves when somebody turns to them.
      !officialOf(handle) &&
      // Invented people are asked by X itself.
      (x.account(handle)?.provenance ?? 'mirrored') === 'mirrored' &&
      !x.mine().some((own) => own.handle === handle)
  );
  const text = [saysWithPictures(post), quote && saysWithPictures(quote)].filter(Boolean).join('\n');
  const country = getPlayer()?.home.countryCode;
  const meant = [...new Set([...addressed, ...namedIn(text, country).map(({ handle }) => handle)])];
  const runs = x.mine().filter(({ companyId }) => companyId);
  const bid = openBid(meant, text, at);
  const guests = guestsFor(
    {
      id: postId,
      text,
      addressed: [...new Set(addressed)],
      answering: turnedTo.filter((handle) => handle && officialOf(handle)),
      spoke,
      isReply: !!above && !mine.has(above.authorId),
      followers: author.followers,
      country,
      at,
      ...(author.companyId && { author: author.handle }),
      own: runs.map(({ handle }) => handle),
      ...(country && country !== 'US' && { leader: leaderOf(country)?.handle }),
      ...(bid && { bidding: true }),
      ...(LAUNCH.test(text) && !isBig(author) && { patrons: FOR_FOUNDERS })
    },
    brands.get().moments
  ).filter(({ why }) => post.whoCanReply === 'everyone' || why === 'addressed');
  const found = guests.length ? await present(x, guests) : [];
  const done = (): true => {
    brands.set((s) => void (s.heard[postId] = at));
    return true;
  };
  const isThere = (guest: Guest): boolean =>
    found.some(({ listener, handle }) =>
      guest.listener ? listener === guest.listener : same(handle, guest.handle)
    );
  // Everybody waits for the one the player turned to: without them the others have nothing to say.
  const missing = guests.some(
    (guest) => (guest.why === 'addressed' || guest.why === 'named') && !!guest.listener && !isThere(guest)
  );
  if (missing && waited < PATIENCE) return false;
  if (!found.length && guests.length && waited < GIVES_UP) return false;
  const here = found.filter(({ actor, handle }) => !waitsForPost(actor.id, handle, text));
  if (!here.length) return done();

  const turn = Math.max(...here.map((one) => one.turn));
  const room = offerRoom({ postId, text, author, here, turn, bid, now: at });
  // Whoever makes an offer also says something in public.
  if (room) room.maker.speaks = true;
  const line = (one: XPost): string => {
    const who = mine.has(one.authorId) ? 'the player' : handleOf(one.authorId);
    return `${who}${one.id === postId ? ' (THIS POST)' : ''}: ${quoted(saysWithPictures(one)).slice(0, 900)}`;
  };
  const must = here.filter(({ speaks }) => speaks);
  // Whoever everybody knows is teased, not examined.
  const wellKnown = runs.some(isBig) || (!LAUNCH.test(text) && meant.some((handle) => listenerOf(handle)));
  const settled = `${must.map(({ handle }) => `@${handle}`).join(' and ')} ${must.length > 1 ? 'have' : 'has'} read this and ${must.length > 1 ? 'write' : 'writes'} a reply or a quote now. That is settled, however small the player is: moves holds ${must.length > 1 ? 'theirs' : 'it'}.`;
  const prompt = [
    worldBrief({ news: 4 }),
    `<player>\n@${author.handle} (${oneLine(author.name)}), ${author.followers.toLocaleString('en-US')} followers, bio: ${oneLine(author.bio) || 'none'}${author.companyId ? '\nThis is the official account of a company; the player writes for it, and it is the company they all talk to.' : ''}\n</player>`,
    `<thread>\n${thread.map(line).join('\n')}\n</thread>`,
    quote && `<quoted_post>\n${line(quote)}\n</quoted_post>`,
    `<guests>\n${here.map((one) => cardOf(one, author, runs)).join('\n\n')}\n</guests>`,
    `<offer>\n${room ? roomInWords(room, author, postId) : 'Nobody makes one this time.'}\n</offer>`,
    must.length > 0 && settled,
    wellKnown &&
      `This is about a name everybody knows. Nobody asks for numbers, timings, proof, details or a demonstration, and nobody waits to see them first: a rival teases, is jealous, puts its own product next to it without a claim about either, congratulates through clenched teeth, or jokes. No two of them say the same thing.`
  ]
    .filter(Boolean)
    .join('\n');
  const ask = (more = ''): Promise<AnswerOf> =>
    brain.json({
      task: 'brands.hear',
      lane: 'react',
      system: SYSTEM,
      schema: Answer,
      maxTokens: 2200,
      prompt: `${prompt}${more}`
    });
  let answer = await ask();
  const doubts = ({ text: said }: AnswerOf['moves'][number]): boolean =>
    wellKnown && !answer.complaint && asksForProof(said);
  const quiet = (): Present[] =>
    must.filter(
      ({ account }) =>
        !answer.moves.some(
          (move) =>
            (move.does === 'reply' || move.does === 'quote') &&
            !!move.text.trim() &&
            !doubts(move) &&
            isWho(move.who, account)
        )
    );
  // "A burger is on the house" and then no burger: a word of theirs has to be true here.
  const sends = ({ actor, handle }: Present): boolean =>
    brands.get().gifts.some((one) => one.actorId === actor.id) ||
    (!!room && (room.kind === 'food' || room.kind === 'parcel') && room.maker.handle === handle);
  const empty = (): string[] =>
    answer.complaint
      ? []
      : answer.moves
          .filter(({ text: said }) => promisesFree(said))
          .filter(({ who }) => here.some((one) => isWho(who, one.account) && !sends(one)))
          .map(({ who }) => `@${who.replace(/^@/, '')}`);
  // A small account seems to Claude like nobody a president would answer. Asked once more, he does.
  const again = [
    answer.silence === 'none' &&
      quiet().length > 0 &&
      `${quiet()
        .map(({ handle }) => `@${handle}`)
        .join(' and ')} was missing in moves, or asked for proof.`,
    answer.offer &&
      wrongWay(answer.offer) &&
      `The offer had the post on the account of the company. The player posts it on @${author.handle}, in their own words, and is paid for that.`,
    empty().length > 0 &&
      `${empty().join(' and ')} promised something free in public and does not send it: nothing free this time, not even as a joke.`
  ].filter(Boolean);
  if (again.length) answer = await ask(`\nLast time this was wrong: ${again.join(' ')}`);
  if (answer.offer && wrongWay(answer.offer)) answer = { ...answer, offer: null };
  const liars = empty();
  answer = {
    ...answer,
    moves: answer.moves.filter(
      (move) =>
        !doubts(move) && !(liars.includes(`@${move.who.replace(/^@/, '')}`) && promisesFree(move.text))
    )
  };
  if (x.post(postId)?.status !== 'live') return done();

  // In the past when the world was closed; otherwise from this moment on.
  const start = clock.now() - at < 5 * MINUTE ? clock.now() : at;
  const makes = answer.offer;
  const offer =
    room && makes?.kind === room.kind && !answer.complaint && isWho(makes.who, room.maker.account)
      ? makes
      : undefined;
  const message = offer && asMessage(offer.message);
  const out = play(x, { post, author, here, answer, start, thread, offered: !!message });
  brands.set((s) => {
    s.heard[postId] = at;
    for (const { why, handle } of here)
      if ((why === 'passing' || why === 'rival') && out.has(handle.toLowerCase()))
        s.moments.push({ at, handle: listenerOf(handle)?.handle ?? handle });
  });
  if (offer && message && room) {
    makeOffer(
      { ...offer, message },
      room,
      author,
      postId,
      text,
      (out.get(room.maker.handle.toLowerCase()) ?? start) + chaos.float(0.7, 3) * MINUTE
    );
    if (room.over && bid)
      noteAbout(
        bid.actorId,
        `${room.maker.actor.name} has seen our offer to the player and offers more.`,
        0,
        0,
        at
      );
  }
  return true;
}

/** "Bold. Check your DMs." without the second sentence: an offer nobody makes is not announced either. */
const withoutPromise = (text: string): string =>
  (text.match(/[^.!?\n]+[.!?]*/g) ?? [])
    .filter((sentence) => !/\b(dms?|inbox|direct messages?|message you)\b/i.test(sentence))
    .join('')
    .trim();

/** Lets everything happen at its moment. Gives back when each of them was there. */
function play(
  x: SocialService,
  input: {
    post: XPost;
    author: XAccount;
    here: Present[];
    answer: AnswerOf;
    start: Ms;
    thread: XPost[];
    offered: boolean;
  }
): Map<string, Ms> {
  const { post, author, here, answer, start, thread, offered } = input;
  const { complaint, support } = answer;
  const seen = new Map<string, Ms>();
  const posted = new Map<string, Id>();
  const did = new Set<string>();
  const helper =
    complaint && support
      ? here.find(
          (one) =>
            isWho(support.who, one.account) &&
            isCompany(one) &&
            (one.why === 'addressed' || one.why === 'named')
        )
      : undefined;
  const letter =
    helper && !inTalks(helper.actor.id) ? asMessage(support!.message, answer.moves[0]?.text) : '';
  // Several at once would look like a machine: each a little after the one before.
  let last = start;
  for (const move of answer.moves.slice(0, 7)) {
    const guest = here.find(({ account }) => isWho(move.who, account));
    const key = guest?.handle.toLowerCase() ?? '';
    if (!guest || did.has(`${key}:${move.does}`)) continue;
    const speaks = move.does === 'reply' || move.does === 'quote';
    const makesOffer = offered && isWho(answer.offer!.who, guest.account);
    const writes = makesOffer || (guest === helper && !!letter);
    const said = asPost(move.text, complaint);
    const text = writes || inTalks(guest.actor.id) ? said : withoutPromise(said);
    if (speaks && !text) continue;
    if (speaks && (did.has(`${key}:reply`) || did.has(`${key}:quote`))) continue;
    const own = thread.findLast((one) => one.authorId === guest.account.id && one.provenance !== 'mirrored');
    if (move.does === 'delete' && !own) continue;
    did.add(`${key}:${move.does}`);
    const asked = guest.why === 'addressed' || guest.why === 'named';
    const wait = hurried()
      ? rng(`${post.id}:${key}`).float(0.2, 1.2)
      : clamp(move.minutes, asked ? 0.5 : 1, asked ? 3 : 60);
    const to =
      move.does === 'delete'
        ? own?.id
        : [...posted].find(
            ([handle]) =>
              move.to !== 'post' &&
              isWho(move.to, here.find((one) => one.handle.toLowerCase() === handle)!.account)
          )?.[1];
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
        ? `The player wrote on X: "${atMost(oneLine(inWords(post.text, post.media)), 150)}". ${move.does === 'quote' ? 'Shared it' : 'Answered'} with "${atMost(oneLine(text), 160)}".${kept ? ` ${kept}` : ''}`
        : kept || null,
      clamp(move.feeling, -5, 5),
      move.does === 'follow' ? 8 : 4,
      at
    );
  }
  if (helper && letter) {
    const at = (seen.get(helper.handle.toLowerCase()) ?? start) + chaos.float(0.6, 2) * MINUTE;
    promiseAmends(
      helper.actor,
      helper.handle,
      author.id,
      support!.about.trim().slice(0, 80) || 'a replacement',
      at
    );
    bus.emit('x.stranger', { accountId: author.id, actorId: helper.actor.id, text: letter, at });
  }
  return seen;
}
