import { bus } from '@/kernel/bus';
import { clock, DAY, MINUTE } from '@/kernel/clock';
import { contributeBrief } from '@/world/brief';
import { usd } from '@/world/money';
import { hostContent } from '@/world/published';
import { isOnline, poke } from './campaigns';
import { startCrowd } from './crowd';
import { startGiving } from './giving';
import { campaignUrl, mailPlayer, managePath, SAFETY } from './messages';
import { startPayouts } from './payouts';
import { startPowers } from './powers';
import { startSafety } from './safety';
import { change, gofundme, myCampaign } from './state';
import type { Unsubscribe } from '@/contracts/common';
import type { XPost } from '@/contracts/social';
import type { Published } from '@/world/published';
import type { MyCampaign } from './types';

const LINK = /gofundme\.com\/f\/([a-z0-9-]+)/gi;

/** A post by the player that links to one of their fundraisers sends people there for as long as it is seen. */
export function notice(post: XPost): void {
  const text = [post.text, post.card?.url, post.article?.body].filter(Boolean).join(' ');
  for (const [, slug] of text.matchAll(LINK)) {
    const campaign = myCampaign(slug.toLowerCase());
    if (!campaign || post.id in campaign.posts) continue;
    change(campaign.id, (c) => void (c.posts[post.id] = 0));
    poke(campaign.id, 12 * MINUTE);
  }
}

const published = (campaign: MyCampaign): Published => ({
  ref: campaign.id,
  kind: 'campaign',
  title: campaign.title,
  url: campaignUrl(campaign.slug),
  at: campaign.publishedAt ?? campaign.createdAt,
  shows: `Fundraiser for ${usd(campaign.goalCents)}: ${campaign.story.replace(/\s+/g, ' ').slice(0, 380)}${campaign.cover?.alt ? ` Cover: ${campaign.cover.alt}` : ''}`
});

export const startGoFundMe = (): Unsubscribe[] => {
  contributeBrief('gofundme', () =>
    gofundme
      .get()
      .campaigns.filter(
        (campaign) =>
          campaign.status === 'live' ||
          campaign.status === 'review' ||
          (campaign.status === 'removed' && clock.now() - (campaign.endedAt ?? 0) < 14 * DAY)
      )
      .slice(0, 2)
      .map((campaign) =>
        campaign.status === 'removed'
          ? `GoFundMe removed the player's fundraiser "${campaign.title}" and refunded the donors.`
          : `The player's GoFundMe "${campaign.title}" (for ${campaign.beneficiary === 'self' ? 'themselves' : campaign.beneficiaryName}): ${usd(campaign.raisedCents)} of ${usd(campaign.goalCents)} from ${campaign.count} donations${campaign.status === 'review' ? ', donations paused' : ''}. ${campaignUrl(campaign.slug)}`
      )
  );
  return [
    startCrowd(),
    ...startSafety(),
    ...startPayouts(),
    ...startGiving(),
    startPowers(),
    bus.on('x.posted', notice),
    hostContent({
      id: 'gofundme',
      name: 'GoFundMe',
      copyrightMail: 'copyright@gofundme.com',
      mine: () =>
        gofundme
          .get()
          .campaigns.filter((campaign) => isOnline(campaign))
          .map(published),
      find: (refOrUrl) => {
        const slug = /gofundme\.com\/f\/([a-z0-9-]+)/i.exec(refOrUrl)?.[1]?.toLowerCase();
        const campaign = myCampaign(slug ?? refOrUrl);
        return campaign && isOnline(campaign) ? published(campaign) : null;
      },
      takeDown: (ref, { by, reason, at }) => {
        const campaign = myCampaign(ref);
        if (!campaign || !isOnline(campaign)) return false;
        change(ref, (c) => {
          c.hidden = { by, reason, at, was: c.status === 'review' ? 'live' : c.status };
          c.status = 'review';
        });
        mailPlayer({
          from: 'safety',
          subject: 'Your fundraiser is not available',
          paragraphs: [
            `We have hidden “${campaign.title}” because of a request by ${by} (${reason}).`,
            `Donations and transfers are paused. Reply to this email or write to ${SAFETY} if you disagree.`
          ],
          button: { label: 'Open your fundraiser', path: managePath(ref) },
          important: true,
          at
        });
        return true;
      },
      putBack: (ref) => {
        const campaign = myCampaign(ref);
        if (!campaign?.hidden) return false;
        change(ref, (c) => {
          if (c.hidden) c.status = c.hidden.was;
          c.seenUntil = clock.now();
          delete c.hidden;
        });
        poke(ref);
        return true;
      }
    })
  ];
};
