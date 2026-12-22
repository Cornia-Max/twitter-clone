import { addressLine } from '../engine/address';
import { bus } from '@/kernel/bus';
import { clock, DAY, HOUR } from '@/kernel/clock';
import { newId } from '@/kernel/ids';
import { chaos, rng } from '@/kernel/rng';
import { cancelTask, onTask, schedule } from '@/kernel/scheduler';
import { tryService } from '@/kernel/services';
import { companies, saveCompany } from '@/world/company';
import { deliverEmail, greeting, notify } from '@/world/comms';
import { publishHeadline } from '@/world/headlines';
import { record } from '@/world/journal';
import { charge, subscribe, usd } from '@/world/money';
import { orgActor } from '@/world/orgs';
import { getPlayer, playerName } from '@/world/player';
import { bylaws, certificate, einLetter, electionForm, filedCertificate, stockAgreement } from './documents';
import { baseFee, decisionAt, speedFee } from './fees';
import { applyFiling, decide, electionDue, resubmit } from './lifecycle';
import { shortName } from './names';
import { AGENTS, namesake, takenBy } from './register';
import { mailFounded, tellOnline } from './online-mail';
import { registry } from './state';
import { scheduleTaxes, unpaidTaxes } from './taxes';
import type { Cents, Id, Ms } from '@/contracts/common';
import type { Company } from '@/contracts/company';
import type { PaySource } from '@/contracts/money';
import type { AtlasDraft, Filing } from './state';
import type { FilingKind, Speed } from './fees';

declare module '@/kernel/scheduler' {
  interface TaskMap {
    'stripe.filing': { filingId: Id };
    'stripe.ein': { companyId: Id };
    'stripe.election': { companyId: Id };
  }
}
declare module '@/kernel/bus' {
  interface WorldEvents {
    'stripe.filed': Filing;
  }
}

const ATLAS = { name: 'Stripe Atlas', email: 'atlas@stripe.com' };
const STATE = { name: 'Delaware Division of Corporations', email: 'dosdoc_web@delaware.gov' };
export const ATLAS_FEE: Cents = 50_000;
export const AGENT_YEARLY: Cents = 10_000;
export const PAR_CENTS = 0.001;

type Outcome = { ok: true; filing: Filing } | { ok: false; message: string };

export function newFiling(
  input: Pick<Filing, 'kind' | 'via' | 'companyId' | 'name' | 'type' | 'speed' | 'costCents'>
): Filing {
  const id = newId('fil');
  const at = clock.now();
  const filing: Filing = {
    ...input,
    id,
    submittedAt: at,
    decidesAt: decisionAt(at, input.speed, id),
    status: 'pending',
    number: `${new Date(at).getFullYear()}${rng(id).int(1000000, 9999999)}`
  };
  registry.set((s) => void (s.filings[id] = filing));
  schedule('stripe.filing', { filingId: id }, { at: filing.decidesAt, key: `stripe.filing:${id}` });
  bus.emit('stripe.filed', filing);
  return filing;
}

const mail = (
  filing: Pick<Filing, 'via'>,
  subject: string,
  lines: string[],
  at?: Ms,
  attachments?: Parameters<typeof deliverEmail>[0]['attachments']
): void => {
  const atlas = filing.via === 'atlas';
  deliverEmail({
    from: atlas ? ATLAS : STATE,
    subject,
    text: [
      atlas ? greeting() : 'To whom it may concern,',
      '',
      ...lines,
      '',
      atlas
        ? '- The Stripe Atlas team'
        : 'Division of Corporations\n401 Federal Street, Suite 4, Dover, DE 19901'
    ].join('\n'),
    category: 'updates',
    important: true,
    brand: atlas ? 'stripe' : undefined,
    attachments,
    at
  });
};

/* ---------------------------------------------------- formation --------------------------------------------------- */

const AUTHORIZED = 10_000_000;

