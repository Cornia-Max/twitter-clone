import { clock, DAY } from '@/kernel/clock';
import { onTask, schedule } from '@/kernel/scheduler';
import { abroad, centsOf, dutiesOf, insideOf, local, recordOf, sheetFor, stagesOf } from '@/world/companies';
import { deliverEmail, notify } from '@/world/comms';
import { companies, saveCompany } from '@/world/company';
import { charge, money, usd } from '@/world/money';
import type { Id, Ms, Unsubscribe } from '@/contracts/common';
import type { Company } from '@/contracts/company';
import type { PaySource } from '@/contracts/money';
import type { Duty, Sheet, Stage } from '@/world/companies';

/** What a country writes when something is due, late, or over. */

const day = (at: Ms): string => new Date(at).toLocaleDateString('en-GB', { dateStyle: 'long' });
const both = (units: number, currency: string): string =>
  units ? `${local(units, currency)} (${usd(centsOf(units, currency))})` : 'nothing';
/** An address like the one of an office. Nobody owns it. */
const mailOf = (name: string, place: string): string =>
  `post@${name
    .toLowerCase()
    .normalize('NFD')
    .replace(/[^a-z0-9]+/g, '-')
    .replace(/^-|-$/g, '')
    .slice(0, 40)}.${place.slice(0, 2).toLowerCase()}`;

/** How offices speak there: the greeting, and the word under it. */
const MANNERS: Record<string, [string, string]> = {
  DE: ['Sehr geehrte Damen und Herren,', 'Mit freundlichen Grüßen'],
  AT: ['Sehr geehrte Damen und Herren,', 'Mit freundlichen Grüßen'],
  CH: ['Sehr geehrte Damen und Herren', 'Freundliche Grüsse'],
  FR: ['Madame, Monsieur,', 'Veuillez agréer, Madame, Monsieur, nos salutations distinguées'],
  ES: ['Estimados señores:', 'Atentamente'],
  MX: ['Estimado contribuyente:', 'Atentamente'],
  AR: ['Estimado contribuyente:', 'Atentamente'],
  CO: ['Estimado contribuyente:', 'Atentamente'],
  DO: ['Estimado contribuyente:', 'Atentamente'],
  BR: ['Prezado contribuinte,', 'Atenciosamente'],
  PT: ['Exmos. Senhores,', 'Com os melhores cumprimentos'],
  IT: ['Spettabile società,', 'Distinti saluti'],
  NL: ['Geachte heer, mevrouw,', 'Hoogachtend'],
  PL: ['Szanowni Państwo,', 'Z poważaniem'],
  SE: ['Hej,', 'Med vänlig hälsning'],
  TR: ['Sayın yetkili,', 'Saygılarımızla']
};

function letter(
  company: Company,
  sheet: Sheet,
  duty: Duty,
  stage: Stage,
  now: Ms
): { subject: string; lines: string[] } {
  const { title, late, personal, ends } = duty.sheet;
  const known = recordOf(company.id);
  const [number, value] =
    duty.sheet.id === 'tax' && known?.taxNumber
      ? [sheet.numbers.tax, known.taxNumber]
      : [sheet.numbers.register, known?.registerNumber ?? ''];
  const head = [`${company.legalName}`, `${number}: ${value}`, `${title}, ${duty.period}`, ''];
  const sum = duty.units.fee + duty.units.tax;
  const money = both(sum + duty.units.late, sheet.currency);
  const end = ends && duty.dueAt + ends * 30.44 * DAY;
  switch (stage) {
    case 'coming':
      return {
        subject: `${title} ${duty.period}: due ${day(duty.dueAt)}`,
        lines: [
          ...head,
          `This is due by ${day(duty.dueAt)}.${sum ? ` To pay with it: ${both(sum, sheet.currency)}.` : ''}`,
          `If it comes later: ${late.text}`
        ]
      };
    case 'late':
      return {
        subject: `${title} ${duty.period} is late`,
        lines: [
          ...head,
          `It was due on ${day(duty.dueAt)} and has not come in. ${late.text}`,
          `Open as of today: ${money}.`,
          'File it now. Every further month makes it dearer, or it goes to the next step.'
        ]
      };
    case 'again':
      return {
        subject: `Second reminder: ${title} ${duty.period}`,
        lines: [
          ...head,
          `Our first letter was not answered. Open as of today: ${money}.`,
          ...(personal ? [`${personal.text}`] : []),
          ...(end ? [`If nothing comes, the company is struck off the register on ${day(end)}.`] : [])
        ]
      };
    case 'last':
      return end
        ? {
            subject: `Notice before striking off: ${company.legalName}`,
            lines: [
              ...head,
              `The company is struck off the register on ${day(end)} unless everything late is filed and paid before: ${money}.`,
              `Then it no longer exists. What is on its accounts falls to the state, and who goes on trading in its name answers for it with their own money.`
            ]
          }
        : {
            subject: `Personal fine: ${title} ${duty.period}`,
            lines: [...head, personal?.text ?? late.text, `Open as of today: ${money}.`]
          };
    case 'ended':
      return {
        subject: `${company.legalName} has been struck off`,
        lines: [
          ...head,
          `On ${day(now)} the company was struck off the register, because this was never filed.`,
          `Its accounts are closed. To bring it back takes a request, everything that is missing, and the fines: ${money}.`
        ]
      };
  }
}

