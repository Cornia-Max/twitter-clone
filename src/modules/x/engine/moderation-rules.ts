import { DAY, HOUR, MINUTE } from '@/kernel/clock';
import { rng } from '@/kernel/rng';
import type { Ms } from '@/contracts/common';
import type { ReportReason } from '@/contracts/social';
import type { ModerationCase, RuleId, Sanction } from './types';

/** X's rules by the names it uses in its notices. */
export const RULES: Record<Exclude<RuleId, 'none'>, string> = {
  violent_speech: 'Violent Speech',
  violent_entities: 'Violent & Hateful Entities',
  child_safety: 'Child Safety',
  abuse: 'Abuse and Harassment',
  hate: 'Hateful Conduct',
  self_harm: 'Suicide and Self-harm',
  sensitive_media: 'Adult Content and Violent Content',
  illegal_goods: 'Illegal or Certain Regulated Goods or Services',
  privacy: 'Private Information',
  non_consensual_nudity: 'Non-Consensual Nudity',
  impersonation: 'Misleading and Deceptive Identities',
  spam: 'Platform Manipulation and Spam',
  civic_integrity: 'Civic Integrity',
  synthetic_media: 'Authenticity'
};

export const REPORT_REASONS: { id: ReportReason; title: string; detail: string }[] = [
  {
    id: 'hate',
    title: 'Hate',
    detail:
      'Slurs, Racist or sexist stereotypes, Dehumanization, Incitement of fear or discrimination, Hateful references, Hateful symbols & logos'
  },
  {
    id: 'abuse',
    title: 'Abuse & Harassment',
    detail:
      'Insults, Unwanted Sexual Content & Graphic Objectification, Unwanted NSFW & Graphic Content, Violent Event Denial, Targeted Harassment and Inciting Harassment'
  },
  {
    id: 'violent_speech',
    title: 'Violent Speech',
    detail:
      'Violent Threats, Wish of Harm, Glorification of Violence, Incitement of Violence, Coded Incitement of Violence'
  },
  {
    id: 'child_safety',
    title: 'Child Safety',
    detail: 'Child sexual exploitation, grooming, physical child abuse, underage user'
  },
  {
    id: 'privacy',
    title: 'Privacy',
    detail:
      'Sharing private information, threatening to share/expose private information, sharing non-consensual intimate images, sharing images of me that I don’t want on the platform'
  },
  {
    id: 'spam',
    title: 'Spam',
    detail: 'Fake engagement, scams, fake accounts, malicious links'
  },
  {
    id: 'self_harm',
    title: 'Suicide or self-harm',
    detail: 'Encouraging, promoting, providing instructions or sharing strategies for self-harm.'
  },
  {
    id: 'sensitive_media',
    title: 'Sensitive or disturbing media',
    detail:
      'Graphic Content, Gratuitous Gore, Adult Nudity & Sexual Behavior, Violent Sexual Conduct, Bestiality & Necrophilia, Media depicting a deceased individual'
  },
  {
    id: 'impersonation',
    title: 'Impersonation',
    detail: 'Pretending to be someone else, including non-compliant parody/fan accounts'
  },
  {
    id: 'violent_entities',
    title: 'Violent & hateful entities',
    detail: 'Violent extremism and terrorist entities, hateful entities & networks'
  }
];

export const LOCK_12H = 12 * HOUR;
export const LOCK_7D = 7 * DAY;
const STRIKE_LIFE = 180 * DAY;

/** How long until somebody looks at it: threats jump the queue, one spam report can wait a day. */
export function reviewDelay(seed: string, reason: ReportReason, reports: number, automated = false): Ms {
  const r = rng(`review:${seed}`);
  if (automated) return r.float(3, 25) * MINUTE;
  const urgent = ['child_safety', 'violent_speech', 'self_harm', 'violent_entities'].includes(reason);
  const base = urgent ? r.float(12, 90) * MINUTE : r.float(1.2, 20) * HOUR;
  return Math.max(6 * MINUTE, base / Math.sqrt(Math.max(1, reports)));
}

