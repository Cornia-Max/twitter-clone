import { getActor } from '@/world/actors';
import { playerEmail } from '@/world/comms';
import { mailsWith, orderDraft } from './draft';
import type { DealsService } from '@/contracts/agreements';
import type { Ability, AbilityArgs } from '@/contracts/actors';

export const SEND_CONTRACT: Pick<Ability, 'id' | 'what'> = {
  id: 'send_contract',
  what: 'send the player a real contract to sign through DocuSign: the lawyers of a company draw it up, somebody who works alone fills in their usual page. Only once both of you want this and the essentials are settled (who does what, for how much, by when), or to put a concrete offer of your own on the table; never as a polite gesture. Whatever it promises you will really have to do. text: all terms as agreed, with every amount, date, duty and condition on both sides. amount: days until it is sent (0 = today, absent = as long as it takes).'
};

export const allowContract = ({ text }: AbilityArgs): true | string =>
  !playerEmail()
    ? 'the player has no email address to send a contract to'
    : (text?.trim().length ?? 0) < 20
      ? 'write down the terms'
      : true;

export const contractAbility: DealsService['contractAbility'] = ({
  actorId,
  email,
  companyId,
  transcript
}) => ({
  ...SEND_CONTRACT,
  allow: allowContract,
  run: ({ amount, text }) => {
    const actor = getActor(actorId);
    if (!actor) return 'Nobody is there to send a contract.';
    orderDraft(
      {
        actorId,
        email,
        companyId,
        transcript: transcript.length ? transcript : mailsWith(actor),
        terms: text
      },
      amount
    );
    return `${actor.name} is having a contract drawn up: ${text}`;
  }
});
