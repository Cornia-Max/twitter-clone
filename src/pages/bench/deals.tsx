import agency from '@/modules/agency/module';
import chrome from '@/modules/chrome/module';
import deals from '@/modules/deals/module';
import google from '@/modules/google/module';
import law from '@/modules/law/module';
import sites from '@/modules/sites/module';
import web from '@/modules/web/module';
import x from '@/modules/x/module';
import { clock, DAY, HOUR } from '@/kernel/clock';
import { finishSigning } from '@/modules/deals/engine/envelopes';
import { saveDraft } from '@/modules/deals/engine/outgoing';
import { Bench } from '@/os/bench';
import { createAccount } from '@/world/accounts';
import { rememberActor } from '@/world/actors';
import { agreements, offerAgreement } from '@/world/agreements';
import { playerEmail } from '@/world/comms';
import { persona } from '@/world/personas';
import { getPlayer } from '@/world/player';

type Duty = Parameters<typeof offerAgreement>[0]['obligations'][number];

const PARTNERSHIP = `# Partnership Agreement

This Partnership Agreement is entered into between **DeepSeek** ("DeepSeek") and the undersigned ("Partner").

## 1. Purpose

The parties want to make open models easier to train and to serve on rented hardware. Partner publishes training recipes and evaluation results. DeepSeek makes them known to the people who use its models and gives Partner access to compute for this work.

## 2. Duties and deadlines

1. **DeepSeek:** Show the Partner's name and a link on the front page of deepseek.com, within 7 days of signature.
2. **DeepSeek:** Give $5,000 in RunPod credits, within 3 days of signature.
3. **Partner:** Publish one post on X about the work with DeepSeek, within 10 days of signature.
4. **Partner:** Send a report with evaluation results, within 30 days of signature, then every month, 3 times in all.

## 3. Use of names

Each party may use the other's name and logo to describe this partnership truthfully. Neither party speaks for the other. Statements that suggest ownership, investment or an exclusive relationship need written consent first.

## 4. Term and notice

This agreement runs for six months from the last signature. Either party may end it with 14 days of notice in writing. What fell due before that remains due.

## 5. Default

If a duty is not done on time, the other party may demand it in writing. After 5 days without a remedy it may end this agreement and claim the agreed damages.

- If Partner breaks this agreement, it pays $2,500 and returns unused credits.
- If DeepSeek breaks this agreement, it pays $5,000.

## 6. Liability

Neither party is liable for lost profits or for indirect damage. This does not apply to intent, to gross negligence, or to a breach of section 7.

## 7. Confidential information

Weights, data sets, prices and plans that are marked as confidential, or that a reasonable person would treat as such, stay confidential for two years after this agreement ends.

## 8. General

This document is the whole agreement between the parties on this subject. Changes need to be signed by both. If one clause is not valid, the others stay in force. The laws of the State of Delaware apply.
`;

const text = (title: string, body: string): string => `# ${title}\n\n${body}`;

