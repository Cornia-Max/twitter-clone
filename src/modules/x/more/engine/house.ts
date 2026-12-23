import { clock, HOUR } from '@/kernel/clock';
import { getActor } from '@/world/actors';
import { draw } from '@/world/pictures';
import { NOT_DONE } from '@/world/powers';
import { plural, timeAgo } from '@/ui/format';
import {
  accountById,
  accountOfActor,
  block,
  createPost,
  createThread,
  deletePost,
  editPost,
  follow,
  isSubscriber,
  like,
  lookup,
  pinPost,
  postLine,
  postsBy,
  repost,
  storedPost,
  updateProfile,
  XError
} from '../../engine';
import { mentionsOf } from '../../engine/posts';
import { splitPicture } from '../../engine/pictures';
import { actionsOf, relationsOf } from '../../engine/state';
import type { AbilityArgs, Actor } from '@/contracts/actors';
import type { Id } from '@/contracts/common';
import type { Power } from '@/world/powers';
import type { StoredAccount, StoredPost } from '../../engine';

/*
 * The account of a company the player runs, in the hands of the people who work there. What its head can do there with a
 * finger, they can do when they are told to: from the console, in a chat, on the phone, at their own desk.
 */

/** Deeds are often done long after they were decided on, so a post keeps its number whatever is posted meanwhile. */
export const numberOf = ({ id }: Pick<StoredPost, 'id'>): number => Number(id.slice(-4)) || 10_000;

/** Their latest posts and the pinned one. More would drown the choice; older ones are found by their words. */
const LISTED = 8;
const MOST_AT_ONCE = 25;

const line = (post: StoredPost, limit = 130): string => {
  const { text } = post;
  const said =
    text.replace(/\s+/g, ' ').trim() || (post.media.length ? 'only a picture' : 'a post without words');
  return `"${said.length > limit ? `${said.slice(0, limit)}…` : said}"`;
};
const when = (post: StoredPost): string => timeAgo(post.createdAt, { style: 'long' });

/** Whatever stands on the profile and can be taken off it, newest first. */
const standing = (account: StoredAccount): StoredPost[] =>
  postsBy(account.id).filter(({ status }) => status === 'live' || status === 'limited');
const own = (account: StoredAccount): StoredPost[] =>
  standing(account).filter(({ repostOfId }) => !repostOfId);

const NUMBER = /(?<![\d.,$])\d{1,5}(?![\d.,]*\d)/g;
const LAST =
  /\b(?:last|latest|newest|(?:most )?recent)\b\s*(\d+|two|three|four|five|six|seven|eight|nine|ten)?/i;
const COUNT = ['', 'one', 'two', 'three', 'four', 'five', 'six', 'seven', 'eight', 'nine', 'ten'];
/** Where a number has to be given, 0 often only means that none is known. With words of a post beside it, that post is meant. */
const takesOff = ({ amount, text = '' }: AbilityArgs): boolean =>
  /^\W*(?:none|nothing|off|unpin|no (?:pinned )?post)\b/i.test(text) || (amount === 0 && !text.trim());

