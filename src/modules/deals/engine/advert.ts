import { z } from 'zod';
import { brain, brainAvailable, BrainError } from '@/brain';
import { quoted } from '@/brain/quote';
import { bus } from '@/kernel/bus';
import { clock, DAY, HOUR, MINUTE, SECOND } from '@/kernel/clock';
import { chaos } from '@/kernel/rng';
import { onTask, schedule, waitedFor } from '@/kernel/scheduler';
import { tryService } from '@/kernel/services';
import { actorCard, getActor, noteAbout } from '@/world/actors';
import { breachAgreement, getAgreement, meetObligation } from '@/world/agreements';
import { notify } from '@/world/comms';
import { LIMITS } from '@/world/governments/voice';
import { hurried } from '@/world/pace';
import { talkWith } from '@/world/partners';
import { inWords, look } from '@/world/pictures';
import { say } from './deliver';
import { spokenWith } from './draft';
import { stateOf } from './parties';
import { writeBack } from './partners';
import type { Actor } from '@/contracts/actors';
import type { Agreement, Obligation } from '@/contracts/agreements';
import type { Id, Ms, Unsubscribe } from '@/contracts/common';
import type {} from '@/contracts/brands';

declare module '@/kernel/scheduler' {
  interface TaskMap {
    /** Whoever pays for a post reads it before they call it done. */
    'deals.advert': { id: Id; obligationId: Id; postId: Id };
    /** The day before it is due they ask how it is going, in their own words. */
    'deals.askpost': { id: Id; obligationId: Id };
  }
}

const dutyOf = (
  id: Id,
  obligationId: Id
): { agreement: Agreement; duty: Obligation; actor: Actor } | null => {
  const agreement = getAgreement(id);
  const duty = agreement?.obligations.find((one) => one.id === obligationId);
  const actor = agreement && getActor(agreement.counterpartyId);
  return agreement?.status === 'signed' &&
    actor &&
    duty &&
    (duty.status === 'open' || duty.status === 'missed')
    ? { agreement, duty, actor }
    : null;
};

/** They write where the two of them have been talking, otherwise by mail. */
function write(actor: Actor, agreement: Agreement, text: string, at: Ms): void {
  const talk = talkWith(actor.id);
  if (talk) writeBack(actor, talk, text, at);
  else say(actor, agreement, text, at);
}

function accept({ agreement, duty }: { agreement: Agreement; duty: Obligation }, postId: Id, at: Ms): void {
  meetObligation(agreement.id, duty.id, `You posted on X: ${duty.text}`, { at, evidence: `post:${postId}` });
  notify({
    ...(agreement.handshake
      ? { appId: 'partners', path: `/with/${encodeURIComponent(agreement.counterpartyId)}` }
      : { appId: 'docusign', path: `/agreements/${agreement.id}` }),
    title: 'Obligation fulfilled',
    body: duty.text,
    at
  });
}

/** A post that names the partner is out. Without Claude it counts as it is. */
export function handIn(agreement: Agreement, duty: Obligation, postId: Id, at: Ms): void {
  if (!brainAvailable('react')) return accept({ agreement, duty }, postId, at);
  schedule(
    'deals.advert',
    { id: agreement.id, obligationId: duty.id, postId },
    {
      at: Math.max(clock.now(), at) + (hurried() ? 8 * SECOND : chaos.float(1, 3) * MINUTE),
      key: `advert:${duty.id}`
    }
  );
}

const READER = `The player has published the post they are paid for. You are the one at the partner who ordered it, and read it now for the first time.
verdict:
- "accepted": it does what the contract asks. It need not be good, polite in tone or a hymn: a joke, irony, even a side blow in good humour is what one pays somebody for on X. This is what happens nearly always.
- "rejected": it mentions the partner but is not what was agreed (another subject, no real advert, a false claim about the product, the agreed thing missing). They can put it right.
- "insulted": it turns readers against the partner in earnest, warns of the product, mocks the deal or makes it public in order to hurt. The contract ends over it.
message: what they write to the player about it, in their own voice, under 45 words. Accepted: '' or a few words, and only if something bothers them say it (they were to see the text first and did not, the wrong name). Rejected: exactly what is missing. Insulted: that it is over, and why, without lawyers' language.
public: what their account posts under it, 2 to 12 words, in their known voice; '' when they would keep quiet. After an insult they may answer in public or stay silent with dignity; after a rejection it is ''.
what: for rejected and insulted one factual sentence about what the post did, else ''.
${LIMITS}`;

const Reading = z.object({
  verdict: z.enum(['accepted', 'rejected', 'insulted']),
  message: z.string(),
  public: z.string(),
  what: z.string()
});