async function seed(): Promise<void> {
  const me = getPlayer();
  if (!me || Object.keys(agreements.get().items).length) return;
  const params = new URLSearchParams(location.search);
  if (params.has('out')) return;
  await createAccount({
    service: 'docusign',
    displayName: `${me.firstName} ${me.lastName}`,
    email: playerEmail()?.email
  });
  if (params.has('empty')) return;

  const now = clock.now();
  const name = `${me.firstName} ${me.lastName}`;
  const party = (id: string, title: string, domain: string, reach: number): string =>
    rememberActor({
      ...persona(domain),
      id,
      kind: 'org',
      name: title,
      real: reach > 500_000,
      website: `https://${domain}`,
      handles: { email: domain },
      reach
    }).id;
  const lab = party('org:deepseek.com', 'DeepSeek', 'deepseek.com', 2_000_000);
  const agencyId = party('org:harborlane.example', 'Harbor Lane Studio', 'harborlane.example', 4_000);
  const host = party('org:gridfold.example', 'Gridfold Hosting', 'gridfold.example', 12_000);
  const style = {
    fullName: name,
    initials: `${me.firstName[0]}${me.lastName[0]}`,
    mark: { kind: 'typed' as const, font: 0 }
  };
  const duty = (by: Duty['by'], words: string, days: number, check?: Duty['check']): Duty => ({
    by,
    text: words,
    dueInMs: days * DAY,
    ...(check && { check })
  });

  offerAgreement({
    kind: 'partnership',
    title: 'Partnership Agreement',
    counterpartyId: lab,
    counterpartyName: 'DeepSeek',
    counterpartyEmail: 'partnerships@deepseek.com',
    message: 'As discussed. Please sign before the end of the week so our web team can plan the change.',
    text: PARTNERSHIP,
    obligations: [
      duty('counterparty', "Show the Partner's name and a link on the front page of deepseek.com", 7, {
        kind: 'website',
        host: 'deepseek.com',
        what: 'the name of the partner with a link'
      }),
      duty('counterparty', 'Give $5,000 in RunPod credits', 3, {
        kind: 'credits',
        provider: 'runpod',
        amountCents: 500_000
      }),
      duty('player', 'Publish one post on X about the work with DeepSeek', 10, {
        kind: 'x_post',
        mentions: ['deepseek']
      }),
      {
        ...duty('player', 'Send a report with evaluation results', 30, { kind: 'report' }),
        everyMs: 30 * DAY,
        times: 3
      }
    ],
    valueCents: 500_000,
    penaltyCents: 250_000,
    counterPenaltyCents: 500_000,
    noticeMs: 14 * DAY,
    termMs: 180 * DAY,
    owner: 'deals',
    expiresAt: now + 7 * DAY,
    at: now - 2 * HOUR
  });

  const retainer = offerAgreement({
    kind: 'service',
    title: 'Design Retainer',
    counterpartyId: agencyId,
    counterpartyName: 'Harbor Lane Studio',
    counterpartyEmail: 'mara@harborlane.example',
    text: text(
      'Design Retainer',
      'Harbor Lane Studio designs the website and the pitch deck. The fee is $1,200 a month, three times.'
    ),
    obligations: [
      {
        ...duty('player', 'Pay $1,200 for design work', 5, { kind: 'payment', amountCents: 120_000 }),
        everyMs: 30 * DAY,
        times: 3
      },
      duty('counterparty', 'Deliver the first draft of the website', 1, { kind: 'report' })
    ],
    penaltyCents: 120_000,
    counterPenaltyCents: 80_000,
    noticeMs: 30 * DAY,
    termMs: 90 * DAY,
    owner: 'bench',
    at: now - 3 * DAY
  });
  finishSigning(retainer.id, style);

  offerAgreement({
    kind: 'lease',
    title: 'Colocation Offer, 4 kW',
    counterpartyId: host,
    counterpartyName: 'Gridfold Hosting',
    counterpartyEmail: 'sales@gridfold.example',
    text: text('Colocation Offer', 'Half a rack with 4 kW of power for $640 a month, twelve months.'),
    obligations: [
      {
        ...duty('player', 'Pay $640 for the rack', 2, { kind: 'payment', amountCents: 64_000 }),
        everyMs: 30 * DAY,
        times: 12
      }
    ],
    owner: 'bench',
    expiresAt: now + 2 * DAY,
    at: now - 5 * DAY
  });

  saveDraft({
    name: 'Mutual Non-Disclosure Agreement',
    subject: 'Mutual Non-Disclosure Agreement',
    text: text(
      'Mutual Non-Disclosure Agreement',
      'Both parties keep what they tell each other confidential for two years.'
    )
  });
}

export default function DealsBench(): React.JSX.Element {
  return <Bench modules={[google, chrome, web, x, sites, agency, law, deals]} seed={seed} />;
}
