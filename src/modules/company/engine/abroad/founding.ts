import { clock, DAY } from '@/kernel/clock';
import { newId } from '@/kernel/ids';
import { hash } from '@/kernel/rng';
import { onTask, schedule } from '@/kernel/scheduler';
import { slices } from '@/kernel/slice';
import {
  abroad,
  bareName,
  centsOf,
  DELAWARE,
  formOf,
  insideOf,
  isAmerican,
  local,
  nameIn,
  recordOf,
  sheetFor,
  sheetOf,
  wantsOf
} from '@/world/companies';
import { numberFor, papersOf, seatOf } from '@/world/companies/papers';
import { checkNameIn } from '@/world/companies/register';
import { deliverEmail, greeting, notify } from '@/world/comms';
import { companies, saveCompany } from '@/world/company';
import { charge, money, openAccount, usd } from '@/world/money';
import { getPlayer, playerName } from '@/world/player';
import { writeLetters } from './duties';
import type { Cents, Id, Ms, Unsubscribe } from '@/contracts/common';
import type { Company } from '@/contracts/company';
import type { PaySource } from '@/contracts/money';
import type { Form, Sheet, Want } from '@/world/companies';
import type { Draft, Logo } from '../state';

/** Founding a company anywhere but in Delaware: offices with their real pace, one after the other. */

const lives = (): string => getPlayer()?.home.countryCode.toUpperCase() ?? 'US';
/** Where the player lives, if the rules there are known; Delaware takes founders from everywhere. */
export const homePlace = (): string => (lives() !== 'US' && sheetOf(lives()) ? lives() : DELAWARE);
export const placeOf = (draft: Draft): string => draft.place ?? homePlace();
export const sheetOfDraft = (draft: Draft): Sheet | undefined => {
  const place = placeOf(draft);
  return place === DELAWARE ? undefined : sheetOf(place);
};

/** Whoever types "GmbH" wants one. */
export function formIn(sheet: Sheet, typed: string): Form | undefined {
  const word = typed.trim().toLowerCase();
  return sheet.forms
    .flatMap((form) =>
      [form.ending, ...(form.also ?? [])].map((ending) => ({ form, ending: ending.toLowerCase() }))
    )
    .sort((a, b) => b.ending.length - a.ending.length)
    .find(({ ending }) => word.endsWith(` ${ending}`))?.form;
}

export interface Answered extends Want {
  chosen: Want['ways'][number];
  text: string;
}
/** The questions of that country with what was answered; the first way until somebody says otherwise. */
export const answersOf = (draft: Draft, sheet: Sheet): Answered[] =>
  wantsOf(sheet, { lives: lives(), alone: !draft.second?.name.trim() }).map((want) => {
    const answer = draft.wants?.[want.id];
    const second = want.id === 'second' ? draft.second?.name.trim() : undefined;
    return {
      ...want,
      chosen:
        want.ways.find(({ id }) => id === answer?.way) ??
        (second ? want.ways.find(({ asks }) => asks) : undefined) ??
        // Nobody can be named for somebody else, so a way that needs no name goes first.
        want.ways.find(({ asks }) => !asks) ??
        want.ways[0],
      text: (answer?.text ?? second ?? '').trim()
    };
  });

export const capitalOf = (draft: Draft, form: Form): number =>
  form.capital
    ? Math.max(
        form.capital.least,
        draft.capital ?? (form.capital.least < 1000 && form.capital.paidPart ? 1000 : form.capital.least)
      )
    : 0;

