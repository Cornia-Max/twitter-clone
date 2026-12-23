import { oneLine, quoted } from '@/brain/quote';
import { clock, DAY } from '@/kernel/clock';
import { inHomeTime } from '@/world/brief';
import { recall } from '@/world/journal';
import { usd } from '@/world/money';
import { shown } from '@/world/pictures';
import { playerName } from '@/world/player';
import { categoryOf } from './categories';
import { sentCents } from './fees';
import type { Ms } from '@/contracts/common';
import type { MyCampaign } from './types';

/** The page and what is publicly known, for everybody who has to form an opinion about it. */
export function describe(campaign: MyCampaign, at: Ms = clock.now()): string {
  const day = (when: Ms): string => inHomeTime(when, { month: 'short', day: 'numeric' });
  const words = campaign.donations.filter(({ comment, refundedAt }) => comment && !refundedAt).slice(0, 5);
  const known = recall({
    about: `${campaign.organizer} ${playerName()} ${campaign.title} money`,
    limit: 9,
    at
  });
  // Somebody who came by last week did not read what was posted yesterday.
  const updates = campaign.updates.filter((one) => one.at <= at);
  const taken = campaign.transfers.filter((one) => one.status !== 'returned' && one.at <= at);
  return [
    `<page>`,
    `Title: ${oneLine(campaign.title)}`,
    `Organiser: ${oneLine(campaign.organizer)}, ${campaign.place}. For: ${campaign.beneficiary === 'self' ? 'themselves' : `${oneLine(campaign.beneficiaryName ?? '')}${campaign.beneficiary === 'charity' ? ' (a charity)' : ''}`}. Category: ${categoryOf(campaign.category)?.name}.`,
    `Goal ${usd(campaign.goalCents)}, raised ${usd(campaign.raisedCents)} from ${campaign.count} donations since ${day(campaign.publishedAt ?? campaign.createdAt)}. Today is ${day(at)}.`,
    taken.length > 0 &&
      `${usd(sentCents(campaign))} was paid out ${taken.every(({ direct }) => direct) ? `straight to ${oneLine(campaign.beneficiaryName ?? '')}` : `to the organiser's own bank account`}, last on ${day(Math.max(...taken.map((t) => t.at)))}.`,
    `Photo: ${oneLine((campaign.cover && shown(campaign.cover)) || campaign.cover?.alt || 'not recognisable')}`,
    `Story: ${quoted(campaign.story.slice(0, 3200))}`,
    ...updates.slice(0, 3).map(({ at: when, text }) => `Update ${day(when)}: ${quoted(text.slice(0, 600))}`),
    !updates.length && at - campaign.createdAt > 5 * DAY && 'No updates so far.',
    ...words.map(({ name, comment }) => `Donor ${oneLine(name ?? 'Anonymous')}: ${oneLine(comment ?? '')}`),
    !!campaign.questions?.length &&
      `Asked by mail: ${campaign.questions
        .slice(-3)
        .map(({ text }) => oneLine(text.slice(0, 200)))
        .join(' / ')}`,
    `</page>`,
    known.length > 0 && `<publicly_known>\n${known.map(oneLine).join('\n')}\n</publicly_known>`
  ]
    .filter(Boolean)
    .join('\n');
}
