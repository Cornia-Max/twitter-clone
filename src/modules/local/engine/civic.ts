import { z } from 'zod';
import { brain, brainAvailable, BrainError } from '@/brain';
import { bus } from '@/kernel/bus';
import { clock, DAY, HOUR } from '@/kernel/clock';
import { newId } from '@/kernel/ids';
import { onTask, pendingTasks, schedule } from '@/kernel/scheduler';
import { tryService } from '@/kernel/services';
import { currentCompany } from '@/world/company';
import { record } from '@/world/journal';
import { charge } from '@/world/money';
import { playerName } from '@/world/player';
import { issue } from './billing';
import { openAccount, providerActor } from './dwelling';
import { currencyOf, perUsd, round, toCents } from './money';
import * as notices from './notices';
import { accountsAt, hall, inOfficeHours, local } from './state';
import type { ChargeResult, PaySource } from '@/contracts/money';
import type { Id, Ms, Unsubscribe } from '@/contracts/common';
import type { Account, LocalBill, Permit } from './state';

declare module '@/kernel/scheduler' {
  interface TaskMap {
    'local.permit': { permitId: Id };
    /** Somebody from the city stands in the stairwell with a meter in hand. */
    'local.inspect': { complaintId: Id };
    /** Registering a business has a price where the player lives. */
    'local.licence': { companyId: Id };
  }
}

/** Servers at home: what they draw, and how loud that is behind the wall. */
/** What stands there on its plate (`watts`), what it takes from the socket right now (`drawn`), and how that sounds next door. */
export function homeLoad(): { watts: number; drawn: number; decibels: number } {
  const center = tryService('datacenter');
  const sites = center?.sites().filter(({ kind }) => kind === 'home') ?? [];
  const nodes = sites.flatMap(({ id }) => center?.nodes(id) ?? []);
  const watts = nodes.reduce(
    (sum, { watts: each, status }) =>
      sum + (['stopped', 'offline', 'terminated'].includes(status) ? 0 : each),
    0
  );
  // One gaming PC under load is about 40 dB in the next room; every doubling adds three.
  const drawn =
    sites.reduce((sum, { id }) => sum + (center?.climate?.(id)?.itKw ?? watts / 1000 / sites.length), 0) *
    1000;
  return { watts, drawn, decibels: drawn > 20 ? Math.max(26, 40 + 10 * Math.log10(drawn / 500)) : 0 };
}

/** What a home may do without asking anybody. */
export const FREE_WATTS = 5000;
export const NIGHT_LIMIT = 45;

export const permitFor = (kind: Permit['kind']): Permit | undefined =>
  local.get().permits.findLast((permit) => permit.kind === kind && permit.status === 'granted');

function councilAccount(kind: 'tax' | 'fine' | 'other', at: Ms): Account | undefined {
  const city = hall();
  const { dwelling } = local.get();
  if (!city || !dwelling) return undefined;
  return (
    accountsAt(city.id).find((account) => account.kind === kind && account.dwellingId === dwelling.id) ??
    openAccount({
      kind,
      providerId: city.id,
      issuer: city.name,
      issuerId: providerActor(city).id,
      day: 1,
      dwellingId: dwelling.id,
      openedAt: at
    })
  );
}

/** A bill from the city: a fee, a tax or a penalty, in dollars of today turned into local money. */
export function levy(
  kind: 'tax' | 'fine' | 'other',
  label: string,
  dollars: number,
  at: Ms,
  days = 30
): LocalBill | undefined {
  const account = councilAccount(kind, at);
  if (!account) return undefined;
  const raw = dollars * perUsd(account.currency);
  const step = raw > 5000 ? 100 : 5;
  const bill = issue({
    account,
    from: at,
    to: at,
    lines: [
      {
        section: kind === 'fine' ? 'Penalty' : kind === 'tax' ? 'Assessment' : 'Services',
        label,
        amount: Math.round(raw / step) * step
      }
    ],
    dueAt: at + days * DAY
  });
  notices.ready(account, bill, at);
  return bill;
}

/* ----------------------------------------------------- complaints ------------------------------------------------- */

export function complain(byId: Id, text: string, at: Ms = clock.now()): void {
  const id = newId('complaint');
  local.set((s) => void s.complaints.push({ id, byId, text, at }));
  if (pendingTasks('local.inspect').length) return;
  schedule('local.inspect', { complaintId: id }, { at: inOfficeHours(at + 4 * DAY) });
}

onTask('local.inspect', ({ complaintId }, { at }) => {
  const complaint = local.get().complaints.find(({ id }) => id === complaintId);
  const city = hall();
  const { dwelling } = local.get();
  if (!complaint || !city || !dwelling) return;
  const { watts, decibels } = homeLoad();
  const findings = [
    ...(watts > FREE_WATTS && !permitFor('power')
      ? [
          {
            label: `Electrical installation of ${(watts / 1000).toFixed(1)} kW without a permit`,
            dollars: 750
          }
        ]
      : []),
    ...(decibels > NIGHT_LIMIT && !permitFor('noise')
      ? [
          {
            label: `Noise at night: ${Math.round(decibels)} dB measured, ${NIGHT_LIMIT} dB allowed`,
            dollars: 350
          }
        ]
      : [])
  ];
  for (const { label, dollars } of findings) {
    const before = local
      .get()
      .bills.filter(
        (bill) => bill.kind === 'fine' && bill.lines[0]?.label.slice(0, 12) === label.slice(0, 12)
      ).length;
    levy('fine', label, dollars * Math.min(8, 2 ** before), at);
  }
  record({
    text: findings.length
      ? `An inspector of ${city.name} visited ${playerName()}'s home after a complaint and imposed a fine: ${findings.map(({ label }) => label).join('; ')}.`
      : `An inspector of ${city.name} visited ${playerName()}'s home after a complaint and found nothing against the rules.`,
    who: [complaint.byId],
    weight: findings.length ? 0.4 : 0.15,
    at
  });
  if (!findings.length)
    tryService('agency')?.stir({
      actorIds: [complaint.byId],
      about:
        "The city looked into your complaint about the player's servers, measured, and found nothing against the rules."
    });
});