/** What somebody is paid for, on the bill. */
const ROLES: Record<string, string> = {
  director: 'Resident director',
  second: 'Second person',
  secretary: 'Company secretary',
  address: 'Address',
  agent: 'Agent for official mail',
  contact: 'Contact person'
};
export interface Cost {
  label: string;
  units: number;
  cents: Cents;
  note?: string;
}
export function costsOf(draft: Draft, sheet: Sheet): Cost[] {
  const form = formOf(sheet, draft.form);
  const line = (label: string, units: number, note?: string): Cost => ({
    label,
    units,
    cents: centsOf(units, sheet.currency),
    note
  });
  const paidIn = capitalOf(draft, form) * (form.capital?.paidPart ?? 0);
  return [
    ...form.fees.filter(([, units]) => units > 0).map(([label, units, note]) => line(label, units, note)),
    ...answersOf(draft, sheet)
      .filter(({ chosen }) => chosen.fee)
      .map(({ id, ask, chosen }) => {
        const what = ROLES[id === 'second' && ask.includes('secretary') ? 'secretary' : id];
        const every = chosen.yearly && 'Every year';
        return what
          ? line(what, chosen.fee!, [chosen.text, every && 'every year'].filter(Boolean).join(', '))
          : line(chosen.text, chosen.fee!, every || undefined);
      }),
    ...(paidIn >= 1
      ? [line('Capital you pay in', paidIn, 'Stays yours: it goes into the account of the company')]
      : [])
  ];
}
/** With what the chosen ways add before the first office starts. */
export const daysOf = (draft: Draft, sheet: Sheet): number =>
  formOf(sheet, draft.form).steps.reduce((sum, { days }) => sum + days, 0) + waitOf(draft, sheet);
const waitOf = (draft: Draft, sheet: Sheet): number =>
  Math.max(0, ...answersOf(draft, sheet).map(({ chosen }) => chosen.days ?? 0));

/** What a country wants to know before it takes the papers, or null. */
export function missingIn(draft: Draft, sheet: Sheet): string | null {
  const open = answersOf(draft, sheet).find(({ chosen, text }) => chosen.asks && text.length < 3);
  return open ? `Still open: ${open.ask}` : null;
}

export async function fileAbroad(
  draft: Draft,
  sheet: Sheet,
  source: PaySource,
  logo: Logo | null
): Promise<{ ok: true; companyId: Id } | { ok: false; message: string }> {
  const form = formOf(sheet, draft.form);
  const legalName = nameIn(sheet, form, draft.name);
  const missing = missingIn(draft, sheet);
  if (missing) return { ok: false, message: missing };
  const answer = await checkNameIn(sheet, legalName);
  if (answer.state !== 'free')
    return {
      ok: false,
      message: answer.text ?? `${answer.by} is a real company’s name. Choose another one.`
    };
  const costs = costsOf(draft, sheet);
  const capital = capitalOf(draft, form);
  const capitalCents = centsOf(capital * (form.capital?.paidPart ?? 0), sheet.currency);
  const total = costs.reduce((sum, { cents }) => sum + cents, 0);
  const paid = charge({
    source,
    amountCents: total,
    merchant: `COMPANY ${sheet.name.toUpperCase()}`.slice(0, 30),
    memo: `Founding of ${legalName}`,
    category: 'legal',
    ref: `abroad:founding`
  });
  if (!paid.ok) return { ok: false, message: paid.message };

  const at = clock.now();
  const companyId = newId('co');
  const answers = answersOf(draft, sheet);
  const partner =
    draft.second?.name.trim() || answers.find(({ id, chosen }) => id === 'second' && chosen.asks)?.text;
  const all = form.type === 'LLC' ? 100 : Math.max(100, Math.round(capital) || draft.shares);
  // Where the law wants two owners the other one gets a single part, unless more was agreed.
  const theirs = partner
    ? Math.max(1, Math.round((all * (draft.second?.name.trim() ? draft.second.percent : 1)) / 100))
    : 0;
  const signature = draft.signature.trim() || playerName();
  let from = at + waitOf(draft, sheet) * DAY;
  const steps = form.steps.map((step) => ({ ...step, at: (from += Math.max(step.days, 0.002) * DAY) }));
  const own = answers.find(({ id, chosen }) => id === 'address' && chosen.asks)?.text;
  abroad.set((s) => {
    s.records[companyId] = {
      companyId,
      source,
      paid: costs.map(({ label, cents }) => [label, cents]),
      steps,
      answers: Object.fromEntries(
        answers.map(({ id, chosen, text }) => [id, { way: chosen.id, text: chosen.asks ? text : '' }])
      ),
      signature,
      capital: capital || undefined,
      paidIn: capitalCents || undefined,
      banks: [],
      filings: [
        {
          id: newId('filing'),
          kind: 'formation',
          via: 'company',
          name: legalName,
          status: 'pending',
          submittedAt: at,
          decidesAt: steps.find(({ gives }) => gives === 'company')?.at ?? from,
          number: numberFor('filing', sheet.id, companyId),
          costCents: total - capitalCents
        }
      ],
      done: {},
      letters: {},
      parent: draft.parent
    };
  });
  const parent = draft.parent ? companies.get().items[draft.parent] : undefined;
  saveCompany(
    {
      id: companyId,
      name: bareName(sheet, draft.name),
      legalName,
      type: form.type,
      state: sheet.name,
      country: sheet.id,
      form: form.id,
      status: 'filing',
      sector: '',
      description: draft.what.trim(),
      logoUrl: logo?.url,
      address: own || draft.address?.trim() || homeText(),
      filedAt: at,
      sharesAuthorized: all,
      holders: [
        { name: parent?.legalName ?? playerName(), shares: all - theirs, class: 'common' },
        ...(theirs ? [{ name: partner!, shares: theirs, class: 'common' as const }] : [])
      ]
    },
    'filed'
  );
  next(companyId);
  await slices.flushAll().catch(() => undefined);
  return { ok: true, companyId };
}

