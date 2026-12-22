import { clock, HOUR } from '@/kernel/clock';
import { onTask, schedule } from '@/kernel/scheduler';
import { openApp, openUrl } from '@/os/api';
import { getActor } from '@/world/actors';
import { fileOf } from '@/world/account-desk/files';
import { payInvoice } from '@/world/account-desk/settle';
import { agreementsWith, declineAgreement, payObligation } from '@/world/agreements';
import { notify } from '@/world/comms';
import { usd } from '@/world/money';
import { inHomeTime } from '@/world/brief';
import { listPaymentSources } from '@/ui/payment-sources';
import { placeOf } from './state';
import type { HelperApp, Step, Talk } from './types';

declare module '@/kernel/scheduler' {
  interface TaskMap {
    'helper.remind': { app: HelperApp; ref: string; with: string; text: string };
  }
}

/** The app on the phone in which a conversation is. */
export const APP_ID: Record<HelperApp, string> = {
  gmail: 'gmail',
  messages: 'messages',
  slack: 'slack',
  x: 'x',
  x_dm: 'x',
  linkedin: 'linkedin',
  discord: 'discord',
  console: 'admin'
};

const MATTER = 3;

/** What would be paid with: the first one that has enough. */
const payer = (cents: number): ReturnType<typeof listPaymentSources>[number] | undefined =>
  listPaymentSources().find(({ disabled, availableCents }) => !disabled && availableCents >= cents);

function payStep(
  id: string,
  cents: number,
  what: string,
  pay: (
    source: NonNullable<ReturnType<typeof payer>>['source']
  ) => { ok: true } | { ok: false; message: string }
): Step[] {
  const from = payer(cents);
  if (!from) return [];
  return [
    {
      id,
      label: `Pay ${usd(cents)} with ${from.title}`,
      what: `pays ${usd(cents)} now: ${what}`,
      run: () => {
        const result = pay(from.source);
        if (!result.ok) throw new Error(result.message);
        return `Paid ${usd(cents)}.`;
      }
    }
  ];
}

/** Everything that is really open to the player here, besides sending an answer. */
export function stepsOf(talk: Talk): Step[] {
  const steps: Step[] = [...(talk.steps ?? [])];
  const { actorId } = talk;
  if (actorId) {
    const all = agreementsWith(actorId);
    for (const a of all
      .filter(({ status, sentBy }) => status === 'offered' && sentBy !== 'player')
      .slice(-MATTER))
      steps.push(
        {
          id: `sign:${a.id}`,
          label: `Read and sign "${a.title}"`,
          what: `opens the contract "${a.title}" in Docusign at the place for the signature`,
          run: () => {
            openApp('docusign', `/agreements/${a.id}`);
            return '';
          }
        },
        {
          id: `decline:${a.id}`,
          label: `Decline "${a.title}"`,
          what: `turns the contract "${a.title}" down for good`,
          run: () => {
            declineAgreement(a.id);
            return 'Declined.';
          }
        }
      );
    for (const a of all.filter(({ status }) => status === 'signed'))
      for (const o of a.obligations) {
        if (o.by !== 'player' || o.check?.kind !== 'payment' || !['open', 'missed'].includes(o.status))
          continue;
        if (steps.length > 8) break;
        steps.push(
          ...payStep(`pay:${a.id}:${o.id}`, o.check.amountCents, `${o.text} ("${a.title}")`, (source) =>
            payObligation(a.id, o.id, source)
          )
        );
      }
    for (const i of fileOf(actorId)
      ?.invoices.filter(({ status }) => status === 'open')
      .slice(-MATTER) ?? [])
      steps.push(
        ...payStep(`invoice:${i.id}`, i.amountCents, `invoice ${i.number}, ${i.text}`, (source) =>
          payInvoice(actorId, i.id, source)
        )
      );
    const phone = getActor(actorId)?.handles.phone;
    if (phone && talk.app !== 'console')
      steps.push({
        id: 'call',
        label: `Call ${talk.with.split(' ')[0]}`,
        what: 'opens the phone with their number, to talk it over',
        run: () => {
          openApp('phone', `/dial?number=${encodeURIComponent(phone)}`);
          return '';
        }
      });
  }
  steps.push(
    {
      id: 'remind',
      label: 'Remind me',
      what: 'does nothing now and brings this back after the hours given in "hours"',
      run: ({ hours = 24, text }) => {
        const at = clock.now() + Math.min(24 * 30, Math.max(1, hours)) * HOUR;
        schedule(
          'helper.remind',
          { app: talk.app, ref: talk.ref, with: talk.with, text: text ?? '' },
          { at, key: `helper.remind:${talk.app}:${talk.ref}` }
        );
        return `You get a reminder ${inHomeTime(at, { weekday: 'long', hour: 'numeric', minute: '2-digit' })}.`;
      }
    },
    {
      id: 'lawyer',
      label: 'Find a lawyer',
      what: 'opens UpCounsel, where one asks a lawyer about it before answering. Only when it has legal weight',
      run: () => {
        openUrl('https://www.upcounsel.com/');
        return '';
      }
    },
    {
      id: 'wait',
      label: 'Leave it',
      what: 'no answer, nothing is done',
      run: () => 'Left as it is.'
    }
  );
  return steps;
}

export const startReminders = (): (() => void) =>
  onTask('helper.remind', ({ app, ref, with: other, text }) => {
    const path = placeOf(app)?.path(ref);
    notify({
      appId: APP_ID[app],
      title: `Reminder: ${other}`,
      body: text || 'You wanted to come back to this.',
      path,
      group: `helper:${app}:${ref}`
    });
  });
