import { deliverEmail, greeting, notify } from '@/world/comms';
import { getPlayer } from '@/world/player';
import { usd } from '@/world/money';
import { currentCompany } from '@/world/company';
import { simNow } from './sim';
import { POLICY } from './market/providers';
import type {
  CloudProvider,
  Hazard,
  HardwareOrder,
  HardwareQuote,
  Machine,
  Payment,
  SiteBill
} from '@/contracts/compute';
import type { EmailAddress } from '@/contracts/comms';
import type { Cents, Ms } from '@/contracts/common';

interface Sender extends EmailAddress {
  brand?: string;
  color: string;
}
const RUNPOD: Sender = { name: 'Runpod', email: 'noreply@runpod.io', brand: 'runpod', color: '#5D29F0' };
const VAST: Sender = { name: 'Vast.ai', email: 'support@vast.ai', brand: 'vast', color: '#0B5FFF' };
const SPHERON: Sender = { name: 'Spheron', email: 'noreply@spheron.ai', brand: 'spheron', color: '#1a6cff' };
const SENDERS: Record<CloudProvider, Sender> = { runpod: RUNPOD, vast: VAST, spheron: SPHERON };

const escape = (text: string): string =>
  text.replace(/[&<>"]/g, (c) => ({ '&': '&amp;', '<': '&lt;', '>': '&gt;', '"': '&quot;' })[c] as string);

type Block = string | [label: string, value: string][] | { button: string; url: string };

/** Institutional mail: the same content as plain text and as the sober HTML such senders use. */
function send(from: Sender, subject: string, blocks: Block[], options: { important?: boolean } = {}): void {
  const text: string[] = [];
  const html: string[] = [];
  for (const block of [greeting(), ...blocks])
    if (typeof block === 'string') {
      text.push(block);
      html.push(`<p style="margin:0 0 16px">${escape(block)}</p>`);
    } else if (Array.isArray(block)) {
      text.push(block.map(([label, value]) => `${label}: ${value}`).join('\n'));
      html.push(
        `<table role="presentation" width="100%" style="border-collapse:collapse;margin:0 0 20px">${block
          .map(
            ([label, value]) =>
              `<tr><td style="padding:8px 0;border-bottom:1px solid #e6e6ea;color:#5f6068">${escape(label)}</td><td align="right" style="padding:8px 0;border-bottom:1px solid #e6e6ea">${escape(value)}</td></tr>`
          )
          .join('')}</table>`
      );
    } else {
      text.push(`${block.button}: ${block.url}`);
      html.push(
        `<p style="margin:0 0 20px"><a href="${block.url}" style="display:inline-block;background:${from.color};color:#fff;text-decoration:none;padding:10px 18px;border-radius:6px;font-weight:600">${escape(block.button)}</a></p>`
      );
    }
  deliverEmail({
    from: { name: from.name, email: from.email },
    brand: from.brand,
    subject,
    text: text.join('\n\n'),
    html: `<div style="font-family:Inter,Helvetica,Arial,sans-serif;font-size:15px;line-height:1.55;color:#1b1c22;max-width:560px;margin:0 auto;padding:24px"><div style="font-size:18px;font-weight:700;color:${from.color};margin:0 0 20px">${escape(from.name)}</div>${html.join('')}</div>`,
    category: 'updates',
    important: options.important,
    provenance: 'system',
    at: simNow()
  });
}

export const when = (at: Ms, options: Intl.DateTimeFormatOptions = {}): string =>
  new Date(at).toLocaleString('en-US', {
    month: 'short',
    day: 'numeric',
    hour: 'numeric',
    minute: '2-digit',
    timeZoneName: 'short',
    timeZone: getPlayer()?.home.timezone,
    ...options
  });
export const day = (at: Ms): string =>
  new Date(at).toLocaleDateString('en-US', {
    month: 'long',
    day: 'numeric',
    year: 'numeric',
    timeZone: getPlayer()?.home.timezone
  });
export function span(ms: Ms): string {
  const minutes = Math.round(ms / 60_000);
  if (minutes < 60) return `${Math.max(1, minutes)} min`;
  const hours = minutes / 60;
  if (hours < 36) return `${hours < 10 ? Math.round(hours * 10) / 10 : Math.round(hours)} h`;
  return `${Math.round(hours / 24)} days`;
}
const names = (list: string[]): string =>
  list.length <= 4 ? list.join(', ') : `${list.slice(0, 3).join(', ')} and ${list.length - 3} more`;
const billingUrl = (provider: CloudProvider): string =>
  `https://${POLICY[provider].console}${POLICY[provider].billingPath}`;
const machinesUrl = (provider: CloudProvider): string =>
  `https://${POLICY[provider].console}${provider === 'runpod' ? '/pods' : '/instances'}`;
/** Vast.ai has no app of its own on the phone. */
const APP: Record<CloudProvider, string> = { runpod: 'runpod', vast: 'chrome', spheron: 'spheron' };
const notifyBilling = (provider: CloudProvider, title: string, body: string): void =>
  void notify({
    appId: APP[provider],
    title,
    body,
    path: provider === 'vast' ? undefined : POLICY[provider].billingPath,
    group: `${provider}:billing`,
    at: simNow()
  });

/** Push notification of the product the machine belongs to. */
export function alert(input: {
  /** 'datacenter' for the player's own hardware. */
  from: CloudProvider | 'datacenter';
  title: string;
  body: string;
  path: string;
  group?: string;
}): void {
  const { from, ...rest } = input;
  notify({ appId: from === 'datacenter' ? from : APP[from], ...rest, at: simNow() });
}

export const mails = {
  receipt(provider: CloudProvider, payment: Payment): void {
    send(SENDERS[provider], `Your ${SENDERS[provider].name} receipt [#${payment.receiptNumber}]`, [
      payment.kind === 'auto_pay'
        ? 'Your balance fell below your auto-pay threshold, so we added credits to your account.'
        : 'Thanks for your payment. The credits are available now.',
      [
        ['Amount paid', usd(payment.amountCents)],
        ['Date paid', day(payment.at)],
        ['Description', `${SENDERS[provider].name} credits`],
        ['Receipt number', payment.receiptNumber]
      ]
    ]);
  },
  paymentReversed(provider: CloudProvider, payment: Payment): void {
    send(
      SENDERS[provider],
      `Payment reversed [#${payment.receiptNumber}]`,
      [
        `Your bank took back your payment of ${usd(payment.amountCents)} from ${day(payment.at)}. We removed the credits it had bought from your balance.`,
        'What you used is still owed. Add credits to settle a negative balance, or reply to this email if the dispute was a mistake.',
        { button: 'Open billing', url: billingUrl(provider) }
      ],
      { important: true }
    );
    notifyBilling(provider, 'Payment reversed', `${usd(payment.amountCents)} was taken back by your bank.`);
  },
  autoPayFailed(provider: CloudProvider, amountCents: Cents, reason: string): void {
    send(
      SENDERS[provider],
      'Auto-pay failed',
      [
        `We tried to add ${usd(amountCents)} to your account and the payment did not go through: ${reason}`,
        'Auto-pay has been turned off. Your resources keep running until your balance reaches zero.',
        { button: 'Update payment method', url: billingUrl(provider) }
      ],
      { important: true }
    );
    notifyBilling(provider, 'Auto-pay failed', reason);
  },
  lowBalance(provider: CloudProvider, balance: number, rate: number, emptyAt: Ms): void {
    send(
      SENDERS[provider],
      `Your ${SENDERS[provider].name} balance is running low`,
      [
        `You have ${usd(Math.floor(balance))} left. At your current spend of ${usd(Math.round(rate))} per hour your account will be out of credits around ${when(emptyAt)}.`,
        POLICY[provider].atZero === 'stop'
          ? `When the balance reaches zero your ${POLICY[provider].noun}s are stopped. Add credits or turn on auto-pay to keep them running.`
          : 'When the balance reaches zero all your instances are terminated, stopped ones included, and their disks are lost. Add credits or turn on auto top-up to keep them.',
        { button: 'Add credits', url: billingUrl(provider) }
      ],
      { important: true }
    );
    notifyBilling(
      provider,
      'Low balance',
      `${usd(Math.floor(balance))} left, about ${span((balance / rate) * 3_600_000)} at your current spend.`
    );
  },
  outOfCredits(provider: CloudProvider, stopped: string[], deletedAt: Ms): void {
    const { atZero, noun } = POLICY[provider];
    const verb = atZero === 'stop' ? 'stopped' : 'terminated';
    const list = stopped.length
      ? `We ${verb} ${stopped.length === 1 ? `your ${noun} ${stopped[0]}` : `${stopped.length} ${noun}s: ${names(stopped)}`}.`
      : '';
    send(
      SENDERS[provider],
      atZero === 'stop' ? 'Your account is out of credits' : 'Your instances have been terminated',
      [
        `Your balance reached zero at ${when(simNow())}. ${list}`.trim(),
        atZero === 'stop'
          ? `${provider === 'vast' ? 'The disks of your instances are' : 'Data on volumes is'} kept until ${day(deletedAt)}. Storage is still billed in the meantime. After that date they are deleted and cannot be restored.`
          : 'Their disks were deleted with them and cannot be restored.',
        { button: 'Add credits', url: billingUrl(provider) }
      ],
      { important: true }
    );
    notifyBilling(
      provider,
      'Out of credits',
      list || `Add credits to keep your ${provider === 'vast' ? 'instances' : 'volumes'}.`
    );
  },
  deletionWarning(provider: CloudProvider, at: Ms): void {
    send(
      SENDERS[provider],
      `Final notice: your ${provider === 'vast' ? 'instances' : 'volumes'} will be deleted on ${day(at)}`,
      [
        `Your account still has no credits. All stopped ${POLICY[provider].noun}s${provider === 'vast' ? '' : ' and volumes'} will be terminated on ${when(at)}.`,
        { button: 'Add credits', url: billingUrl(provider) }
      ],
      { important: true }
    );
  },
  volumesDeleted(provider: CloudProvider, deleted: string[]): void {
    send(SENDERS[provider], 'Your resources have been terminated', [
      `Because your account has been without credits for seven days, we terminated ${names(deleted)}. The data on them has been deleted.`
    ]);
  },
  vmVolumesKept(volumes: string[], deletedAt: Ms): void {
    send(
      SPHERON,
      `Your volumes will be deleted ${when(deletedAt)}`,
      [
        `Your balance is at or below $0. We keep ${names(volumes)} until ${when(deletedAt)} and keep billing storage in the meantime.`,
        'Add credits before then to keep them. Deleted data cannot be recovered.',
        { button: 'Add credits', url: billingUrl('spheron') }
      ],
      { important: true }
    );
  },
  vmVolumesDeleted(volumes: string[]): void {
    send(SPHERON, 'Your volumes were deleted', [
      `Your balance stayed at or below $0 for a day, so we deleted ${names(volumes)}. The data cannot be recovered.`
    ]);
  },
  timerWarning(machine: Machine, action: 'stop' | 'terminate', at: Ms): void {
    const verb = action === 'stop' ? 'stop' : 'be terminated';
    send(
      SPHERON,
      `${machine.name} will ${verb} in 10 minutes`,
      [
        `A timer you set on ${machine.name} acts at ${when(at)}.`,
        action === 'stop'
          ? 'The GPU is released and billing drops to the stopped rate. The disk is kept.'
          : 'The instance and its disk are deleted and billing stops. This cannot be undone.',
        { button: 'Change the timer', url: `https://app.spheron.ai/instances/${machine.id}` }
      ],
      { important: true }
    );
    notify({
      appId: 'spheron',
      title: `${machine.name} will ${verb} in 10 minutes`,
      body: 'A timer you set is about to act. Open the instance to change it.',
      path: `/instances/${machine.id}`,
      group: 'spheron:timers',
      at: simNow()
    });
  },
  priceStop(machine: Machine, priceCents: number, maxCents: number): void {
    send(
      SPHERON,
      `${machine.name} was stopped: the spot price rose above your max price`,
      [
        `The live spot price for ${machine.name} went above the max price you set, so we stopped it. Its disk, data and IP address are kept.`,
        [
          ['Your max price', `${usd(Math.round(maxCents))}/hr`],
          ['Spot price', `${usd(Math.round(priceCents))}/hr`],
          ['Cost while stopped', `$${((machine.stoppedHourlyCents ?? 0) / 100).toFixed(4)}/hr`]
        ],
        'Start it again when the price is back within your max, or raise or remove the max price.',
        { button: 'Open the instance', url: `https://app.spheron.ai/instances/${machine.id}` }
      ],
      { important: true }
    );
    notify({
      appId: 'spheron',
      title: `${machine.name} was stopped`,
      body: `The spot price rose to ${usd(Math.round(priceCents))}/hr, above your max price of ${usd(Math.round(maxCents))}/hr.`,
      path: `/instances/${machine.id}`,
      group: 'spheron:timers',
      at: simNow()
    });
  },
  reservation(provider: CloudProvider, subject: string, blocks: Block[], important = false): void {
    send(SENDERS[provider], subject, blocks, { important });
  },
  limitDecided(granted: Cents, full: boolean): void {
    send(RUNPOD, 'Re: Spend limit increase', [
      full
        ? `We have raised your spend limit to ${usd(granted)} per hour.`
        : `We can raise your spend limit to ${usd(granted)} per hour for now. We review it again as your account builds payment history.`,
      'The change is active right away.'
    ]);
  },
  interrupted(provider: CloudProvider, pod: string, gpu: string, gone: boolean): void {
    const { noun } = POLICY[provider];
    send(SENDERS[provider], `Your spot ${noun} ${pod} was interrupted`, [
      `The ${gpu} capacity your spot ${noun} was using has been reclaimed. ${gone ? 'The instance was terminated and its disk is gone.' : 'It received SIGTERM and was stopped five seconds later.'}`,
      gone
        ? 'Deploy a dedicated instance for work that must not be interrupted, and keep checkpoints somewhere else.'
        : `Your volume is intact. Start the ${noun} again when capacity is available, or deploy it on demand.`,
      { button: `View ${noun}s`, url: machinesUrl(provider) }
    ]);
  },
  outbid(name: string, gpu: string, bidCents: number, rivalCents: number): void {
    send(SENDERS.vast, `Your interruptible instance ${name} was outbid`, [
      `Another customer pays ${usd(rivalCents)} per hour for the ${gpu} your instance was using. Your bid is ${usd(Math.round(bidCents))} per hour, so the instance was stopped.`,
      'Its disk stays on the host and is billed. The instance resumes by itself when your bid is the highest again, or as soon as you raise it.',
      { button: 'View instances', url: machinesUrl('vast') }
    ]);
  },
  maintenanceNotice(
    provider: CloudProvider,
    pod: string,
    region: string,
    startsAt: Ms,
    endsAt: Ms,
    note: string
  ): void {
    send(SENDERS[provider], `Scheduled maintenance for ${pod}`, [
      `The machine hosting your ${POLICY[provider].noun} ${pod} in ${region} is scheduled for maintenance. ${note}`,
      [
        ['Starts', when(startsAt)],
        ['Expected end', when(endsAt)],
        ['Impact', 'It is unavailable during the window. Data on its disk is kept.']
      ],
      'To avoid downtime, move your workload before the window starts. You are not billed for GPU time during maintenance.'
    ]);
  },
  incident(
    provider: CloudProvider,
    hazard: Hazard,
    pods: string[],
    region: string,
    ended: boolean,
    creditCents = 0
  ): void {
    send(
      SENDERS[provider],
      `${ended ? '[Resolved]' : '[Investigating]'} ${hazard.title} - ${region}`,
      ended
        ? [
            `The incident affecting ${names(pods)} in ${region} is resolved. Machines are back online and have been restarted.`,
            [
              ['Started', when(hazard.startsAt)],
              ['Resolved', when(hazard.endsAt ?? simNow())],
              ['Duration', span((hazard.endsAt ?? simNow()) - hazard.startsAt)],
              ['Cause', hazard.detail]
            ],
            ...(creditCents > 0
              ? [
                  `GPU time was not billed during the outage. We also added a service credit of ${usd(creditCents)} to your account.`
                ]
              : ['GPU time was not billed during the outage.'])
          ]
        : [
            `We are investigating an incident in ${region} that affects ${pods.length === 1 ? `your ${POLICY[provider].noun}` : `your ${POLICY[provider].noun}s`} ${names(pods)}.`,
            hazard.detail,
            'GPU time is not billed while a machine is unreachable. We will email you when it is resolved.'
          ],
      { important: !ended }
    );
  },
  dataLoss(provider: CloudProvider, pod: string, region: string): void {
    send(
      SENDERS[provider],
      `Data on ${pod} could not be recovered`,
      [
        `The storage of the machine hosting ${pod} in ${region} was damaged in the incident and its volume could not be recovered.`,
        `We are sorry. ${provider === 'runpod' ? 'Pod volumes live on a single host; network volumes are replicated and are the safer place for checkpoints.' : 'The disk of an instance lives on a single host. Keep a copy of important checkpoints somewhere else.'}`
      ],
      { important: true }
    );
  },

  /* own data centre */
  site(operator: string, subject: string, blocks: Block[], important = false): void {
    const slug = operator
      .toLowerCase()
      .replace(/[^a-z0-9]+/g, '')
      .slice(0, 24);
    send(
      { name: operator, email: `noc@${slug || 'facilities'}.example`, color: '#1f2937' },
      subject,
      blocks,
      { important }
    );
  },
  bill(operator: string, site: string, bill: SiteBill, note: string): void {
    this.site(operator, `Invoice ${bill.id.slice(-8).toUpperCase()} for ${site}: ${usd(bill.totalCents)}`, [
      note,
      [
        ...bill.lines.map((l): [string, string] => [l.label, usd(l.amountCents)]),
        ['Total', usd(bill.totalCents)]
      ]
    ]);
  },
  quote(quote: HardwareQuote): void {
    const company = currentCompany();
    send(
      { name: `${quote.vendor} Sales`, email: 'quotes@computedistribution.example', color: '#1f2937' },
      `Quote ${quote.number}${company ? ` for ${company.legalName}` : ''}`,
      [
        'Thank you for your request. Here is our quote:',
        [
          ...quote.lines.map((l): [string, string] => [`${l.quantity} x ${l.name}`, usd(l.amountCents)]),
          ['Freight and handling', usd(quote.shippingCents)],
          ['Tax', usd(quote.taxCents)],
          ['Total', usd(quote.totalCents)]
        ],
        ...(quote.duty ? [`Government acts already in these prices: ${quote.duty}.`] : []),
        `Lead time ${quote.leadDays} days after receipt of order. ${quote.depositShare < 1 ? `Terms: ${Math.round(quote.depositShare * 100)}% with order, balance before shipment.` : 'Terms: prepaid.'} Valid until ${day(quote.validUntil)}.`
      ]
    );
  },
  order(order: HardwareOrder, subject: string, blocks: Block[], important = false): void {
    send(
      { name: `${order.vendor} Orders`, email: 'orders@computedistribution.example', color: '#1f2937' },
      subject,
      blocks,
      { important }
    );
  }
};
export type { Block };
