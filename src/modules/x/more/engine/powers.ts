import { bus } from '@/kernel/bus';
import { clock, DAY, MINUTE } from '@/kernel/clock';
import { chaos } from '@/kernel/rng';
import { schedule } from '@/kernel/scheduler';
import { noteAbout, rememberActor } from '@/world/actors';
import { grantPowers, NOT_DONE } from '@/world/powers';
import {
  accountById,
  accountOfActor,
  isMine,
  myId,
  playerAccounts,
  postAs,
  postLine,
  postsBy,
  proposeNote
} from '../../engine';
import { lentTo } from '../../engine/delegates';
import { setFollower } from '../../engine/consequences';
import { fileReport } from '../../engine/moderation';
import { REPORT_REASONS } from '../../engine/moderation-rules';
import { splitPicture } from '../../engine/pictures';
import { dms, isSilenced, relationsOf, xSettings } from '../../engine/state';
import { communities } from './communities';
import { housePowers, numberOf, sayAs } from './house';
import type { Actor } from '@/contracts/actors';
import type { Id, Ms, Unsubscribe } from '@/contracts/common';
import type { Moment, Power } from '@/world/powers';
import type { ReportReason, StoredPost } from '../../engine';

const when = (moment?: Moment): Ms => moment?.at ?? clock.now();
const words =
  (min: number) =>
  ({ text }: { text?: string }): true | string =>
    (text?.trim().length ?? 0) >= min ? true : 'say it in words';
const line = (post: StoredPost): string => postLine(post, { limit: 160 }).replace(/\s+/g, ' ');

/** Under this very post or quoting it, words that are not out yet included. */
const answered = (post: StoredPost, accountId: Id): boolean =>
  postsBy(accountId, Infinity).some(
    ({ replyToId, quoteId, status }) => status === 'live' && (replyToId === post.id || quoteId === post.id)
  );

/** The player account people mean: the one in use, else the first. */
const target = (): Id | undefined => myId() ?? playerAccounts()[0]?.id;

