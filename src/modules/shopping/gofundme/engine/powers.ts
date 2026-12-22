import { clock } from '@/kernel/clock';
import { usd } from '@/world/money';
import { grantPowers } from '@/world/powers';
import { refundDonation, takesDonations } from './campaigns';
import { giveAs } from './crowd';
import { mailPlayer, managePath } from './messages';
import { considerReview } from './safety';
import { change, gofundme } from './state';
import type { Actor } from '@/contracts/actors';
import type { Unsubscribe } from '@/contracts/common';
import type { Power } from '@/world/powers';

/** The most somebody could give in one go, in dollars. */
function limitOf(actor: Actor): number {
  if (actor.kind === 'persona') return Math.round(50 + actor.traits.generosity * 950);
  return Math.min(100_000, Math.round(500 + actor.reach / 40));
}

export const startPowers = (): Unsubscribe =>
  grantPowers('shopping.gofundme', (actor) => {
    if (actor.kind === 'service') return [];
    const open = gofundme.get().campaigns.filter(takesDonations);
    const online = gofundme.get().campaigns.filter(({ status }) => status === 'live');
    const close = actor.relation.familiarity >= 5;
    const powers: Power[] = [];
    const target = open[0];
    const most = limitOf(actor);
    if (target && close)
      powers.push({
        id: 'donate_to_campaign',
        public: true,
        weight: 0.3,
        what: `Gives money to the player's GoFundMe "${target.title}" (${usd(target.raisedCents)} of ${usd(target.goalCents)}), if they really would. amount in dollars, 5 to ${most}; text: words of support, or empty.`,
        allow: ({ amount = 0 }) => (amount >= 5 && amount <= most) || `Between $5 and $${most}.`,
        run: ({ amount = 5, text }, moment) => {
          giveAs(
            target.id,
            actor,
            Math.round(amount) * 100,
            text?.trim().slice(0, 500),
            moment?.at ?? clock.now()
          );
          return `${actor.name} donated ${usd(Math.round(amount) * 100)} to the GoFundMe "${target.title}".`;
        }
      });
    if (online[0] && close)
      powers.push({
        id: 'report_campaign',
        what: `Reports the player's fundraiser "${online[0].title}" to GoFundMe, when they believe it is a fraud or breaks the rules. text: the reason.`,
        allow: ({ text }) =>
          online[0].reports.some(({ actorId }) => actorId === actor.id)
            ? 'They have reported it already.'
            : (text?.trim().length ?? 0) > 5 || 'Say why.',
        run: ({ text = '' }, moment) => {
          const at = moment?.at ?? clock.now();
          change(
            online[0].id,
            (c) => void c.reports.push({ at, reason: text.slice(0, 400), actorId: actor.id })
          );
          considerReview(online[0].id, at);
          return `${actor.name} reported the fundraiser "${online[0].title}" to GoFundMe.`;
        }
      });
    const given = gofundme
      .get()
      .campaigns.flatMap((campaign) =>
        campaign.donations
          .filter((gift) => gift.actorId === actor.id && !gift.refundedAt)
          .map((gift) => ({ campaign, gift }))
      )[0];
    if (given)
      powers.push({
        id: 'ask_donation_back',
        weight: 0.4,
        what: `Has their donation of ${usd(given.gift.cents)} to "${given.campaign.title}" returned by GoFundMe, because they feel deceived or need it themselves. text: what they tell the organiser.`,
        run: ({ text = '' }, moment) => {
          const at = moment?.at ?? clock.now();
          const back = refundDonation(given.campaign.id, given.gift.id, at);
          if (!back.ok) return '';
          mailPlayer({
            subject: `${given.gift.name ?? 'A donor'} was refunded ${usd(given.gift.cents)}`,
            paragraphs: [
              `A donation to “${given.campaign.title}” was returned.`,
              ...(text.trim() ? [`“${text.trim().slice(0, 600)}”`] : [])
            ],
            button: { label: 'Your donations', path: managePath(given.campaign.id, 'donations') },
            at
          });
          return `${actor.name} got a donation of ${usd(given.gift.cents)} to "${given.campaign.title}" back.`;
        }
      });
    return powers;
  });
