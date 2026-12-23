import { z } from 'zod';
import { brain, brainAvailable } from '@/brain';
import { oneLine } from '@/brain/quote';
import { clock, DAY, MINUTE } from '@/kernel/clock';
import { onTask, schedule } from '@/kernel/scheduler';
import { abroad, formOf, insideOf, recordOf, sheetFor } from '@/world/companies';
import { officersOf, seatOf } from '@/world/companies/papers';
import { deliverEmail, notify } from '@/world/comms';
import { companies } from '@/world/company';
import { openAccount } from '@/world/money';
import { getPlayer, playerName } from '@/world/player';
import type { Id, Ms, Unsubscribe } from '@/contracts/common';
import type { Company } from '@/contracts/company';
import type { Bank, Sheet } from '@/world/companies';

/** Banks of the country look at who asks, and say no to more people than one thinks. */

const SYSTEM = `You are the person at a bank who decides whether a new company gets a business account. Decide like that bank really does: you know its rules for young companies, for owners abroad, for trades it does not like and for people it has never seen. You are not there to be nice.
- open: whether the account is opened. A clean local company with a local owner and an ordinary trade gets one. An owner who lives in another country and has never been to a branch is turned away by a bank that wants to see people; banks that work online take them when the business can be understood.
- text: what you write to the customer, two to four short sentences, in the voice of that bank. With a yes the papers are checked and the account is open from this moment on: say that, and what the owner has to know about it (first payment, limits at the start, a card by post). Never ask for one more visit or paper after a yes. A no gives the real reason and the one thing that would change it. Never invent a law, a sum or a paper that is not in the brief.
Plain words. No thanks for their interest, no apology.`;
const Answer = z.object({ open: z.boolean(), text: z.string() });

export function askBank(company: Company, bank: Bank): void {
  const now = clock.now();
  const dueAt = now + bank.days * DAY;
  abroad.set((s) => {
    const mine = s.records[company.id];
    mine.banks = [
      ...mine.banks.filter((one) => one.bank !== bank.id),
      { bank: bank.id, at: now, dueAt, state: 'asked' }
    ];
  });
  schedule(
    'abroad.bank',
    { companyId: company.id, bank: bank.id },
    { at: dueAt, key: `abroad.bank:${company.id}:${bank.id}` }
  );
}

async function decide(company: Company, sheet: Sheet, bank: Bank): Promise<{ open: boolean; text: string }> {
  const home = getPlayer()?.home;
  const near = home?.countryCode.toUpperCase() === sheet.id.slice(0, 2);
  const plain = {
    open: near || !bank.inPerson,
    text:
      near || !bank.inPerson
        ? 'The account is open. Money can come in from today.'
        : `We open accounts only for people we have seen in a branch. Come to ${insideOf(sheet)} with your passport and ask again.`
  };
  if (!brainAvailable('react')) return plain;
  const record = recordOf(company.id)!;
  try {
    return await brain.json({
      task: 'company.bank',
      lane: 'react',
      system: SYSTEM,
      schema: Answer,
      prompt: `<bank>\n${bank.name}, ${sheet.name}. Known about it: ${bank.text}${bank.inPerson ? ' It wants to see owners in person.' : ''}\n</bank>
<company>
${company.legalName}, ${formOf(sheet, company.form).long}, registered in ${insideOf(sheet)} ${Math.max(0, Math.round((clock.now() - (company.incorporatedAt ?? clock.now())) / DAY))} days ago.
What it does, in its own words: ${oneLine(company.description) || 'nothing said'}
Address: ${oneLine(seatOf(company))}
Offices: ${officersOf(company)
        .map(([name, title]) => `${oneLine(name)} (${title})`)
        .join(', ')}
Register and tax number: ${record.taxNumber ? 'both there' : 'no tax number yet'}
Behind with filings: ${company.status === 'delinquent' ? 'yes' : 'no'}
</company>
<owner>
${oneLine(playerName())}, lives in ${home?.city}, ${home?.country}. ${near ? 'Lives in the country and can come to a branch.' : 'Lives abroad and has not been to a branch.'}
</owner>`
    });
  } catch {
    return plain;
  }
}

async function answered(companyId: Id, bankId: string, at: Ms): Promise<void> {
  const company = companies.get().items[companyId];
  const sheet = company && sheetFor(company);
  const bank = sheet?.banks.find(({ id }) => id === bankId);
  const asked = recordOf(companyId)?.banks.find((one) => one.bank === bankId);
  if (!sheet || !bank || asked?.state !== 'asked') return;
  const { open, text } = await decide(company, sheet, bank);
  const account = open
    ? openAccount({
        kind: 'checking',
        institution: bank.id,
        name: `${bank.name} business account`,
        owner: 'business',
        holder: company.legalName
      })
    : undefined;
  abroad.set((s) => {
    const mine = s.records[companyId].banks.find((one) => one.bank === bankId);
    if (mine) Object.assign(mine, { state: open ? 'open' : 'no', text, accountId: account?.id });
  });
  const title = open ? `${bank.name}: the account is open` : `${bank.name} said no`;
  notify({ appId: 'company', title, body: text, path: `/c/${companyId}` });
  deliverEmail({
    from: { name: bank.name, email: `business@${bank.id}.${sheet.id.slice(0, 2).toLowerCase()}` },
    subject: open
      ? `Your business account for ${company.legalName}`
      : `Your application for ${company.legalName}`,
    text: [
      `${playerName()},`,
      '',
      text,
      ...(account
        ? ['', `Account number: ending in ${account.number.slice(-4)}`, `Currency: ${sheet.currency}`]
        : []),
      '',
      bank.name
    ].join('\n'),
    category: 'primary',
    important: true,
    provenance: 'simulated',
    at: Math.min(at + MINUTE, clock.now())
  });
}

export const startBanks = (): Unsubscribe[] => [
  onTask('abroad.bank', ({ companyId, bank }, task) => answered(companyId, bank, task.at))
];