const homeText = (): string => {
  const home = getPlayer()?.home;
  return home
    ? [home.city, home.region !== home.city && home.region, home.country].filter(Boolean).join(', ')
    : '';
};

function next(companyId: Id): void {
  const step = recordOf(companyId)?.steps.find(({ doneAt }) => !doneAt);
  if (step) schedule('abroad.step', { companyId }, { at: step.at, key: `abroad.step:${companyId}` });
}

export const FROM = { name: 'Company', email: 'papers@company.app' };
const day = (at: Ms): string => new Date(at).toLocaleDateString('en-US', { dateStyle: 'long' });

function stepDone(companyId: Id, at: Ms): void {
  const record = recordOf(companyId);
  const company = companies.get().items[companyId];
  const sheet = company && sheetFor(company);
  const index = record?.steps.findIndex(({ doneAt }) => !doneAt) ?? -1;
  if (!record || !sheet || index < 0 || company.status === 'dissolved') return;
  const step = record.steps[index];
  let after: Company = company;
  const inside = insideOf(sheet);
  if (step.gives === 'account') openCapital(company, sheet);
  if (step.gives === 'company') {
    abroad.set((s) => {
      const mine = s.records[companyId];
      mine.registerNumber = numberFor('register', sheet.id, companyId);
      Object.assign(mine.filings[0], { status: 'approved', decidedAt: at });
    });
    // Without an account of its own before the registration the capital goes into the first one there is.
    if (record.paidIn && !recordOf(companyId)?.capitalAccount) openCapital(company, sheet);
    after = {
      ...company,
      status: 'active',
      incorporatedAt: at,
      fileNumber: recordOf(companyId)!.registerNumber
    };
    after.address = seatOf(after);
  }
  if (step.gives === 'tax') {
    // An EIN has nine digits on every form that asks for it; none has ever begun with 00.
    const number = isAmerican(company)
      ? `00-${String(hash(`tax:${companyId}`) % 10_000_000).padStart(7, '0')}`
      : numberFor('tax', sheet.id, companyId);
    abroad.set((s) => void (s.records[companyId].taxNumber = number));
    // Only companies in America get an EIN. Everybody else is asked for one in vain.
    if (isAmerican(company)) after = { ...company, ein: recordOf(companyId)!.taxNumber };
  }
  abroad.set((s) => {
    const mine = s.records[companyId];
    mine.steps[index].doneAt = at;
    // Who was hurried through one office does not wait for the days it would have taken in the next one.
    let from = at;
    for (const open of mine.steps.slice(index + 1)) open.at = from += Math.max(open.days, 0.002) * DAY;
  });
  if (after !== company) saveCompany(after, step.gives === 'company' ? 'incorporated' : 'updated');
  next(companyId);

  const record2 = recordOf(companyId)!;
  const path = `/c/${companyId}`;
  if (step.gives === 'company') {
    notify({
      appId: 'company',
      title: `${company.legalName} exists`,
      body: `${sheet.numbers.register} ${record2.registerNumber}, registered in ${inside}`,
      path
    });
    writeLetters(companyId, at);
  } else if (step.gives !== 'tax')
    notify({ appId: 'company', title: company.legalName, body: `Done: ${step.text}`, path });
  // The confirmation of the number lies in Files with the others.
  if (step.gives === 'tax')
    schedule('company.settleIn', { companyId }, { in: 0, key: `company.settleIn:${companyId}` });
  // Everything in one letter, once the last office is through.
  if (index === record.steps.length - 1) {
    const total = record2.paid.reduce((sum, [, cents]) => sum + cents, 0);
    deliverEmail({
      from: FROM,
      subject: `${company.legalName} is registered, with all its papers`,
      text: [
        greeting(),
        '',
        `${company.legalName} has existed in ${inside} since ${day(after.incorporatedAt ?? at)}.`,
        '',
        `${sheet.numbers.register}: ${record2.registerNumber}`,
        ...(record2.taxNumber ? [`${sheet.numbers.tax}, for the taxes: ${record2.taxNumber}`] : []),
        ...(record2.capital ? [`Share capital: ${local(record2.capital, sheet.currency)}`] : []),
        `Paid: ${usd(total)}`,
        '',
        `Attached: ${papersOf(after)
          .map(({ title }) =>
            title.startsWith(sheet.numbers.tax) ? title : title.charAt(0).toLowerCase() + title.slice(1)
          )
          .join('; ')}. They are in Files too, and in the app under Legal.`,
        ...(isAmerican(after)
          ? []
          : [
              '',
              `It has no EIN: that is the number of American companies. Who asks for one gets the ${sheet.numbers.tax}.`
            ]),
        '',
        `What is due in ${inside}: ${sheet.duties.map(({ title }) => title.charAt(0).toLowerCase() + title.slice(1)).join(', ')}. The app shows it under Duties, with the date.`,
        '',
        'Company'
      ].join('\n'),
      category: 'primary',
      important: true,
      brand: 'company',
      // Named by its title: Gmail tells by it that this is the same paper as the one in the cabinet.
      attachments: papersOf(after).map(({ title, at: _at, ...paper }) => ({
        ...paper,
        name: `${title.replace(/[\\/:*?"<>|]+/g, ' ')}.pdf`
      })),
      at: Math.min(at, clock.now())
    });
    notify({
      appId: 'company',
      title: `${sheet.numbers.tax} for ${company.name}`,
      body: 'All papers are in your mail and in Files.',
      path
    });
  }
}