/** What somebody can do on X, to the player or in front of everybody. Few at a time, chosen by the moment. */
export function xPowers(actor: Actor): Power[] {
  const playerId = target();
  const player = accountById(playerId);
  if (!actor.simulatable || actor.kind === 'service' || !(actor.handles.x || !actor.real)) return [];
  const own = relationsOf(playerId);
  const account = accountOfActor(actor);
  if (isSilenced(account)) return [];
  const now = clock.now();
  const theirs = playerId
    ? postsBy(playerId, now).filter(
        (p) => p.status === 'live' && !p.repostOfId && now - p.createdAt < 9 * DAY
      )
    : [];
  const recent = theirs.filter((p) => now - p.createdAt < 5 * DAY).slice(0, 3);
  const sees =
    !!player && !player.protected && !player.suspended && !player.deactivatedAt && !own.blocked[account.id];
  const pick = (n?: number | null): StoredPost | undefined =>
    n ? theirs.find((p) => numberOf(p) === Math.round(n)) : recent[0];
  const numbered = recent.map((p) => `${numberOf(p)} = ${line(p)}`).join('; ');
  const powers: Power[] = [
    {
      id: 'post_on_x',
      what: `say something in public on X with your own account, to all your followers.${lentTo(actor.id).length ? " It does not post with the player's account: for that, with or without a picture, you sit down at the computer." : ''} text: the post, at most 280 characters, in your own words.${actor.kind === 'org' ? ' If it needs a picture, end with a new line "picture:" and what it shows; it is made in your usual style.' : ''}`,
      public: true,
      announces: true,
      weight: 0.2,
      allow: words(3),
      run: async ({ text = '' }, moment) => {
        // From an account of the player's the post is met like one of theirs.
        if (account.isPlayer && account.companyId) {
          const done = await sayAs(actor.id, splitPicture(text));
          return 'refused' in done
            ? `${NOT_DONE}${done.refused}`
            : `${actor.name} posted on X as @${account.handle}: "${done.text.slice(0, 200)}" ${done.url}`;
        }
        const post = postAs({
          actorId: rememberActor(actor).id,
          ...splitPicture(text),
          at: when(moment),
          importance: 0.4
        });
        return post ? `${actor.name} posted on X: "${post.text.slice(0, 200)}"` : '';
      }
    }
  ];
  if (!player || !playerId || !sees) return powers;

  if (recent.length)
    powers.push(
      {
        id: 'answer_on_x',
        what: `answer or quote a post of the player in public. amount: its number. text: your post; start it with "quote:" to show it to your own followers. ${numbered}`,
        public: true,
        announces: true,
        weight: 0.2,
        allow: words(2),
        run: ({ amount, text = '' }, moment) => {
          // Now and then somebody writes the number in front of their words as well.
          const [, number, quote, said] = /^(?:(\d{4,5})\s*:\s*)?(quote:\s*)?(.*)$/is.exec(text.trim())!;
          const named = number ? theirs.find((p) => numberOf(p) === Number(number)) : undefined;
          const post = named ?? pick(amount);
          // Whoever has already had their say under it, or is about to, does not start again from the beginning.
          if (!post || answered(post, account.id)) return '';
          const answer = postAs({
            actorId: rememberActor(actor).id,
            text: number && !named ? `${number}: ${said}` : said,
            at: when(moment),
            ...(quote ? { quoteId: post.id } : { replyToId: post.id })
          });
          if (!answer) return '';
          schedule(
            'x.arrive',
            { accountId: playerId, postId: answer.id, kind: quote ? 'quote' : 'reply' },
            { at: when(moment) }
          );
          return `${actor.name} ${quote ? 'quoted' : 'answered'} the player on X: "${answer.text.slice(0, 200)}"`;
        }
      },
      {
        id: 'report_on_x',
        what: `report the player or a post of theirs to X because it breaks the rules or you want it gone. amount: the number of the post, 0 for the whole account. text: one of ${REPORT_REASONS.map(({ id }) => id).join(', ')}, then what is wrong. ${numbered}`,
        weight: 0.3,
        allow: words(4),
        run: ({ amount, text = '' }, moment) => {
          const post = amount === 0 ? undefined : pick(amount);
          // The post they mean is gone by now.
          if (!post && amount !== 0) return '';
          const reason = (REPORT_REASONS.find(({ id }) => text.toLowerCase().includes(id))?.id ??
            'abuse') as ReportReason;
          fileReport({
            accountId: playerId,
            postId: post?.id,
            byId: account.id,
            reason,
            detail: text.slice(0, 200),
            at: when(moment)
          });
          return `${actor.name} reported ${post ? 'a post of the player' : 'the player’s account'} to X (${reason}).`;
        }
      }
    );
  const noted = recent.find((p) => !p.communityNote);
  if (noted && actor.kind === 'persona' && actor.traits.skepticism > 0.5)
    powers.push({
      id: 'propose_note',
      what: `propose a Community Note under this post of the player, because it is wrong or leaves out something important: ${line(noted)}. text: the note, one or two dry sentences with what is missing. Only when it really is misleading.`,
      weight: 0.3,
      allow: words(25),
      run: ({ text = '' }) =>
        proposeNote(noted.id, text).ok
          ? `${actor.name} proposed a Community Note on a post of the player.`
          : ''
    });

  if (own.followers[account.id])
    powers.push({
      id: 'unfollow_on_x',
      what: 'stop following the player on X.',
      weight: 0.1,
      run: () => {
        setFollower(playerId, account.id, null);
        return `${actor.name} unfollowed the player on X.`;
      }
    });
  else
    powers.push({
      id: 'follow_on_x',
      toPlayer: true,
      what: 'follow the player on X, because you want to read more from them.',
      weight: 0.1,
      run: (_, moment) => {
        schedule(
          'x.follow',
          { accountId: playerId, byId: account.id },
          { at: when(moment), key: `x.follow:${playerId}:${account.id}` }
        );
        return `${actor.name} followed the player on X.`;
      }
    });

  const { dmsFrom } = xSettings.get();
  const wrote = dms
    .get()
    .messages.some(
      (m) =>
        m.fromId === account.id &&
        isMine(dms.get().conversations[m.conversationId]?.accountId ?? '') &&
        now - m.at < DAY
    );
  if (!wrote && dmsFrom !== 'nobody' && (dmsFrom === 'everyone' || account.verified !== 'none'))
    powers.push({
      id: 'message_on_x',
      toPlayer: true,
      when: 'alone',
      what: `write ${player.name} (@${player.handle}, ${player.companyId ? 'the account of their company' : 'a private person, no shop and no brand'}) a private message on X. It reaches nobody else: what you want from a restaurant, a company or a friend is nothing for them. text: exactly what you send.`,
      weight: 0.15,
      allow: words(2),
      run: ({ text = '' }, moment) => {
        bus.emit('x.stranger', {
          accountId: playerId,
          actorId: rememberActor(actor).id,
          text: text.trim().slice(0, 2000),
          at: when(moment)
        });
        return `${actor.name} wrote to the player on X: "${text.trim().slice(0, 160)}"`;
      }
    });

  const community = Object.values(communities.get().byId).find(
    (c) =>
      isMine(c.mods[0]) && !c.named[account.id] && !c.requests[account.id] && !c.removed.includes(account.id)
  );
  if (community && actor.kind === 'persona')
    powers.push({
      id: 'join_community',
      when: 'alone',
      what: `ask to join the player's X Community "${community.name}": ${community.purpose}`,
      weight: 0.1,
      run: (_, moment) => {
        schedule(
          'x.community.join',
          { communityId: community.id, byId: account.id },
          { at: when(moment) + chaos.float(0, 20) * MINUTE }
        );
        return `${actor.name} asked to join the player's Community ${community.name}.`;
      }
    });

  if (actor.relation.sentiment < -35 && !actor.relation.blockedPlayer)
    powers.push({
      id: 'block_on_x',
      what: 'block the player on X: they can no longer read, follow or write to you there.',
      weight: 0.3,
      run: () => {
        setFollower(playerId, account.id, null);
        const known = rememberActor(actor);
        rememberActor({ ...known, relation: { ...known.relation, blockedPlayer: true } });
        noteAbout(known.id, 'blocked the player on X', -3, 0);
        return `${actor.name} blocked the player on X.`;
      }
    });
  return powers;
}

export const startPowers = (): Unsubscribe[] => [
  grantPowers('x', xPowers),
  grantPowers('x.house', housePowers)
];