/** Everything that would have been written until this day, and when somebody writes again. */
export function writeLetters(companyId: Id, now: Ms): void {
  const company = companies.get().items[companyId];
  const sheet = company && sheetFor(company);
  if (!sheet || company.status === 'dissolved' || !company.incorporatedAt) return;
  let state = company;
  let soonest = Infinity;
  for (const duty of dutiesOf(company, now)) {
    const stages = stagesOf(duty);
    const sent = recordOf(companyId)?.letters[duty.id] ?? 0;
    const due = stages.filter(({ at }) => at <= now).length;
    if (due > sent) {
      const { stage } = stages[due - 1];
      const { subject, lines } = letter(state, sheet, duty, stage, now);
      const who = duty.sheet.id === 'tax' ? sheet.taxOffice : sheet.register;
      const [hello, bye] = MANNERS[sheet.id] ?? ['Dear Sir or Madam,', 'Yours faithfully'];
      deliverEmail({
        from: { name: who, email: mailOf(who, sheet.id) },
        subject,
        text: [
          hello,
          '',
          ...lines,
          '',
          stage === 'ended'
            ? 'The request is in the Company app, on the page of the company.'
            : 'You can do it in the Company app, under Duties.',
          '',
          bye,
          who,
          insideOf(sheet)
        ].join('\n'),
        category: 'primary',
        important: stage !== 'coming',
        provenance: 'simulated',
        at: Math.min(now, clock.now())
      });
      notify({ appId: 'company', title: who, body: subject, path: `/c/${companyId}` });
      abroad.set((s) => void (s.records[companyId].letters[duty.id] = due));
      if (stage === 'ended') state = strikeOff(state, now);
      else if (now > duty.dueAt && state.status === 'active') state = { ...state, status: 'delinquent' };
    }
    const next = stages.find(({ at }) => at > now);
    if (next) soonest = Math.min(soonest, next.at);
    if (state.status === 'dissolved') break;
  }
  if (state !== company) saveCompany(state, state.status === 'dissolved' ? 'dissolved' : 'updated');
  if (state.status !== 'dissolved' && Number.isFinite(soonest))
    schedule('abroad.letter', { companyId }, { at: soonest, key: `abroad.letter:${companyId}` });
}

function strikeOff(company: Company, at: Ms): Company {
  abroad.set((s) => void (s.records[company.id].struckAt = at));
  money.set((s) => {
    for (const account of Object.values(s.accounts))
      if (
        account.owner === 'business' &&
        account.holder === company.legalName &&
        account.status !== 'closed'
      ) {
        account.status = 'closed';
        account.balanceCents = 0;
      }
  });
  return { ...company, status: 'dissolved' };
}

/** What a struck-off company has to make good before the register takes it back. */
export const owedBy = (company: Company, now: Ms): Duty[] =>
  dutiesOf({ ...company, status: 'delinquent' }, now).filter(({ dueAt }) => dueAt < now);