/** The capital goes to the bank that takes new companies most easily. */
function openCapital(company: Company, sheet: Sheet): void {
  const record = recordOf(company.id);
  const bank = sheet.banks.find(({ inPerson }) => !inPerson) ?? sheet.banks[0];
  if (!record?.paidIn || record.capitalAccount || !bank) return;
  const account = openAccount({
    kind: 'checking',
    institution: bank.id,
    name: `${bank.name} business account`,
    owner: 'business',
    holder: company.legalName,
    balanceCents: record.paidIn
  });
  abroad.set((s) => {
    const mine = s.records[company.id];
    mine.capitalAccount = account.id;
    mine.banks.push({
      bank: bank.id,
      at: clock.now(),
      dueAt: clock.now(),
      state: 'open',
      accountId: account.id
    });
  });
}

/** An account belongs to whoever stands on it. */
const renameAccounts = (before: string, after: string): void =>
  money.set((s) => {
    for (const account of Object.values(s.accounts))
      if (account.owner === 'business' && account.holder === before) account.holder = after;
  });

function changeDone(companyId: Id, filingId: Id, at: Ms): void {
  const company = companies.get().items[companyId];
  const filing = recordOf(companyId)?.filings.find(({ id }) => id === filingId);
  const sheet = company && sheetFor(company);
  if (!sheet || filing?.status !== 'pending') return;
  abroad.set((s) => {
    Object.assign(
      s.records[companyId].filings.find(({ id }) => id === filingId)!,
      { status: 'approved', decidedAt: at }
    );
  });
  if (filing.kind === 'dissolution') saveCompany({ ...company, status: 'dissolved' }, 'dissolved');
  else {
    renameAccounts(company.legalName, filing.name);
    saveCompany({ ...company, legalName: filing.name, name: bareName(sheet, filing.name) });
  }
  notify({
    appId: 'company',
    title: filing.kind === 'dissolution' ? `${company.legalName} is closed` : `It is ${filing.name} now`,
    body: `${sheet.register} has entered it.`,
    path: `/c/${companyId}`
  });
}

export const startFounding = (): Unsubscribe[] => [
  onTask('abroad.step', ({ companyId }, task) => stepDone(companyId, Math.min(task.at, clock.now()))),
  onTask('abroad.change', ({ companyId, filingId }, task) =>
    changeDone(companyId, filingId, Math.min(task.at, clock.now()))
  )
];