/** The posts somebody means: by number, "the last three", or by words that stand in them. */
export function meant(list: StoredPost[], { amount, text = '' }: AbilityArgs): StoredPost[] {
  const numbers = new Set([
    ...(text.match(NUMBER) ?? []).map(Number),
    ...(amount ? [Math.round(amount)] : [])
  ]);
  const named = list.filter((post) => numbers.has(numberOf(post)));
  if (named.length) return named;
  const last = LAST.exec(text);
  if (last || (!text.trim() && amount && amount < 100)) {
    const said = last?.[1] && (Number(last[1]) || COUNT.indexOf(last[1].toLowerCase()));
    return list.slice(0, Math.max(1, Math.min(said || amount || 1, MOST_AT_ONCE)));
  }
  if (/^\W*(all|every(thing| post)?)\b/i.test(text)) return list.slice(0, MOST_AT_ONCE);
  const words = text
    .toLowerCase()
    .replace(/["“”‘’']/g, '')
    .replace(/…|\.\.\.$/, '')
    .replace(/\s+/g, ' ')
    .trim();
  const plain = (post: StoredPost): string =>
    post.text
      .toLowerCase()
      .replace(/["“”‘’']/g, '')
      .replace(/\s+/g, ' ');
  const found = list.find((post) => words.length > 3 && plain(post).includes(words));
  if (found) return [found];
  // "the post just written: Sleep well." says which one, with more around the words than stands in the post.
  const around = list.find((post) => plain(post).trim().length > 11 && words.includes(plain(post).trim()));
  if (around) return [around];
  return /\b(just|new) (written|posted|published|made|post)\b/.test(words) ? list.slice(0, 1) : [];
}

const link = (account: StoredAccount, { id }: Pick<StoredPost, 'id'>): string =>
  `https://x.com/${account.handle}/status/${id}`;

/** X says no in its own words, and whoever tried hears them. */
const asX = async (run: () => string | Promise<string>): Promise<string> => {
  try {
    return await run();
  } catch (error) {
    if (error instanceof XError) return `${NOT_DONE}X answered: ${error.message}`;
    throw error;
  }
};

/**
 * Says something in the name of the company, like the player would from the same account: the same people read it, answer
 * it, and turn up among its notifications. A picture is made first, so that nobody sees the post without it.
 */
export async function sayAs(
  companyId: Id,
  { text, picture, replyToId, quoteId }: { text: string; picture?: string; replyToId?: Id; quoteId?: Id }
): Promise<{ url: string; text: string } | { refused: string }> {
  const actor = getActor(companyId);
  const account = actor && accountOfActor(actor);
  if (!actor || !account?.isPlayer) return { refused: 'the company has no account on X' };
  const art =
    picture &&
    (await draw({
      brief: `${picture}\nThe picture goes with this post on X: "${text.slice(0, 400)}"`,
      by: actor,
      task: 'x.art',
      lane: 'live'
    }).catch(() => null));
  try {
    const parts = text
      .split(/\n\s*---+\s*\n/)
      .map((part) => part.trim())
      .filter(Boolean);
    const inputs = (parts.length ? parts : ['']).map((part, i) => ({
      text: part,
      ...(!i && art && { media: [art] }),
      ...(!i && replyToId && { replyToId }),
      ...(!i && quoteId && { quoteId })
    }));
    const [post] = inputs.length > 1 ? createThread(inputs, account.id) : [createPost(inputs[0], account.id)];
    return { url: link(account, post), text: post.text };
  } catch (error) {
    if (error instanceof XError) return { refused: `X answered: ${error.message}` };
    throw error;
  }
}

/** Somebody's newest post, or one of the numbers that were read out. */
async function target(
  { amount, text = '' }: AbilityArgs,
  known: StoredPost[]
): Promise<{ post?: StoredPost; account?: StoredAccount; rest: string }> {
  const [, handle, rest = ''] = /^\s*@(\w{1,15})\b\s*:?\s*([\s\S]*)$/.exec(text) ?? [, , text];
  const numbered = amount ? known.find((post) => numberOf(post) === Math.round(amount)) : undefined;
  if (numbered)
    return { post: numbered, account: accountById(numbered.authorId), rest: handle ? rest : text };
  const linked = /(?:x|twitter)\.com\/(\w{1,15})\/status\/(\d+)/.exec(text);
  const there = linked && storedPost(linked[2]);
  if (there)
    return {
      post: there,
      account: accountById(there.authorId),
      rest: text.replace(/https?:\/\/\S+/, '').trim()
    };
  const account = handle ? ((await lookup(handle)) ?? undefined) : undefined;
  return { account, post: account && own(account)[0], rest: handle ? rest : text };
}

const FIELDS = { name: 50, bio: 160, location: 30, website: 100 } as const;
/** 'name: …', 'bio: …', 'picture: …' on lines of their own. */
function changesIn(text: string): Partial<Record<keyof typeof FIELDS | 'picture' | 'banner', string>> {
  const found: ReturnType<typeof changesIn> = {};
  let key: keyof typeof found | undefined;
  for (const row of text.split('\n')) {
    const [, head, rest] =
      /^\W*(name|bio|location|place|website|link|picture|avatar|logo|photo|banner|header)\W*:\s*(.*)$/i.exec(
        row
      ) ?? [];
    if (head) {
      const word = head.toLowerCase();
      key = /^(picture|avatar|logo|photo)$/.test(word)
        ? 'picture'
        : /^(banner|header)$/.test(word)
          ? 'banner'
          : word === 'place'
            ? 'location'
            : word === 'link'
              ? 'website'
              : (word as keyof typeof FIELDS);
      found[key] = rest.trim();
    } else if (key && row.trim()) found[key] = `${found[key]} ${row.trim()}`.trim();
  }
  return found;
}

/** What the staff of a company can do with its account on X once its head has ordered it. */
export function housePowers(actor: Actor): Power[] {
  const account = accountOfActor(actor);
  if (!account.isPlayer || !account.companyId) return [];
  const at = `@${account.handle}`;
  const mine = own(account);
  const pinned = mine.find(({ id }) => id === accountById(account.id)?.pinnedPostId);
  const shown = [...new Set([...(pinned ? [pinned] : []), ...mine.slice(0, LISTED)])];
  const list = shown
    .map(
      (post) =>
        `${numberOf(post)} (${when(post)}${post === pinned ? ', pinned' : ''}${post.replyToId ? ', an answer' : ''}) ${line(post)}`
    )
    .join('; ');
  const said = mentionsOf(account.id).slice(0, 6);
  const reposts = standing(account).filter(({ repostOfId }) => repostOfId);
  const power = (rest: Pick<Power, 'id' | 'what' | 'run'> & Partial<Power>): Power => ({
    when: 'ordered',
    public: true,
    announces: true,
    weight: 0.3,
    ...rest
  });
  const none = (args: AbilityArgs): true | string =>
    meant(mine, args).length ? true : 'it does not say which post of the account is meant';

  const powers: Power[] = [];
  if (mine.length)
    powers.push(
      power({
        id: 'delete_on_x',
        what: `delete posts of your account ${at}. text: their numbers, or words that stand in an older one. Your posts: ${list}. An answer cannot be told apart from a post there: both can go.`,
        allow: none,
        run: (args) => {
          const gone = meant(own(account), args).slice(0, MOST_AT_ONCE);
          for (const { id } of gone) deletePost(id);
          return gone.length
            ? `${actor.name} deleted ${plural(gone.length, 'post')} of ${at} on X: ${gone.map((post) => line(post, 90)).join('; ')}`
            : `${NOT_DONE}no such post stands on ${at} any more.`;
        }
      }),
      power({
        id: 'pin_on_x',
        what: `pin one of your posts to the top of ${at}, or take the pinned one off. amount: its number, 0 without any text to have none pinned${pinned ? '' : ' (none is now)'}. The numbers are the same as for delete_on_x; text: words that stand in it, when it is an older one`,
        allow: (args) => (takesOff(args) ? true : none(args)),
        run: (args) =>
          asX(() => {
            const off = takesOff(args);
            const [post] = off ? [] : meant(own(account), args);
            const now = accountById(account.id)?.pinnedPostId;
            if (off) {
              if (now) pinPost(null, account.id);
              return `${actor.name} has no pinned post on ${at} any more.`;
            }
            if (!post) return `${NOT_DONE}no such post stands on ${at}.`;
            if (now !== post.id) pinPost(post.id, account.id);
            return `${actor.name} pinned a post on ${at}: ${line(post, 90)} ${link(account, post)}`;
          })
      })
    );

  const fresh = mine.filter(
    (post) => post.provenance !== 'mirrored' && clock.now() - post.createdAt < HOUR && !post.repostOfId
  );
  if (fresh.length && isSubscriber(account.id))
    powers.push(
      power({
        id: 'edit_on_x',
        what: `change the words of a post of ${at} that is less than an hour old; X allows no more than that, older ones are deleted and written anew. amount: its number, one of ${fresh.map(numberOf).join(', ')}. text: all the words it has afterwards`,
        allow: ({ amount, text }) =>
          !text?.trim()
            ? 'needs the new words'
            : meant(fresh, { amount }).length
              ? true
              : 'names no fresh post',
        run: ({ amount, text = '' }) => {
          const [post] = meant(fresh, { amount });
          const done = post ? editPost(post.id, text) : { ok: false, message: 'that post is gone.' };
          return done.ok
            ? `${actor.name} edited a post on ${at}, it now says: "${text.trim().slice(0, 200)}" ${link(account, post)}`
            : `${NOT_DONE}X answered: ${done.message}`;
        }
      })
    );

  powers.push(
    power({
      id: 'answer_from_x',
      what: `answer or quote somebody in public as ${at}. amount: the number of the post, or 0 with a text that begins with @theirhandle: for the newest post of that account. text: the words; "quote:" in front of them shows it to your own followers. ${said.length ? `What people wrote to you: ${said.map((post) => `${numberOf(post)} ${postLine(post, { limit: 110 }).replace(/\s+/g, ' ')}`).join('; ')}` : 'Nobody wrote to you lately.'}`,
      allow: ({ text }) => ((text?.trim().length ?? 0) > 1 ? true : 'needs the words'),
      run: async (args) => {
        const { post, account: whose, rest } = await target(args, [...said, ...own(account)]);
        if (!post)
          return `${NOT_DONE}${whose ? `nothing of @${whose.handle} can be answered` : 'there is no such post'} on X.`;
        const [, quote, words] = /^\s*(quote:\s*)?([\s\S]*)$/i.exec(rest)!;
        const { text, picture } = splitPicture(words);
        const done = await sayAs(actor.id, {
          text,
          picture,
          ...(quote ? { quoteId: post.id } : { replyToId: post.id })
        });
        return 'refused' in done
          ? `${NOT_DONE}${done.refused}`
          : `${actor.name} ${quote ? 'quoted' : 'answered'} @${whose?.handle ?? 'somebody'} on X as ${at}: "${done.text.slice(0, 200)}" ${done.url}`;
      }
    }),
    power({
      id: 'boost_from_x',
      what: `repost or like something as ${at}, or take a repost back. text: "repost", "like" or "undo", then @theirhandle for the newest post of that account, or a link to the post. amount: the number of a post, else 0`,
      allow: ({ text }) =>
        /repost|like|undo/i.test(text ?? '') ? true : 'say whether to repost, like or undo',
      run: ({ text = '', amount }) =>
        asX(async () => {
          const undo = /undo|take|remove/i.test(text);
          const kind = /like/i.test(text) ? 'liked' : 'reposted';
          const { post, account: whose } = await target(
            { amount, text: text.slice(Math.max(0, text.search(/@|https?:/))) },
            [...said, ...mine, ...reposts.flatMap(({ repostOfId }) => storedPost(repostOfId) ?? [])]
          );
          if (!post) return `${NOT_DONE}there is no such post on X.`;
          const is = !!actionsOf(account.id)[kind][post.id];
          if (is === undo) (kind === 'liked' ? like : repost)(post.id, account.id);
          return `${actor.name} ${undo ? `took back that it ${kind}` : kind} a post of @${whose?.handle ?? 'somebody'} on X: ${line(post, 90)}`;
        })
    }),
    power({
      id: 'people_from_x',
      what: `follow, unfollow, block or unblock somebody as ${at}. text: one of these words and @theirhandle; more accounts with more of these pairs`,
      allow: ({ text }) =>
        /(follow|block)\w*\s+@?\w/i.test(text ?? '')
          ? true
          : 'say follow, unfollow, block or unblock and whom',
      run: ({ text = '' }) =>
        asX(async () => {
          const done: string[] = [];
          for (const [, verb, handle] of [...text.matchAll(/\b(un)?(?:follow|block)\w*\s+@?\w{1,15}/gi)]
            .slice(0, 6)
            .map(([all]) => /^(\w+)\s+@?(\w+)/.exec(all)!)) {
            const other = await lookup(handle);
            if (!other) {
              done.push(`found no @${handle}`);
              continue;
            }
            const word = verb.toLowerCase();
            const kind = word.includes('block') ? 'blocked' : 'following';
            const wanted = !word.startsWith('un');
            if (!!relationsOf(account.id)[kind][other.id] !== wanted)
              (kind === 'blocked' ? block : follow)(other.id, account.id);
            done.push(`${wanted ? '' : 'un'}${kind === 'blocked' ? 'blocked' : 'followed'} @${other.handle}`);
          }
          return `${actor.name} ${done.join(', ')} on X as ${at}.`;
        })
    }),
    power({
      id: 'profile_on_x',
      what: `change the profile of ${at} (now: name "${account.name}", bio "${account.bio.replace(/\s+/g, ' ')}"${account.location ? `, location "${account.location}"` : ''}${account.website ? `, website ${account.website}` : ''}). text: a line for each thing that changes and none for the rest: "name: …", "bio: …", "location: …", "website: …", "picture: what the new profile picture shows", "banner: what the new banner shows"`,
      allow: ({ text }) =>
        Object.keys(changesIn(text ?? '')).length ? true : 'needs lines like "bio: the new words"',
      run: async ({ text = '' }) => {
        const wanted = changesIn(text);
        const patch: Parameters<typeof updateProfile>[0] = {};
        for (const [key, most] of Object.entries(FIELDS) as [keyof typeof FIELDS, number][])
          if (wanted[key] !== undefined) patch[key] = wanted[key].replace(/^["“]|["”]$/g, '').slice(0, most);
        const failed: string[] = [];
        for (const key of ['picture', 'banner'] as const) {
          if (!wanted[key]) continue;
          const art = await draw({
            brief:
              key === 'picture'
                ? `The new profile picture of ${actor.name} on X, shown as a small circle: one clear mark in the middle, no small print, nothing near the edge. ${wanted[key]}`
                : `The new banner across the top of the profile of ${actor.name} on X, three times as wide as high. The profile picture covers the lower left corner. ${wanted[key]}`,
            by: actor,
            width: key === 'picture' ? 800 : 1500,
            height: key === 'picture' ? 800 : 500,
            task: 'x.art',
            lane: 'live'
          }).catch(() => null);
          if (art) patch[key === 'picture' ? 'avatarUrl' : 'bannerUrl'] = art.url;
          else failed.push(`the new ${key} could not be made`);
        }
        if (Object.keys(patch).length) updateProfile(patch, account.id);
        const changed = [
          ...(Object.keys(FIELDS) as (keyof typeof FIELDS)[]).flatMap((key) =>
            patch[key] === undefined ? [] : [`${key} "${patch[key]}"`]
          ),
          ...(patch.avatarUrl ? ['a new profile picture'] : []),
          ...(patch.bannerUrl ? ['a new banner'] : [])
        ];
        return changed.length
          ? `${actor.name} changed its profile ${at} on X: ${[...changed, ...failed].join(', ')}`
          : `${NOT_DONE}${failed.join(', ')}.`;
      }
    })
  );
  return powers;
}
