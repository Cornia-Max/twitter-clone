import { clock, MINUTE } from '@/kernel/clock';
import { chaos } from '@/kernel/rng';
import { schedule } from '@/kernel/scheduler';
import { tryService } from '@/kernel/services';
import { charge } from '@/world/money';
import { paidBack } from './act';
import { editMatter, editOutage, matterById } from './state';
import { nameOf, PLAYER } from './subjects';
import type { XAccount } from '@/contracts/social';
import type { Id } from '@/contracts/common';
import type { Cents } from '@/contracts/common';
import type { PaySource } from '@/contracts/money';

/** The account an answer in this name comes from. */
export function voiceOf(by: Id): XAccount | undefined {
  const social = tryService('social');
  const mine = social?.mine() ?? [];
  if (by !== PLAYER) {
    const company = mine.find(({ companyId }) => companyId === by);
    if (company) return company;
  }
  return mine.find(({ companyId }) => !companyId) ?? mine[0];
}

/** Says something to it where everybody reads it: as a post, or under the post of one of them. Throws with X's words. */
export function answerInPublic(matterId: Id, text: string, replyToId?: Id): void {
  const matter = matterById(matterId);
  const social = tryService('social');
  const account = matter && voiceOf(matter.by);
  if (!matter || !social || !account) throw new Error('You need an X account for that.');
  const post = social.createPost({ text, ...(replyToId && { replyToId }) }, account.id);
  const at = post.createdAt ?? clock.now();
  editMatter(matterId, (m) => void m.answers.push({ at, text: text.trim(), where: 'X' }));
  if (matter.outageId)
    return editOutage(matter.outageId, (one) => void one.said.push({ at, text: text.trim() }));
  schedule(
    'watch.again',
    { matterId, why: 'answer' },
    { at: at + chaos.float(8, 30) * MINUTE, key: `watch.again:${matterId}` }
  );
}

/** Pays somebody what they want back, or a part of it. Returns what the bank says when it does not go through. */
export function giveBack(matterId: Id, voiceId: Id, source: PaySource, amountCents: Cents): string | null {
  const matter = matterById(matterId);
  const voice = matter?.voices.find(({ id }) => id === voiceId);
  if (!matter || !voice) return 'This is over.';
  const at = clock.now();
  const result = charge({
    source,
    amountCents,
    merchant: voice.name,
    memo: `Refund, ${nameOf(matter.by)}`,
    category: 'transfer',
    ref: `watch:${voiceId}`,
    at
  });
  if (!result.ok) return result.message;
  paidBack(matterId, voiceId, amountCents, at);
  return null;
}