/** Everything that is missing goes in with the request, and the register takes its time. */
export function bringBack(companyId: Id, source: PaySource): { ok: true } | { ok: false; message: string } {
  const company = companies.get().items[companyId];
  const sheet = company && sheetFor(company);
  const now = clock.now();
  if (!sheet || !recordOf(companyId)?.struckAt) return { ok: false, message: 'This is not open any more.' };
  const owed = owedBy(company, now);
  const paid = charge({
    source,
    amountCents: owed.reduce((sum, { cents }) => sum + cents, 0),
    merchant: sheet.register.toUpperCase().slice(0, 30),
    memo: `Back on the register, ${company.legalName}`,
    category: 'legal',
    ref: `abroad:back:${companyId}`
  });
  if (!paid.ok) return { ok: false, message: paid.message };
  const backAt = now + 21 * DAY;
  abroad.set((s) => {
    const record = s.records[companyId];
    for (const { id, cents } of owed) record.done[id] = { at: now, cents };
    record.backAt = backAt;
  });
  schedule('abroad.back', { companyId }, { at: backAt, key: `abroad.back:${companyId}` });
  return { ok: true };
}

function restored(companyId: Id, at: Ms): void {
  const company = companies.get().items[companyId];
  const sheet = company && sheetFor(company);
  if (!sheet || !recordOf(companyId)?.backAt) return;
  abroad.set((s) => {
    const record = s.records[companyId];
    record.struckAt = record.backAt = undefined;
    // The old accounts are gone for good, so every bank can be asked again.
    record.banks = [];
  });
  saveCompany({ ...company, status: 'active' });
  const [hello, bye] = MANNERS[sheet.id] ?? ['Dear Sir or Madam,', 'Yours faithfully'];
  const subject = `${company.legalName} is back on the register`;
  deliverEmail({
    from: { name: sheet.register, email: mailOf(sheet.register, sheet.id) },
    subject,
    text: [
      hello,
      '',
      company.legalName,
      `${sheet.numbers.register}: ${recordOf(companyId)?.registerNumber ?? ''}`,
      '',
      `The company was put back on the register on ${day(at)}, with the number it had.`,
      'What was on its accounts when they were closed has to be claimed from the state. It needs a new account.',
      '',
      bye,
      sheet.register,
      insideOf(sheet)
    ].join('\n'),
    category: 'primary',
    important: true,
    provenance: 'simulated',
    at
  });
  notify({ appId: 'company', title: sheet.register, body: subject, path: `/c/${companyId}` });
  writeLetters(companyId, clock.now());
}

/** After something was filed: whoever was behind and is not any more is in good standing again. */
export function settled(companyId: Id): void {
  const company = companies.get().items[companyId];
  const now = clock.now();
  if (company?.status === 'delinquent' && !dutiesOf(company, now).some(({ dueAt }) => dueAt < now))
    saveCompany({ ...company, status: 'active' });
  writeLetters(companyId, now);
}

/** What a firm there takes for its name and its address, once a year. Unpaid, it stops. */
function yearlyWays(companyId: Id, at: Ms): void {
  const company = companies.get().items[companyId];
  const record = recordOf(companyId);
  const sheet = company && sheetFor(company);
  if (!sheet || !record || !company.incorporatedAt) return;
  const year = Math.floor((at - company.incorporatedAt) / (365 * DAY));
  for (const want of sheet.wants) {
    const way = want.ways.find(({ id }) => id === record.answers[want.id]?.way);
    const id = `${companyId}:${want.id}:${year}`;
    if (!year || !way?.yearly || !way.fee || record.done[id]) continue;
    const paid = charge({
      source: record.source,
      amountCents: centsOf(way.fee, sheet.currency),
      merchant: `CORPORATE SERVICES ${sheet.id}`,
      memo: `${way.text}, ${company.legalName}`,
      category: 'legal',
      ref: `abroad:${id}`
    });
    if (paid.ok)
      abroad.set(
        (s) => void (s.records[companyId].done[id] = { at, cents: centsOf(way.fee!, sheet.currency) })
      );
    else
      notify({
        appId: 'company',
        title: company.legalName,
        body: `Not paid for this year: ${way.text}. ${paid.message}`,
        path: `/c/${companyId}`
      });
  }
}

export const startDuties = (): Unsubscribe[] => [
  onTask('abroad.letter', ({ companyId }, task) => {
    const at = Math.min(task.at, clock.now());
    yearlyWays(companyId, at);
    writeLetters(companyId, at);
  }),
  onTask('abroad.back', ({ companyId }, task) => restored(companyId, Math.min(task.at, clock.now())))
];