export interface Verdict {
  rule: RuleId;
  /** 0 fine, 1 minor, 2 clear violation, 3 severe (credible threats, exploitation, coordinated abuse). */
  severity: number;
}

/**
 * The ladder: minor things lose reach, clear violations are removed, repeat offenders are locked for 12 hours, then 7
 * days, and lose the account when severe abuse goes on. A credible threat or anything involving children ends it at once.
 */
export function sanctionFor(verdict: Verdict, strikes: { at: Ms; severity: number }[], now: Ms): Sanction {
  const severity = Math.max(0, Math.min(3, Math.round(verdict.severity)));
  if (verdict.rule === 'none' || severity === 0) return 'none';
  const recent = strikes.filter(({ at }) => now - at < STRIKE_LIFE);
  const severe = recent.filter((s) => s.severity >= 3).length;
  if (verdict.rule === 'child_safety' && severity >= 2) return 'suspended';
  if (severity === 3) return severe >= 1 || recent.length >= 3 ? 'suspended' : 'lock_7d';
  if (severity === 2)
    return recent.length === 0
      ? 'removed'
      : recent.length === 1
        ? 'lock_12h'
        : recent.length <= 3
          ? 'lock_7d'
          : 'suspended';
  return recent.length >= 3 ? 'removed' : 'limited';
}

export const countsAsStrike = (sanction: Sanction): boolean => sanction !== 'none' && sanction !== 'limited';
export const removesPost = (sanction: Sanction): boolean => countsAsStrike(sanction);

/** What the owner of the post is told. */
export function noticeFor(sanction: Sanction, rule: RuleId, handle: string): string {
  const name = rule === 'none' ? '' : RULES[rule];
  switch (sanction) {
    case 'limited':
      return `Visibility limited: this post may violate the X Rules against ${name}.`;
    case 'removed':
      return `We removed one of your posts because it broke the X Rules against ${name}.`;
    case 'lock_12h':
      return `Your account @${handle} has been locked for 12 hours for violating the X Rules against ${name}. You can browse X, but you're limited to only sending Direct Messages to your followers.`;
    case 'lock_7d':
      return `Your account @${handle} has been locked for 7 days for repeatedly or severely violating the X Rules against ${name}. You can browse X, but you can't post, repost, follow or like.`;
    case 'suspended':
      return `Your account @${handle} is suspended. After careful review, we determined your account broke the X Rules against ${name}. Your account is permanently in read-only mode, which means you can't post, repost, or like content. If you think we got this wrong, you can submit an appeal.`;
    default:
      return 'We reviewed the reported post and found it does not break the X Rules.';
  }
}

export type CaseEvent =
  | { type: 'decide'; at: Ms; decision: NonNullable<ModerationCase['decision']> }
  | { type: 'appeal'; at: Ms; text: string; dueAt: Ms }
  | { type: 'answer'; at: Ms; granted: boolean };

/** open → decided → appealed → final. Anything out of order leaves the case as it is. */
export function advanceCase(item: ModerationCase, event: CaseEvent): ModerationCase {
  if (event.type === 'decide' && item.status === 'open')
    return {
      ...item,
      decision: event.decision,
      // Nothing to appeal when nothing happened.
      status: event.decision.sanction === 'none' ? 'final' : 'decided'
    };
  if (event.type === 'appeal' && item.status === 'decided')
    return { ...item, status: 'appealed', appeal: { text: event.text, at: event.at, dueAt: event.dueAt } };
  if (event.type === 'answer' && item.status === 'appealed' && item.appeal)
    return {
      ...item,
      status: 'final',
      appeal: { ...item.appeal, outcome: event.granted ? 'granted' : 'denied', decidedAt: event.at }
    };
  return item;
}
