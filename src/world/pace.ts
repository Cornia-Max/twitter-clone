import { MINUTE, SECOND } from '@/kernel/clock';
import { hurry, useWaiting } from '@/kernel/scheduler';
import { settings } from './settings';
import type { Ms, Unsubscribe } from '@/contracts/common';
import type { TaskMap } from '@/kernel/scheduler';

/*
 * How long others take to answer. They say so themselves, and by default it takes as long as it really would: a friend
 * minutes, a company a day, and offices are closed at night. The player can choose something else in Settings > Speed &
 * time, or with the button in the quick settings: answers then come at once or after a time of their choice, in the
 * order they would have come. The clock stays real, and so do bills, deadlines, parcels, work and training.
 */

/** Somebody opens it, reads, thinks. What comes of it is a message or a decision below, and that has its own time. */
const STEPS: (keyof TaskMap)[] = [
  'gmail.read',
  'gmail.readMany',
  'google.appeal',
  'basics.text.think',
  'x.judge',
  'x.real',
  'brands.hear',
  'x.dm.answer',
  'discord.dm',
  'slack.dm',
  'people.read',
  'people.plan',
  'hq.read',
  'hq.assign',
  'github.reply',
  'huggingface.reply',
  'github.invited',
  'vercel.invited',
  'x.delegate.invited',
  'huggingface.invited',
  'market.support',
  'shopping.support.ask',
  'spheron.support.ask',
  'web.support.ask',
  'stripe.chatAsk',
  'local.chat.ask',
  'hands.step',
  'web.names.read',
  'web.sales.read',
  'account.event'
];

/** Words that are written and on their way to the player. */
const MESSAGES: (keyof TaskMap)[] = [
  'gmail.reply',
  'gmail.handsMail',
  'basics.text.say',
  'x.dm.deliver',
  'outside.text',
  'people.say',
  'people.answer',
  'hq.answer',
  'law.reply',
  'local.chat.answer',
  'market.deliver',
  'market.supportSays',
  'shopping.support.say',
  'stripe.chatAnswer',
  'spheron.support.answer',
  'web.support.answer',
  'github.comment',
  'huggingface.comment',
  'github.joined',
  'vercel.joined',
  'x.delegate.joined',
  'huggingface.joined',
  'chrome.press.answer',
  'takedowns.mail',
  'emergency.paper',
  'web.names.answer',
  'web.sales.answer'
];

/** What others do or decide because of something the player asked for. Nothing here may have a date of its own. */
const DECISIONS: (keyof TaskMap)[] = [
  'actor.act',
  'desk.act',
  'papers.issue',
  'basics.text.react',
  'basics.call.heard',
  'x.dm.seen',
  'x.dm.typing',
  'x.dm.act',
  'x.engage',
  'x.follow',
  'x.unfollow',
  'x.note',
  'x.appeal',
  'x.review',
  'x.community.answer',
  'google.verdict',
  'discord.friend',
  'deals.consider',
  'deals.draft',
  'deals.handshake',
  'deals.inside',
  'deals.respond',
  'market.answer',
  'market.approve',
  'market.board',
  'market.findings',
  'market.approval',
  'people.applicants',
  'people.comments',
  'people.inviteAnswer',
  'people.references',
  'people.takehome',
  'people.ponder',
  'hq.banned',
  'hq.candidates',
  'hq.offer',
  'bank.underwrite',
  'stripe.review',
  'stripe.holdReview',
  'stripe.invoiceAnswer',
  'stripe.ein',
  'gofundme.review',
  'huggingface.gate',
  'huggingface.review',
  'spheron.joined',
  'shopping.business',
  'local.permit',
  'journey.permit',
  'offices.draft',
  'property.contract',
  'emergency.detective',
  'law.inbox',
  'law.revise',
  'law.registry',
  'takedowns.read',
  'takedowns.think',
  'takedowns.act',
  'web.names.handover',
  'web.sales.arrive',
  'account.review',
  'account.promise',
  'abroad.step',
  'abroad.change',
  'abroad.bank'
];

/** Whoever writes two messages in a row is read once, after the second. */
const BREATH = 2 * SECOND;

/** How long answers take by the player's choice, 0 for at once. `null`: as long as they really would. */
export const replyTime = (): Ms | null => {
  const { hurry: chosen, replyAfter } = settings.get();
  return chosen ? replyAfter : null;
};
export const useReplyTime = (): Ms | null => settings.use((s) => (s.hurry ? s.replyAfter : null));

/** The player does not want to wait for others. */
export const hurried = (): boolean => settings.get().hurry;

/** 'Real time', 'Instant', 'After 90 min': short enough for a tile. */
export function replyTimeInWords(after: Ms | null): string {
  if (after === null) return 'Real time';
  const minutes = Math.round(after / MINUTE);
  if (after < SECOND) return 'Instant';
  if (after < MINUTE) return `After ${Math.round(after / SECOND)} sec`;
  return minutes % 60 || minutes < 60 ? `After ${minutes} min` : `After ${minutes / 60} h`;
}

export function setReplyTime(after: Ms | null): void {
  settings.set((s) => {
    s.hurry = after !== null;
    if (after !== null) s.replyAfter = after;
  });
  hasten();
}

/** The button: between real time and what was chosen last. */
export function setHurried(on: boolean): void {
  settings.set((s) => void (s.hurry = on));
  hasten();
}

/** How many messages are on their way. */
export const useMessagesOnTheWay = (): number => useWaiting(MESSAGES);

/** What the player wrote and nobody has answered yet: on its way, unopened, or being read right now. */
const UNREAD: (keyof TaskMap)[] = [
  'gmail.deliver',
  'gmail.read',
  'basics.text.think',
  'x.dm.answer',
  'discord.dm',
  'slack.dm',
  'market.support',
  'shopping.support.ask',
  'spheron.support.ask',
  'web.support.ask',
  'stripe.chatAsk',
  'local.chat.ask',
  'people.read',
  'hq.read',
  'web.names.read',
  'web.sales.read'
];
export const useNotReadYet = (): number => useWaiting(UNREAD);

const timetables = new Set<(within: Ms) => void>();
/** For modules that keep their own timetable of what others will say: `bring` moves it into the time that is left. */
export function keepPace(bring: (within: Ms) => void): Unsubscribe {
  timetables.add(bring);
  return () => void timetables.delete(bring);
}

function hasten(): void {
  const within = replyTime();
  if (within === null) return;
  hurry(STEPS, BREATH);
  hurry([...MESSAGES, ...DECISIONS], within);
  for (const bring of timetables) bring(within);
}

/** Keeps an eye on what is planned while answers are faster than in reality. */
export function startPace(): Unsubscribe {
  const timer = setInterval(hasten, SECOND);
  return () => clearInterval(timer);
}