/* ------------------------------------------------------- permits -------------------------------------------------- */

const FEE: Record<Permit['kind'], number> = { power: 260, noise: 180, business: 95 };
export const permitFee = (kind: Permit['kind']): { amount: number; currency: string } => {
  const currency = currencyOf(local.get().dwelling?.place.countryCode ?? 'US');
  return { amount: round(FEE[kind] * perUsd(currency), currency), currency };
};

export function applyForPermit(kind: Permit['kind'], about: string, source: PaySource): ChargeResult {
  const city = hall();
  const { amount, currency } = permitFee(kind);
  const at = clock.now();
  const id = newId('permit');
  const result = charge({
    source,
    amountCents: toCents(amount, currency),
    merchant: city?.name ?? 'City hall',
    memo: 'Permit application',
    category: 'fees',
    ref: `permit:${id}`,
    at
  });
  if (!result.ok) return result;
  const decideAt = inOfficeHours(at + 6 * DAY);
  local.set(
    (s) =>
      void s.permits.push({
        id,
        kind,
        about: about.trim().slice(0, 900),
        appliedAt: at,
        decideAt,
        status: 'pending'
      })
  );
  schedule('local.permit', { permitId: id }, { at: decideAt });
  return result;
}

const OFFICER = `You are the officer at a city's permit counter who decides one application under the ordinary rules of such places. Read what the applicant wrote and what the file says. Grant it when the request is complete and safe for the building and bearable for the neighbours; refuse it when it is not, or when what matters is missing from the application. Homes are homes: a connection beyond about 12 kW, or equipment louder than about 50 dB next door, does not belong in a residential building, whatever the applicant promises.
granted: your decision. reason: two or three sober sentences the applicant receives, with the condition or the missing item named.`;

const WHAT: Record<Permit['kind'], string> = {
  power: 'more electrical power at home for equipment',
  noise: 'exception from the noise limits at night',
  business: 'running a business from a residential address'
};
export const permitTitle = (kind: Permit['kind']): string => WHAT[kind];

onTask('local.permit', async ({ permitId }, { at }) => {
  const permit = local.get().permits.find(({ id }) => id === permitId);
  const { dwelling, complaints, premises } = local.get();
  if (permit?.status !== 'pending' || !dwelling) return;
  if (!brainAvailable('react')) return { retryIn: 6 * HOUR };
  const { watts, decibels } = homeLoad();
  try {
    const { granted, reason } = await brain.json({
      task: 'local.permit',
      lane: 'react',
      system: OFFICER,
      prompt: [
        `City: ${dwelling.place.city}, ${dwelling.place.country}`,
        `Request: ${WHAT[permit.kind]}`,
        `Address: ${dwelling.address}, ${dwelling.tenure === 'rent' ? 'rented flat' : 'owned flat'} in a residential building`,
        `On file: equipment there is rated for ${(watts / 1000).toFixed(1)} kW and measures about ${Math.round(decibels)} dB next door; ${complaints.filter((one) => at - one.at < 90 * DAY).length} complaints in the last 90 days; business premises elsewhere: ${premises.length ? premises.map(({ address }) => address).join('; ') : 'none'}`,
        `<application>\n${permit.about}\n</application>`
      ].join('\n'),
      maxTokens: 400,
      schema: z.object({ granted: z.boolean(), reason: z.string() })
    });
    local.set((s) => {
      const mine = s.permits.find(({ id }) => id === permitId);
      if (mine)
        Object.assign(mine, { status: granted ? 'granted' : 'refused', reason: reason.trim(), decideAt: at });
    });
    const account = councilAccount('tax', at);
    if (account)
      notices.write(account, {
        subject: `Your application: ${granted ? 'granted' : 'refused'}`,
        headline: granted ? 'Your permit has been granted' : 'Your application was refused',
        text: [reason.trim()],
        facts: [
          ['Application', permitId.slice(-8).toUpperCase()],
          ['Request', WHAT[permit.kind]],
          ['Address', dwelling.address]
        ],
        important: true,
        at
      });
    return undefined;
  } catch (error) {
    if (error instanceof BrainError) return { retryIn: 6 * HOUR };
    throw error;
  }
});

/* -------------------------------------------------- business at home ---------------------------------------------- */

onTask('local.licence', ({ companyId }, { at }) => {
  const company = currentCompany();
  if (company?.id !== companyId || !local.get().dwelling) return;
  const year = new Date(at).getUTCFullYear();
  levy('tax', `Business registration ${company.name}, ${year}`, 140, at);
  schedule('local.licence', { companyId }, { at: at + 365 * DAY, key: `local:licence:${companyId}` });
});

export const followCompany = (): Unsubscribe =>
  bus.on('company.changed', ({ company, event }) => {
    if (event === 'incorporated')
      schedule(
        'local.licence',
        { companyId: company.id },
        { at: inOfficeHours(clock.now() + 20 * DAY), key: `local:licence:${company.id}` }
      );
  });