async function read(id: Id, obligationId: Id, postId: Id, at: Ms): Promise<void> {
  const found = dutyOf(id, obligationId);
  const x = tryService('social');
  const post = x?.post(postId);
  // Taken down before anybody saw it: nothing was handed in.
  if (!found || !x || !post || post.status !== 'live') return;
  const { agreement, duty, actor } = found;
  if (post.media.length) await look(post.media.slice(0, 3));
  const answer = await brain.json({
    task: 'deals.advert',
    lane: 'react',
    system: READER,
    schema: Reading,
    maxTokens: 700,
    prompt: [
      `<who>\n${actorCard(actor)}\n</who>`,
      `<contract>\n${stateOf(agreement)}\n</contract>`,
      `<said_before>\n${
        spokenWith(actor, undefined, 8)
          .map((line) => `${line.from === 'player' ? 'Player' : 'They'}: ${line.text.slice(0, 500)}`)
          .join('\n') || 'nothing'
      }\n</said_before>`,
      `Duty: ${duty.text}`,
      `<post>\n${quoted([post.article && `${post.article.title}\n${post.article.body.slice(0, 1500)}`, inWords(post.text, post.media)].filter(Boolean).join('\n'))}\n</post>`
    ].join('\n')
  });
  if (!dutyOf(id, obligationId) || x.post(postId)?.status !== 'live') return;
  const now = Math.max(at, clock.now());
  const { verdict } = answer;
  const message = answer.message.trim().slice(0, 600);
  const what = answer.what.trim().slice(0, 240);
  if (verdict === 'accepted') accept(found, postId, now);
  else {
    bus.emit('brand.refused', { postId, actorId: actor.id });
    noteAbout(
      actor.id,
      `The post the player was paid for did not pass: ${what}`,
      verdict === 'insulted' ? -30 : -5,
      0,
      now
    );
    if (verdict === 'insulted')
      breachAgreement(id, what || 'The post turned readers against the partner.', now);
  }
  if (message) write(actor, agreement, message, now + 20 * SECOND);
  const handle = actor.handles.x;
  if (answer.public.trim() && handle && verdict !== 'rejected')
    x.comeBy({
      postId,
      accountId: post.authorId,
      handle,
      does: 'reply',
      text: answer.public.trim().slice(0, 280),
      at: now + chaos.float(0.3, 2) * MINUTE
    });
}

const NUDGE = `A post on X that the player promised you by contract is due tomorrow and is not out yet. You are the one at the partner who ordered it. Write the one short message you send them now, under 30 words: in the voice of the account, friendly or dry as you are, naming the post and the day. No threats, no lawyers' language, no placeholders.
${LIMITS}`;

/** The day before. Once it is out, or when Claude cannot be asked, nobody writes; the phone reminds them anyway. */
async function nudge(id: Id, obligationId: Id, at: Ms): Promise<void> {
  const found = dutyOf(id, obligationId);
  if (!found || found.duty.status !== 'open' || !brainAvailable('react')) return;
  const { agreement, duty, actor } = found;
  const { message } = await brain.json({
    task: 'deals.askpost',
    lane: 'react',
    system: NUDGE,
    schema: z.object({ message: z.string() }),
    maxTokens: 200,
    prompt: `<who>\n${actorCard(actor)}\n</who>\nDuty: ${duty.text}\nDue: ${new Date(duty.dueAt ?? at).toLocaleDateString('en-US', { weekday: 'long', month: 'long', day: 'numeric' })}`
  });
  if (message.trim()) write(actor, agreement, message.trim().slice(0, 400), at);
}

/** When they ask, if there is still a day to go. */
export function planNudge(agreement: Agreement, duty: Obligation): void {
  if (duty.check?.kind !== 'x_post' || !duty.dueAt || duty.dueAt - DAY < clock.now()) return;
  schedule(
    'deals.askpost',
    { id: agreement.id, obligationId: duty.id },
    { at: duty.dueAt - DAY, key: `nudge:${duty.id}` }
  );
}

export const startAdverts = (): Unsubscribe[] => [
  onTask('deals.advert', ({ id, obligationId, postId }, task) =>
    read(id, obligationId, postId, task.at).catch((error: unknown) => {
      if (!(error instanceof BrainError)) throw error;
      if (error.problem !== 'refused' && waitedFor(task) < 3 * HOUR) return { retryIn: 20 * MINUTE };
      // The player did their part. That nobody could read it is not held against them.
      const found = dutyOf(id, obligationId);
      if (found && tryService('social')?.post(postId)?.status === 'live') accept(found, postId, clock.now());
      return undefined;
    })
  ),
  onTask('deals.askpost', ({ id, obligationId }, task) =>
    // Tomorrow it would be too late to remind anybody.
    nudge(id, obligationId, task.at).catch(() => undefined)
  )
];