export function fileWithAtlas(draft: AtlasDraft, source: PaySource): Outcome {
  const type: Company['type'] = draft.structure === 'llc' ? 'LLC' : 'C Corporation';
  const paid = charge({
    source,
    amountCents: ATLAS_FEE,
    merchant: 'STRIPE ATLAS',
    memo: `Incorporation of ${draft.legalName}`,
    category: 'legal',
    ref: 'stripe:atlas'
  });
  if (!paid.ok) return { ok: false, message: paid.message };
  const at = clock.now();
  const pool = type === 'C Corporation' ? Math.round((AUTHORIZED * draft.poolPercent) / 100) : 0;
  // Startups issue eight of their ten million authorized shares to founders.
  const founders = type === 'C Corporation' ? Math.min(8_000_000, AUTHORIZED - pool) : AUTHORIZED;
  const company: Company = {
    id: newId('co'),
    name: shortName(draft.legalName),
    legalName: draft.legalName.trim(),
    type,
    state: 'Delaware',
    status: 'filing',
    sector: draft.industry,
    description: draft.description.trim(),
    domain: draft.website.replace(/^https?:\/\//, '').replace(/\/.*$/, '') || undefined,
    address: addressLine({ ...draft, country: draft.country ?? 'US' }),
    filedAt: at,
    sharesAuthorized: AUTHORIZED,
    holders: [
      ...draft.founders.map((f) => ({
        name: f.name,
        shares: Math.round((founders * f.percent) / 100),
        class: 'common' as const,
        investedCents: Math.max(1, Math.round((founders * f.percent * PAR_CENTS) / 100))
      })),
      ...(pool ? [{ name: 'Equity incentive plan', shares: pool, class: 'option' as const }] : [])
    ]
  };
  const person = (id: Id): string => draft.founders.find((f) => f.id === id)?.name ?? draft.founders[0].name;
  registry.set((s) => {
    s.draft = null;
    s.papers[company.id] = {
      companyId: company.id,
      via: 'atlas',
      registeredAgent: AGENTS[0].name,
      parCents: PAR_CENTS,
      signedAt: at,
      election: type === 'C Corporation' && draft.files83b ? { dueAt: 0 } : undefined,
      officers: [
        `President and CEO: ${person(draft.officers.president)}`,
        `Secretary: ${person(draft.officers.secretary)}`,
        `Treasurer: ${person(draft.officers.treasurer)}`,
        `Directors: ${draft.founders
          .filter((f) => f.director)
          .map((f) => f.name)
          .join(', ')}`
      ]
    };
  });
  saveCompany(company, 'filed');
  const filing = newFiling({
    kind: 'formation',
    via: 'atlas',
    companyId: company.id,
    name: company.legalName,
    type,
    speed: 'day',
    costCents: ATLAS_FEE
  });
  subscribeAgent(company, source, at + 365 * DAY, AGENT_YEARLY, AGENTS[0].name);
  mail(filing, `We're incorporating ${company.legalName}`, [
    `Your documents are signed and your ${usd(ATLAS_FEE)} payment was received. We are filing ${company.legalName} with the State of Delaware now.`,
    '',
    'What happens next:',
    '1. Delaware reviews the filing, usually within one business day.',
    '2. Once approved, you receive your certificate of incorporation, and we request an EIN from the IRS.',
    ...(type === 'C Corporation'
      ? ['3. Founders receive their stock, and 83(b) elections are filed within 30 days.']
      : []),
    '',
    'Follow the progress at https://dashboard.stripe.com/atlas'
  ]);
  return { ok: true, filing };
}

export interface StateFiling {
  name: string;
  type: Company['type'];
  description: string;
  sector: string;
  address: string;
  agent: string;
  speed: Speed;
  shares: number;
}

/** Straight to the state, without help. */
export function fileWithState(input: StateFiling, source: PaySource): Outcome {
  const sole = input.type === 'Sole Proprietorship';
  const kind: FilingKind = sole ? 'trade_name' : 'formation';
  const costCents = baseFee(kind, input.type) + (sole ? 0 : speedFee(input.speed, kind));
  const paid = charge({
    source,
    amountCents: costCents,
    merchant: sole ? 'DELAWARE ONE STOP' : 'DE DIVISION OF CORPORATIONS',
    memo: `${sole ? 'Business license' : 'Filing'}: ${input.name}`,
    category: 'legal',
    ref: 'delaware:filing'
  });
  if (!paid.ok) return { ok: false, message: paid.message };
  const at = clock.now();
  const company: Company = {
    id: newId('co'),
    name: shortName(input.name),
    legalName: input.name.trim(),
    type: input.type,
    state: 'Delaware',
    status: 'filing',
    sector: input.sector,
    description: input.description.trim(),
    address: input.address,
    filedAt: at,
    sharesAuthorized: sole || input.type === 'LLC' ? 100 : input.shares,
    holders: [
      { name: playerName(), shares: sole || input.type === 'LLC' ? 100 : input.shares, class: 'common' }
    ]
  };
  registry.set(
    (s) =>
      void (s.papers[company.id] = {
        companyId: company.id,
        via: 'state',
        registeredAgent: input.agent,
        parCents: PAR_CENTS,
        signedAt: at
      })
  );
  saveCompany(company, 'filed');
  const filing = newFiling({
    kind,
    via: 'state',
    companyId: company.id,
    name: company.legalName,
    type: input.type,
    speed: sole ? 'day' : input.speed,
    costCents
  });
  const agent = AGENTS.find((a) => a.name === input.agent);
  if (!sole && agent) subscribeAgent(company, source, at + 365 * DAY, agent.yearly, agent.name, true);
  mail(filing, `Submission ${filing.number} received`, [
    `Your submission for ${company.legalName} was received. Amount charged: ${usd(costCents)}.`,
    '',
    `Submission number: ${filing.number}`,
    'You will be notified by email when the document has been reviewed.'
  ]);
  return { ok: true, filing };
}

export function subscribeAgent(
  company: Company,
  source: PaySource,
  nextAt: Ms,
  amountCents: Cents,
  agent: string,
  payNow = false
): void {
  subscribe({
    merchant: agent.toUpperCase().slice(0, 30),
    plan: `Registered agent for ${company.legalName}`,
    amountCents,
    interval: 'year',
    source,
    category: 'legal',
    ref: `agent:${company.id}`,
    ...(payNow ? {} : { trialUntil: nextAt })
  });
}

/* ------------------------------------------------- later filings -------------------------------------------------- */

export function filingCost(
  kind: 'amendment' | 'dissolution',
  company: Company,
  speed: Speed | 'online'
): Cents {
  return (
    baseFee(kind, company.type) +
    speedFee(speed, kind) +
    (kind === 'dissolution' ? unpaidTaxes(company.id).reduce((sum, t) => sum + t.totalCents, 0) : 0)
  );
}

/** Who writes about a filing made at the state's own counter or with Atlas. */
const counter = (via: Filing['via'] | undefined): Filing['via'] => (via === 'atlas' ? 'atlas' : 'state');

export function fileChange(
  kind: 'amendment' | 'dissolution',
  companyId: Id,
  speed: Speed | 'online',
  source: PaySource,
  name?: string
): Outcome {
  const company = companies.get().items[companyId];
  if (!company || (company.status !== 'active' && company.status !== 'delinquent'))
    return { ok: false, message: 'Only an active entity can file this document.' };
  const pending = Object.values(registry.get().filings).some(
    (f) => f.companyId === companyId && f.status === 'pending'
  );
  if (pending) return { ok: false, message: 'Another filing for this entity is still being processed.' };
  const costCents = filingCost(kind, company, speed);
  const paid = charge({
    source,
    amountCents: costCents,
    merchant: 'DE DIVISION OF CORPORATIONS',
    memo: `${kind === 'amendment' ? 'Certificate of amendment' : 'Dissolution'}: ${company.legalName}`,
    category: 'legal',
    ref: `delaware:${companyId}`
  });
  if (!paid.ok) return { ok: false, message: paid.message };
  if (kind === 'dissolution')
    registry.set((s) => {
      for (const { tax, totalCents } of unpaidTaxes(companyId))
        Object.assign(s.taxes[tax.id], { status: 'paid', paidAt: clock.now(), paidCents: totalCents });
    });
  const filing = newFiling({
    kind,
    via: speed === 'online' ? 'company' : counter(registry.get().papers[companyId]?.via),
    companyId,
    name: name?.trim() || company.legalName,
    type: company.type,
    speed,
    costCents
  });
  return { ok: true, filing };
}

/** Same submission, corrected name. Free, except for expedited service. */
export function correctFiling(filingId: Id, name: string, source?: PaySource): Outcome {
  const filing = registry.get().filings[filingId];
  if (filing?.status !== 'rejected') return { ok: false, message: 'This filing cannot be corrected.' };
  const again = filing.via === 'state' ? speedFee(filing.speed, filing.kind) : 0;
  if (again) {
    if (!source) return { ok: false, message: 'Choose how to pay for expedited service.' };
    const paid = charge({
      source,
      amountCents: again,
      merchant: 'DE DIVISION OF CORPORATIONS',
      memo: 'Expedited service',
      category: 'legal'
    });
    if (!paid.ok) return { ok: false, message: paid.message };
  }
  const next = { ...resubmit(filing, name.trim(), clock.now()), costCents: filing.costCents + again };
  registry.set((s) => void (s.filings[filingId] = next));
  const company = companies.get().items[filing.companyId];
  if (company && filing.kind === 'formation')
    saveCompany({ ...company, legalName: next.name, name: shortName(next.name) }, 'updated');
  schedule('stripe.filing', { filingId }, { at: next.decidesAt, key: `stripe.filing:${filingId}` });
  return { ok: true, filing: next };
}

/* ---------------------------------------------------- decisions --------------------------------------------------- */

const TITLES: Record<FilingKind, string> = {
  formation: 'Certificate of Incorporation',
  amendment: 'Certificate of Amendment',
  dissolution: 'Certificate of Dissolution',
  trade_name: 'Business License'
};

const nextFileNumber = (seed: string): string => String(rng(`file:${seed}`).int(10_400_000, 10_999_999));

async function settleFiling(filingId: Id, at: Ms): Promise<void> {
  const filing = registry.get().filings[filingId];
  const company = filing && companies.get().items[filing.companyId];
  if (filing?.status !== 'pending' || !company) return;
  const taken =
    filing.kind === 'dissolution' || filing.kind === 'trade_name' || filing.speed === 'online'
      ? // Online the name was asked for a moment before it was paid.
        null
      : await takenBy(filing.name, company.id);
  if (registry.get().filings[filingId]?.status !== 'pending') return;
  const decision = decide(filing, taken?.name);
  registry.set(
    (s) =>
      void Object.assign(s.filings[filingId], {
        status: decision.approved ? 'approved' : 'rejected',
        reason: decision.reason,
        decidedAt: at
      })
  );
  const done = registry.get().filings[filingId];
  const link =
    filing.via === 'atlas'
      ? 'https://dashboard.stripe.com/atlas'
      : `https://corp.delaware.gov/filings/${filingId}`;
  if (!decision.approved) {
    notifyAtlas(done, 'Filing rejected', `Delaware did not accept ${filing.name}`, at);
    return mail(
      done,
      `Action required: ${filing.name} was not accepted`,
      [
        `The Division of Corporations rejected the filing for ${filing.name}.`,
        '',
        `Reason: ${decision.reason}`,
        '',
        `Correct the name and submit it again: ${link}`
      ],
      at
    );
  }
  const approved = applyFiling(company, done, at, nextFileNumber(company.id));
  // The IRS answers online applications at once, so this company is born with its number.
  const after =
    filing.via === 'company' && filing.kind === 'formation' && !approved.ein
      ? { ...approved, ein: newEin(company.id) }
      : approved;
  saveCompany(
    after,
    filing.kind === 'dissolution' ? 'dissolved' : filing.kind === 'amendment' ? 'updated' : 'incorporated'
  );
  if (filing.kind === 'formation' || filing.kind === 'trade_name') return formed(after, done, at);
  if (filing.via === 'company') tellOnline(done, TITLES[filing.kind], `${after.legalName}: approved`);
  notifyAtlas(done, TITLES[filing.kind], `${after.legalName}: approved`, at);
  const text =
    filing.kind === 'amendment'
      ? `The name of the entity formerly known as ${company.legalName} is changed to ${after.legalName}.`
      : `${company.legalName} is dissolved. All franchise taxes due were paid.`;
  mail(
    done,
    `${TITLES[filing.kind]} filed: ${after.legalName}`,
    [text, '', 'The certificate is attached.'],
    at,
    [filedCertificate(done, after, TITLES[filing.kind], text)]
  );
  if (filing.kind === 'dissolution') {
    cancelTask(`stripe.tax:${company.id}`);
    cancelTask(`stripe.ein:${company.id}`);
    record({ text: `${playerName()} dissolved ${company.legalName}.`, public: true, weight: 0.4, at });
  }
}

function notifyAtlas(filing: Filing, title: string, body: string, at: Ms): void {
  if (filing.via === 'atlas') notify({ appId: 'stripe', title, body, path: '/atlas', at });
}

function formed(company: Company, filing: Filing, at: Ms): void {
  const papers = registry.get().papers[company.id];
  const atlas = filing.via === 'atlas';
  const corporation = company.type === 'C Corporation' || company.type === 'Public Benefit Corporation';
  if (filing.kind === 'trade_name') {
    mail(
      filing,
      `Business license issued: ${company.legalName}`,
      [
        `Your Delaware business license is active. License number ${company.fileNumber}. It must be renewed by December 31 of each year.`,
        '',
        'A sole proprietorship is not separate from its owner: you are personally liable for its debts.'
      ],
      at,
      [
        filedCertificate(
          filing,
          company,
          'Business License',
          `${company.legalName} is licensed to do business in the State of Delaware.`
        )
      ]
    );
    return;
  }
  if (filing.via === 'company') {
    mailFounded(company, papers, filing, at);
    return announce(company, at);
  }
  notifyAtlas(filing, 'Your company is official', `${company.legalName} was incorporated in Delaware`, at);
  const attachments = [
    certificate(company, papers),
    ...(atlas ? [bylaws(company, papers)] : []),
    ...(atlas && corporation ? [stockAgreement(company)] : [])
  ];
  mail(
    filing,
    `${company.legalName} is now a Delaware ${corporation ? 'corporation' : 'LLC'}`,
    [
      `The State of Delaware approved your filing. ${company.legalName} exists since today, file number ${company.fileNumber}.`,
      '',
      'Attached: ' + attachments.map((a) => a.name).join(', ') + '.',
      '',
      ...(atlas
        ? [
            'We requested your EIN from the IRS. It usually arrives within two business days. You can already open a bank account and accept payments with Stripe.'
          ]
        : ['To get an Employer Identification Number, apply at https://www.irs.gov/ein.']),
      '',
      corporation
        ? `Delaware franchise tax and the annual report are due every March 1.`
        : 'The Delaware annual tax of $400 is due every June 1.'
    ],
    at,
    attachments
  );
  if (atlas)
    schedule(
      'stripe.ein',
      { companyId: company.id },
      { at: at + chaos.float(3, 40) * HOUR, key: `stripe.ein:${company.id}` }
    );
  if (atlas && corporation && papers.election) {
    const dueAt = electionDue(at);
    registry.set((s) => {
      s.papers[company.id].issuedAt = at;
      s.papers[company.id].election = { dueAt };
    });
    tryService('calendar')?.add({
      title: `83(b) election deadline: ${company.legalName}`,
      startsAt: dueAt - 8 * HOUR,
      endsAt: dueAt - 7 * HOUR,
      notes:
        'The IRS must receive the election postmarked within 30 days of the stock purchase. There are no extensions.',
      link: 'https://dashboard.stripe.com/atlas',
      remindBefore: 3 * 24 * 60,
      source: 'invite'
    });
    schedule(
      'stripe.election',
      { companyId: company.id },
      { at: dueAt, key: `stripe.election:${company.id}` }
    );
  }
  announce(company, at);
}

/** The state plans its taxes, and the world can know about it. */
function announce(company: Company, at: Ms): void {
  const corporation = company.type === 'C Corporation' || company.type === 'Public Benefit Corporation';
  scheduleTaxes(company, at);
  publishHeadline({
    title: `${company.legalName} incorporated in Delaware`,
    facts:
      `${company.legalName}, a Delaware ${corporation ? 'corporation' : 'limited liability company'} with file number ${company.fileNumber}, was formed by ${company.holders
        .filter((h) => h.class === 'common')
        .map((h) => h.name)
        .join(', ')}. ${company.description}`.trim(),
    kind: 'incorporation',
    about: 'player',
    importance: 0.02,
    tags: ['company', company.sector].filter(Boolean),
    at
  });
  const owner = namesake(company.legalName);
  if (owner)
    tryService('agency')?.stir({
      actorIds: [orgActor(owner).id],
      about: `A new Delaware company called ${company.legalName} was registered by ${playerName()}: ${company.description} The name contains the trademark of ${owner.name}.`,
      within: 6 * DAY
    });
}

/* ----------------------------------------------------- the IRS ---------------------------------------------------- */

/** Prefixes the IRS assigns to online applications. */
export const newEin = (seed: string): string => {
  const r = rng(`ein:${seed}`);
  return `${r.pick([33, 41, 42, 99])}-${String(r.int(0, 9_999_999)).padStart(7, '0')}`;
};

/** Gives a company its EIN and mails the notice. */
export function assignEin(companyId: Id, at: Ms = clock.now(), via: 'atlas' | 'irs' = 'irs'): string | null {
  const company = companies.get().items[companyId];
  if (!company || company.status === 'dissolved') return null;
  if (company.ein) return company.ein;
  const after = { ...company, ein: newEin(companyId) };
  saveCompany(after, 'updated');
  const attachments = [einLetter(after, at)];
  if (via === 'atlas') {
    notify({
      appId: 'stripe',
      title: 'Your EIN is here',
      body: `${after.legalName}: ${after.ein}`,
      path: '/atlas',
      at
    });
    mail(
      { via },
      `Your EIN for ${after.legalName}`,
      [
        `The IRS assigned ${after.legalName} the Employer Identification Number ${after.ein}.`,
        '',
        'Keep the attached CP 575 notice: banks and Stripe ask for it.'
      ],
      at,
      attachments
    );
  } else
    deliverEmail({
      from: { name: 'Internal Revenue Service', email: 'noreply@irs.gov' },
      subject: `EIN assigned: ${after.legalName}`,
      text: `Your Employer Identification Number (EIN) is ${after.ein}.\n\nLegal name: ${after.legalName}\n\nThe confirmation letter CP 575 is attached. You can use the EIN immediately to open a bank account or file by mail.`,
      category: 'updates',
      important: true,
      attachments,
      at
    });
  return after.ein;
}

/** The founder signs and mails the election. */
export function fileElection(companyId: Id): boolean {
  const election = registry.get().papers[companyId]?.election;
  const company = companies.get().items[companyId];
  const at = clock.now();
  if (!company || !election?.dueAt || election.filedAt || at > election.dueAt) return false;
  registry.set((s) => void (s.papers[companyId].election!.filedAt = at));
  cancelTask(`stripe.election:${companyId}`);
  mail(
    { via: 'atlas' },
    `83(b) election filed for ${playerName()}`,
    [
      'We mailed your 83(b) election to the IRS by certified mail and keep the proof of delivery with your documents.',
      '',
      'You will owe tax on the value of your shares today, not when they vest.'
    ],
    at,
    [electionForm(company, getPlayer() ? playerName() : company.holders[0].name, at)]
  );
  return true;
}

export const startFilings = (): (() => void)[] => [
  onTask('stripe.filing', ({ filingId }, task) => settleFiling(filingId, task.at)),
  onTask('stripe.ein', ({ companyId }, task) => void assignEin(companyId, task.at, 'atlas')),
  onTask('stripe.election', ({ companyId }, task) => {
    const election = registry.get().papers[companyId]?.election;
    const company = companies.get().items[companyId];
    if (!election || election.filedAt || !company) return;
    registry.set((s) => void (s.papers[companyId].election!.missed = true));
    mail(
      { via: 'atlas' },
      `The 83(b) deadline for ${company.legalName} has passed`,
      [
        'No 83(b) election was filed within 30 days of your stock purchase. The IRS grants no extensions.',
        '',
        'Your shares will be taxed as income as they vest, at their value on each vesting date. Talk to a tax advisor about your options.'
      ],
      task.at
    );
    record({
      text: `${playerName()} missed the 83(b) election for the shares of ${company.legalName}.`,
      weight: 0.4,
      at: task.at
    });
  })
];
