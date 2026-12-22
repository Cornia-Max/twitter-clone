import { costUsd } from '@/brain/models';
import { DAY } from '@/kernel/clock';
import type { Activity, ModelPrice } from '@/world/settings';
import type { Ms } from '@/contracts/common';

/** A typical call: the world's standing rules from cache, the situation, and a batch of short answers with thinking. */
const TYPICAL = { input_tokens: 3500, cache_read_input_tokens: 2500, output_tokens: 1500 };
export const typicalCallUsd = (price: ModelPrice): number => costUsd(price, TYPICAL);

/** Background calls in an hour with X open and nothing else going on, story reactions included. */
const CALLS_PER_HOUR: Record<Activity, number> = { calm: 5, normal: 10, busy: 20 };
export const hourlyUsd = (activity: Activity, perCall: number): number => CALLS_PER_HOUR[activity] * perCall;

interface TaskTotals {
  usd: number;
  calls: number;
}
export interface UsageDay {
  usd: number;
  calls: number;
  tokensIn: number;
  tokensOut: number;
  byTask: Record<string, TaskTotals>;
}
export type UsageDays = Record<string, UsageDay>;

/** The key the usage meter files a moment under: the local calendar day, '2026-12-22'. */
export const dayKey = (at: Ms): string => new Date(at).toLocaleDateString('en-CA');

/** What background life has really cost per call lately, once there is enough of it to tell; else a typical call. */
export function ambientCallUsd(days: UsageDays, price: ModelPrice): number {
  let usd = 0;
  let calls = 0;
  for (const day of Object.values(days)) {
    const entry = day.byTask['x.ambient'];
    if (!entry) continue;
    usd += entry.usd;
    calls += entry.calls;
  }
  return calls >= 5 ? usd / calls : typicalCallUsd(price);
}

/** '$0.0011', '$0.04', '$2.00': small amounts keep two significant digits. */
export function money(usd: number): string {
  if (usd <= 0) return '$0.00';
  if (usd >= 0.1) return `$${usd.toFixed(2)}`;
  if (usd < 0.0001) return 'under $0.0001';
  const short = String(Number(usd.toFixed(Math.min(4, 1 - Math.floor(Math.log10(usd))))));
  return `$${short.length < 4 ? usd.toFixed(2) : short}`;
}

export const priceLine = (price: ModelPrice): string =>
  `$${price.input.toFixed(2)} in, $${price.output.toFixed(2)} out per million tokens`;

const roughly = (n: number): string => {
  const step = 10 ** Math.max(0, Math.floor(Math.log10(Math.max(1, n))) - 1);
  return (Math.round(n / step) * step).toLocaleString('en-US');
};

/** What a daily budget is worth with this model, in words. */
export function budgetInWords(budgetUsd: number, price: ModelPrice): string {
  const calls = Math.floor(budgetUsd / typicalCallUsd(price));
  if (calls < 1) return 'Not enough for a single call with this model.';
  const rate = calls / 16;
  const feel =
    rate >= 40
      ? 'More than one person can use up in a day.'
      : rate >= 12
        ? 'Enough for a full day of a lively world.'
        : rate >= 4
          ? 'Enough for a few busy hours, or a calm day.'
          : 'Enough for a short visit. The world goes quiet once it is used up.';
  return `Room for about ${roughly(calls)} answers a day. One answer is, for example, a whole round of replies to your post, or an email from a customer. ${feel}`;
}

/** Budgets the slider offers, in USD. */
export const BUDGETS = [0.25, 0.5, 1, 2, 3, 5, 8, 12, 20, 35, 50];
export const nearestBudget = (usd: number): number =>
  BUDGETS.reduce((best, value, i) => (Math.abs(value - usd) < Math.abs(BUDGETS[best] - usd) ? i : best), 0);

/* ------------------------------------------------------ history --------------------------------------------------- */

/** The last `count` calendar days, oldest first, including the empty ones. */
export function lastDays(days: UsageDays, count: number, now: Ms): { at: Ms; usd: number; calls: number }[] {
  const noon = new Date(now);
  noon.setHours(12, 0, 0, 0);
  return Array.from({ length: count }, (_, i) => {
    const at = noon.getTime() - (count - 1 - i) * DAY;
    const day = days[dayKey(at)];
    return { at, usd: day?.usd ?? 0, calls: day?.calls ?? 0 };
  });
}

export function monthUsd(days: UsageDays, now: Ms): number {
  const month = dayKey(now).slice(0, 7);
  return Object.entries(days)
    .filter(([key]) => key.startsWith(month))
    .reduce((sum, [, day]) => sum + day.usd, 0);
}

