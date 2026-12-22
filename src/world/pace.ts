import { SECOND } from '@/kernel/clock';
import { hurry, useWaiting } from '@/kernel/scheduler';
import { settings } from './settings';
import type { Unsubscribe } from '@/contracts/common';
import type { TaskMap } from '@/kernel/scheduler';

/*
 * How long others take to answer. They say so themselves, and by default it takes as long as it really would: a friend
 * minutes, a company a day, and offices are closed at night. The player can speed that up with a button in the quick
 * settings. As long as it is on, whatever others are about to say or decide comes within a minute or two, in the order
 * it would have come. The clock stays real, and so do bills, deadlines, parcels and training.
 */

/** Words that are written and on their way to the player. */
const MESSAGES: (keyof TaskMap)[] = [
  'gmail.reply',
  'basics.text.say',
  'x.dm.deliver',
  'outside.text',
  'people.say',
  'hq.answer',
  'law.reply',
  'local.chat.answer',
  'stripe.chatAnswer',
  'spheron.support.answer',
  'web.support.answer',
  'github.comment',
  'huggingface.comment'
];

/** What others do or decide because of something the player asked for. Nothing here may have a date of its own. */
const DECISIONS: (keyof TaskMap)[] = [
  'actor.act',
  'desk.act',
  'basics.text.react',
  'basics.call.heard',
  'x.dm.seen',
  'x.dm.typing',
  'x.dm.act',
  'x.appeal',
  'x.review',
  'x.community.answer',
  'google.verdict',
  'deals.consider',
  'deals.draft',
  'deals.respond',
  'market.answer',
  'market.board',
  'market.findings',
  'market.approval',
  'people.applicants',
  'people.inviteAnswer',
  'people.references',
  'people.takehome',
  'people.ponder',
  'hq.candidates',
  'hq.offer',
  'bank.underwrite',
  'stripe.review',
  'stripe.holdReview',
  'stripe.invoiceAnswer',
  'stripe.ein',
  'gofundme.review',
  'huggingface.gate',
  'spheron.joined',
  'shopping.business',
  'local.permit',
  'property.contract',
  'law.revise',
  'law.registry'
];
const ANSWERS = [...MESSAGES, ...DECISIONS];

const WITHIN = 90 * SECOND;

export const hurried = (): boolean => settings.get().hurry;
export const useHurried = (): boolean => settings.use((s) => s.hurry);

export function setHurried(on: boolean): void {
  settings.set((s) => void (s.hurry = on));
  if (on) hurry(ANSWERS, WITHIN);
}

/** How many messages are on their way. */
export const useMessagesOnTheWay = (): number => useWaiting(MESSAGES);

/** Keeps an eye on what is planned while the button is on. */
export function startPace(): Unsubscribe {
  const timer = setInterval(() => hurried() && hurry(ANSWERS, WITHIN), 5 * SECOND);
  return () => clearInterval(timer);
}