export interface Share extends TaskTotals {
  label: string;
}

/** Spend by kind of work, in human words, largest first. */
export function breakdown(days: UsageDay[]): Share[] {
  const totals = new Map<string, Share>();
  for (const day of days)
    for (const [task, { usd, calls }] of Object.entries(day.byTask)) {
      const label = taskGroup(task);
      const entry = totals.get(label) ?? { label, usd: 0, calls: 0 };
      totals.set(label, { label, usd: entry.usd + usd, calls: entry.calls + calls });
    }
  return [...totals.values()].sort((a, b) => b.usd - a.usd);
}

/* -------------------------------------------------- tasks in words ------------------------------------------------ */

const EXACT: Record<string, string> = {
  'lookup.what': 'What to look up before an answer',
  'lookup.research': 'Web searches before an answer',
  'x.ambient': 'Everyday posts on X',
  'x.story': 'Reactions to the news on X',
  'x.thread': 'Replies on X',
  'x.replies': 'Replies on X',
  'x.judge': 'What X makes of your posts',
  'x.moderation': 'Reports and moderation on X',
  'x.search': 'Search results on X',
  'x.profile': 'Profiles on X',
  'x.art': 'Pictures posted on X',
  'x.group': 'Group chats on X',
  'converse.x_dm': 'Direct messages on X',
  'converse.x_public': 'Replies on X',
  'converse.email': 'Emails',
  'converse.discord': 'Chats on Discord',
  'converse.discord_dm': 'Chats on Discord',
  'converse.linkedin': 'Messages on LinkedIn',
  'converse.sms': 'Text messages',
  'converse.work_chat': 'Chats at work',
  'converse.call': 'Phone calls',
  'phone.cold': 'Texts and calls from strangers',
  'converse.interview': 'Job interviews',
  'converse.support_chat': 'Support chats',
  'converse.hf_discussion': 'Discussions on Hugging Face',
  'converse.github_issue': 'Issues on GitHub',
  'converse.in_person': 'Meetings in person',
  'hands.step': 'People working at their computers',
  'web.judge': 'Visitors on your sites',
  'web.letter': 'Mail from your site visitors',
  'setup.check': 'Checking your key'
};
const AREA: Record<string, string> = {
  lookup: 'Looking things up',
  x: 'X',
  converse: 'Conversations',
  mail: 'Email',
  gmail: 'Email',
  desk: 'Support desks',
  web: 'Your sites',
  discord: 'Discord',
  linkedin: 'LinkedIn',
  huggingface: 'Hugging Face',
  hf: 'Hugging Face',
  chrome: 'Browsing',
  press: 'News reporters',
  shopping: 'Shops and donations',
  gofundme: 'Donors',
  amazon: 'Amazon',
  bank: 'Banks',
  stripe: 'Stripe',
  people: 'Employees and candidates',
  deals: 'Grants and deals',
  partners: 'Partnerships',
  outside: 'Meetings in person',
  ailabs: 'AI labs and chatbots',
  race: 'AI labs and chatbots',
  setup: 'Checking your key',
  agency: 'People acting on their own',
  world: 'Who exists in the world',
  calendar: 'Calendar invitations',
  phone: 'Phone calls',
  colab: 'Assistants in Colab and VS Code',
  vscode: 'Assistants in Colab and VS Code',
  compute: 'Servers and GPUs',
  github: 'GitHub',
  hn: 'Hacker News',
  hq: 'Your companies',
  law: 'Lawyers, courts and offices',
  takedowns: 'Lawyers, courts and offices',
  local: 'Shops and trades in town',
  market: 'Business for sale',
  play: 'Play Store reviews',
  property: 'Property',
  search: 'Browsing',
  sites: 'Browsing',
  threats: 'Hackers and security'
};

/** 'x.ambient' as something a person would say. New tasks fall back to their area, then to their own name. */
export function taskGroup(task: string): string {
  if (EXACT[task]) return EXACT[task];
  const area = task.split(/[.:/]/)[0];
  if (AREA[area]) return AREA[area];
  const words = area.replace(/[-_]+/g, ' ').trim();
  return words ? words[0].toUpperCase() + words.slice(1) : 'Other';
}
/** The same with the kind of work, for a list of single calls. */
export function taskLabel(task: string): string {
  if (EXACT[task]) return EXACT[task];
  const [, ...rest] = task.split(/[.:/]/);
  const detail = rest
    .join(' ')
    .replace(/[-_]+/g, ' ')
    .replace(/([a-z])([A-Z])/g, '$1 $2')
    .toLowerCase()
    .trim();
  return detail ? `${taskGroup(task)}: ${detail}` : taskGroup(task);
}
