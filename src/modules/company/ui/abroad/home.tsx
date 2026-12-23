import { useState } from 'react';
import cn from 'clsx';
import { Check, Landmark, Zap } from 'lucide-react';
import { clock, DAY, useNow } from '@/kernel/clock';
import { toast } from '@/os/api';
import { PayWith } from '@/ui/pay-with';
import { Spinner } from '@/ui/spinner';
import {
  abroad,
  asked,
  centsOf,
  daysText,
  doDuty,
  dutiesOf,
  insideOf,
  isAmerican,
  local,
  recordOf,
  sheetFor,
  unitsOf
} from '@/world/companies';
import { money, transfer, usd } from '@/world/money';
import { setHurried, useReplyTime } from '@/world/pace';
import { askBank, bringBack, owedBy, settled } from '../../engine/abroad';
import { LINE, QUIET } from '../look';
import { Link, Primary, Quiet, Row, Sheet } from '../parts';
import { Paying } from '../paying';
import type { Company } from '@/contracts/company';
import type { MoneyAccount, PaySource } from '@/contracts/money';
import type { Bank, Duty, Sheet as Country } from '@/world/companies';

const day = (at: number): string => new Date(at).toLocaleDateString('en-US', { dateStyle: 'medium' });
export type Part = (props: { title: string; children: React.ReactNode }) => React.JSX.Element;

/** The offices on the way, while it does not exist yet or its number is missing. */
export function Progress({ company, Part }: { company: Company; Part: Part }): React.JSX.Element | null {
  const now = useNow(1000);
  const { records } = abroad.use((s) => ({ records: s.records }));
  const hurried = useReplyTime() !== null;
  const steps = records[company.id]?.steps ?? [];
  const current = steps.findIndex(({ doneAt }) => !doneAt);
  if (current < 0 || company.status === 'dissolved') return null;
  return (
    <Part title={company.status === 'filing' ? 'On its way' : 'Still coming'}>
      <ol className='px-5 pt-1 pb-3'>
        {steps.map(({ text, doneAt, at }, index) => (
          <li key={index} className={cn('flex gap-3 py-2', index > current && 'opacity-60')}>
            <span
              className={cn(
                'grid size-6 shrink-0 place-items-center rounded-full',
                doneAt ? 'bg-(--go) text-(--go-on)' : 'text-(--co-text)'
              )}
            >
              {doneAt ? (
                <Check size={15} strokeWidth={3} aria-label='Done' />
              ) : index === current ? (
                <Spinner size={20} />
              ) : (
                <span className='size-2 rounded-full bg-current' />
              )}
            </span>
            <span className='min-w-0 flex-1'>
              <span className='block text-[16px] leading-6 font-medium'>{text}</span>
              <span className={cn('block text-[14px] leading-5', QUIET)}>
                {doneAt
                  ? `Done on ${day(doneAt)}`
                  : index === current
                    ? at - now < DAY
                      ? 'Today'
                      : `About ${day(at)}, in ${daysText((at - now) / DAY)}`
                    : `About ${day(at)}`}
              </span>
            </span>
          </li>
        ))}
      </ol>
      {!hurried && (
        <div className='px-5 pb-3'>
          <Quiet className='flex w-full items-center justify-center gap-2' onClick={() => setHurried(true)}>
            <Zap size={18} aria-hidden /> Speed up
          </Quiet>
        </div>
      )}
    </Part>
  );
}

export const dutyText = (duty: Duty, sheet: Country): string => {
  const units = duty.units.fee + duty.units.tax + duty.units.late;
  return units
    ? `${local(units, sheet.currency)}${sheet.currency === 'USD' ? '' : ` (${usd(duty.cents)})`}`
    : 'Nothing to pay';
};

/** What is due, with its date and one button; after that what comes next. */
export function Duties({ company, Part }: { company: Company; Part: Part }): React.JSX.Element | null {
  const [open, setOpen] = useState<string | null>(null);
  abroad.use((s) => ({ records: s.records, rates: s.rates }));
  const sheet = sheetFor(company);
  if (!sheet) return null;
  const now = clock.now();
  if (recordOf(company.id)?.struckAt) return <StruckOff company={company} sheet={sheet} Part={Part} />;
  const duties = dutiesOf(company, now);
  if (!duties.length) return null;
  const at = duties.find(({ id }) => id === open);
  return (
    <Part title='Duties'>
      {duties.map((duty) => {
        const late = duty.dueAt < now;
        return (
          <Row
            key={duty.id}
            title={
              <span className='whitespace-normal'>
                {duty.sheet.title}, {duty.period}
              </span>
            }
            detail={
              <span className={cn(late && 'text-[#b3261e] dark:text-[#ffb4ab]')}>
                {late ? 'Late since' : 'Due'} {day(duty.dueAt)}. {dutyText(duty, sheet)}
              </span>
            }
            end={
              asked(duty, now) ? (
                <Link onClick={() => setOpen(duty.id)}>{duty.cents ? 'File and pay' : 'File'}</Link>
              ) : (
                <span />
              )
            }
            onClick={asked(duty, now) ? undefined : () => setOpen(duty.id)}
          />
        );
      })}
      {at && <DutySheet duty={at} sheet={sheet} company={company} now={now} onClose={() => setOpen(null)} />}
    </Part>
  );
}

/** The register has taken it off its list: what is missing, and the way back. */
function StruckOff({
  company,
  sheet,
  Part
}: {
  company: Company;
  sheet: Country;
  Part: Part;
}): React.JSX.Element {
  const [open, setOpen] = useState(false);
  const [trouble, setTrouble] = useState('');
  const record = recordOf(company.id)!;
  const owed = owedBy(company, clock.now());
  const total = owed.reduce((sum, { cents }) => sum + cents, 0);
  return (
    <Part title='Struck off the register'>
      <Row
        title={record.backAt ? 'The request is with the register' : 'It can come back'}
        detail={
          record.backAt
            ? `Back on it about ${day(record.backAt)}`
            : `Since ${day(record.struckAt!)}. ${owed.length} ${owed.length === 1 ? 'filing is' : 'filings are'} missing, ${usd(total)} with the fines`
        }
        end={record.backAt ? undefined : <Link onClick={() => setOpen(true)}>Bring it back</Link>}
      />
      {open && !record.backAt && (
        <Sheet title={`Bring back ${company.legalName}`} onClose={() => setOpen(false)} className='px-6'>
          <p className={cn('text-[15px] leading-[22px]', QUIET)}>
            Everything that is missing goes to {sheet.register} with the request. It takes about three weeks.
            What was on its accounts stays with the state.
          </p>
          <dl className='mt-4 space-y-2 text-[15px]'>
            {owed.map((duty) => (
              <div key={duty.id} className='flex items-baseline justify-between gap-6'>
                <dt>
                  {duty.sheet.title}, {duty.period}
                </dt>
                <dd className='shrink-0 tabular-nums'>{dutyText(duty, sheet)}</dd>
              </div>
            ))}
          </dl>
          {trouble && (
            <p role='alert' className='mt-3 text-[14px] text-[#b3261e] dark:text-[#ffb4ab]'>
              {trouble}
            </p>
          )}
          <Paying
            total={total}
            busy={false}
            label={`Pay ${usd(total)} and send it`}
            onPay={(source) => {
              const result = bringBack(company.id, source);
              if (!result.ok) return setTrouble(result.message);
              toast(`Sent to ${sheet.register}`);
              setOpen(false);
            }}
          />
        </Sheet>
      )}
    </Part>
  );
}

function DutySheet({
  duty,
  sheet,
  company,
  now,
  onClose
}: {
  duty: Duty;
  sheet: Country;
  company: Company;
  now: number;
  onClose: () => void;
}): React.JSX.Element {
  const [trouble, setTrouble] = useState('');
  const { fee, tax, late } = duty.units;
  const lines: [string, number][] = [
    ['Filing', fee],
    [sheet.profit.text, tax],
    ['Because it is late', late]
  ];
  const file = (source: PaySource | null): void => {
    const result = doDuty(duty.id, source, clock.now());
    if (!result.ok) return setTrouble(result.message);
    settled(company.id);
    toast(`Filed with ${duty.sheet.id === 'tax' ? sheet.taxOffice : sheet.register}`);
    onClose();
  };
  return (
    <Sheet title={`${duty.sheet.title}, ${duty.period}`} onClose={onClose} className='px-6'>
      <p className={cn('text-[15px] leading-[22px]', QUIET)}>
        {duty.dueAt < now ? 'It was due' : 'Due'} on {day(duty.dueAt)}, to{' '}
        {duty.sheet.id === 'tax' ? sheet.taxOffice : sheet.register}. If it is late: {duty.sheet.late.text}{' '}
        {duty.sheet.personal?.text}
        {duty.sheet.ends ? ` After ${duty.sheet.ends} months without it the company is struck off.` : ''}
      </p>
      <dl className='mt-4 space-y-2 text-[15px]'>
        {lines
          .filter(([label, units]) => units > 0 || (label === sheet.profit.text && duty.sheet.id === 'tax'))
          .map(([label, units]) => (
            <div key={label} className='flex items-baseline justify-between gap-6'>
              <dt>{label}</dt>
              <dd className='shrink-0 tabular-nums'>{local(units, sheet.currency)}</dd>
            </div>
          ))}
      </dl>
      {trouble && (
        <p role='alert' className='mt-3 text-[14px] text-[#b3261e] dark:text-[#ffb4ab]'>
          {trouble}
        </p>
      )}
      {!asked(duty, now) ? (
        <p className='mt-5 text-[15px] leading-[22px]'>
          It can be filed from {day(duty.opensAt)} on. A letter comes about a month before the day.
        </p>
      ) : duty.cents ? (
        <Paying total={duty.cents} busy={false} label={`File and pay ${usd(duty.cents)}`} onPay={file} />
      ) : (
        <Primary className='mt-5 w-full' onClick={() => file(null)}>
          File it
        </Primary>
      )}
    </Sheet>
  );
}

/* ------------------------------------------------------- banks ---------------------------------------------------- */

/** Its initial, where the world has no logo of a bank. */
export const BankMark = ({ name, small }: { name: string; small?: boolean }): React.JSX.Element => (
  <span
    aria-hidden
    className={cn(
      'grid shrink-0 place-items-center bg-(--co-soft) font-semibold text-(--co-text)',
      small ? 'size-[18px] rounded-[6px] text-[11px]' : 'size-10 rounded-[12px] text-[18px]'
    )}
  >
    {small ? <Landmark size={12} /> : name.charAt(0)}
  </span>
);

/** Who takes the company there, what was asked for and what is in the accounts. */
export function Banks({
  company,
  onClose
}: {
  company: Company;
  onClose: () => void;
}): React.JSX.Element | null {
  useNow(1000);
  abroad.use((s) => ({ records: s.records }));
  money.use((s) => ({ accounts: s.accounts }));
  const [at, setAt] = useState<string | null>(null);
  const sheet = sheetFor(company);
  const record = recordOf(company.id);
  if (!sheet || !record) return null;
  const chosen = sheet.banks.find(({ id }) => id === at);
  if (chosen) return <OneBank company={company} sheet={sheet} bank={chosen} onClose={() => setAt(null)} />;
  return (
    <Sheet title={`Banks in ${insideOf(sheet)}`} onClose={onClose}>
      <p className={cn('px-6 pb-2 text-[15px] leading-[22px]', QUIET)}>
        {company.status === 'filing'
          ? `They want the certificate first. It comes from ${sheet.register}.`
          : isAmerican(company)
            ? 'They all want the EIN.'
            : `Accounts are in ${sheet.currency}. American banks such as Chase only take companies from America.`}
      </p>
      {sheet.banks.map((bank) => {
        const ask = record.banks.find((one) => one.bank === bank.id);
        const account = ask?.accountId ? money.get().accounts[ask.accountId] : undefined;
        return (
          <Row
            key={bank.id}
            icon={<BankMark name={bank.name} />}
            title={bank.name}
            detail={
              account
                ? `Open, ${local(unitsOf(account.balanceCents, sheet.currency), sheet.currency)}`
                : ask?.state === 'asked'
                  ? `Looking at it. Answer about ${day(ask.dueAt)}`
                  : ask?.state === 'no'
                    ? 'Said no'
                    : `${daysText(bank.days)}. ${bank.text}`
            }
            onClick={() => setAt(bank.id)}
          />
        );
      })}
    </Sheet>
  );
}

function OneBank({
  company,
  sheet,
  bank,
  onClose
}: {
  company: Company;
  sheet: Country;
  bank: Bank;
  onClose: () => void;
}): React.JSX.Element {
  const ask = recordOf(company.id)?.banks.find((one) => one.bank === bank.id);
  const account = ask?.accountId ? money.get().accounts[ask.accountId] : undefined;
  if (account) return <Account account={account} currency={sheet.currency} bank={bank} onClose={onClose} />;
  const ready = company.status === 'active';
  return (
    <Sheet title={bank.name} onClose={onClose} className='px-6'>
      <p className='text-[15px] leading-[22px]'>{ask?.text ?? bank.text}</p>
      <dl className={cn('mt-4 space-y-2 border-t pt-4 text-[15px]', LINE)}>
        {(
          [
            ['Currency', sheet.currency],
            ['Answer', daysText(bank.days)],
            ['Seen in person', bank.inPerson ? 'Yes' : 'No'],
            ['First payment', bank.least ? local(bank.least, sheet.currency) : 'Nothing']
          ] as const
        ).map(([label, value]) => (
          <div key={label} className='flex justify-between gap-6'>
            <dt className={QUIET}>{label}</dt>
            <dd>{value}</dd>
          </div>
        ))}
      </dl>
      <p className={cn('mt-4 text-[14px] leading-5', QUIET)}>
        {ready
          ? `It gets the ${sheet.papers.certificate.toLowerCase()}, the ${sheet.papers.articles.toLowerCase()}, the ${sheet.numbers.tax} and your ID with the application.`
          : `Possible as soon as the company is registered.`}
      </p>
      {ask?.state === 'asked' ? (
        <p className='mt-5 text-[16px] font-medium'>Asked. They answer about {day(ask.dueAt)}.</p>
      ) : (
        <Primary
          className='mt-5 w-full'
          disabled={!ready}
          onClick={() => {
            askBank(company, bank);
            toast(`${bank.name} has your papers`);
            onClose();
          }}
        >
          {ask?.state === 'no' ? 'Ask again' : 'Apply'}
        </Primary>
      )}
    </Sheet>
  );
}

/** Enough of an account to use it: what is on it, money in and out, the last movements. */
export function Account({
  account,
  currency,
  bank,
  onClose
}: {
  account: MoneyAccount;
  currency: string;
  bank: Bank;
  onClose: () => void;
}): React.JSX.Element {
  const { txns } = money.use((s) => ({ txns: s.txns }));
  const [way, setWay] = useState<'in' | 'out' | null>(null);
  const [typed, setTyped] = useState('');
  const [source, setSource] = useState<PaySource | null>(null);
  const [trouble, setTrouble] = useState('');
  const last = txns
    .filter(({ accountId }) => accountId === account.id)
    .sort((a, b) => b.at - a.at)
    .slice(0, 12);
  const show = (cents: number): string => local(unitsOf(cents, currency), currency);
  const cents = centsOf(Number(typed.replace(/[^\d.]/g, '')) || 0, currency);
  const move = (): void => {
    const other = source && 'accountId' in source ? source.accountId : undefined;
    if (!cents) return setTrouble('Type an amount.');
    if (!other || other === account.id) return setTrouble('Choose another account.');
    const result =
      way === 'in'
        ? transfer(other, account.id, cents, `To ${bank.name}`)
        : transfer(account.id, other, cents, `From ${bank.name}`);
    if (!result.ok) return setTrouble(result.message);
    setWay(null);
    setTyped('');
    toast(way === 'in' ? `${show(cents)} is in the account` : `${show(cents)} sent`);
  };
  return (
    <Sheet title={bank.name} onClose={onClose} className='px-6'>
      <p className='text-[34px] leading-10 font-semibold tracking-[-0.03em] tabular-nums'>
        {show(account.balanceCents)}
      </p>
      <p className={cn('text-[14px] leading-5', QUIET)}>
        {currency !== 'USD' && `${usd(account.balanceCents)}. `}
        {account.holder}, account ending in {account.number.slice(-4)}
      </p>
      {way ? (
        <>
          <input
            aria-label={`Amount in ${currency}`}
            placeholder={`Amount in ${currency}`}
            inputMode='decimal'
            value={typed}
            onChange={(event) => (setTrouble(''), setTyped(event.target.value))}
            className='mt-5 h-14 w-full rounded-[16px] bg-[#eef0f4] px-4 text-[20px] font-semibold outline-none focus-visible:ring-2 focus-visible:ring-(--co-text) dark:bg-[#252931]'
          />
          <PayWith
            value={source}
            onChange={(next) => (setTrouble(''), setSource(next))}
            variant='select'
            autoSelect
            allowNew={false}
            label={way === 'in' ? 'From' : 'To'}
            className={cn('mt-3 border-b', LINE)}
          />
          {trouble && (
            <p role='alert' className='mt-3 text-[14px] text-[#b3261e] dark:text-[#ffb4ab]'>
              {trouble}
            </p>
          )}
          <Primary className='mt-5 w-full' onClick={move}>
            {way === 'in' ? 'Put it in' : 'Send it'}
          </Primary>
        </>
      ) : (
        <div className='mt-5 grid grid-cols-2 gap-2.5'>
          <Primary onClick={() => setWay('in')}>Put money in</Primary>
          <Quiet onClick={() => setWay('out')}>Send money</Quiet>
        </div>
      )}
      <ul className={cn('mt-6 border-t pt-2', LINE)}>
        {last.map((txn) => (
          <li key={txn.id} className='flex items-baseline justify-between gap-4 py-2 text-[15px]'>
            <span className='min-w-0'>
              <span className='block truncate font-medium'>{txn.memo || txn.merchant}</span>
              <span className={cn('block text-[13px]', QUIET)}>{day(txn.at)}</span>
            </span>
            <span className='shrink-0 tabular-nums'>{show(txn.amountCents)}</span>
          </li>
        ))}
        {!last.length && (
          <li className={cn('py-3 text-[15px]', QUIET)}>
            {account.balanceCents
              ? 'What is in it is the capital from the founding.'
              : 'Nothing has moved yet.'}
          </li>
        )}
      </ul>
    </Sheet>
  );
}

/** Whether cards work there, and what founders do when not. */
export function Cards({
  sheet,
  onOpen,
  onClose
}: {
  sheet: Country;
  onOpen: () => void;
  onClose: () => void;
}): React.JSX.Element {
  return (
    <Sheet
      title={sheet.cards.stripe === 'yes' ? 'Take payments' : `Cards in ${insideOf(sheet)}`}
      onClose={onClose}
      className='px-6'
    >
      <p className='text-[16px] leading-6'>{sheet.cards.text}</p>
      <Primary className='mt-5 w-full' onClick={onOpen}>
        Start an American company
      </Primary>
      <Quiet className='mt-3 w-full' onClick={onClose}>
        Not now
      </Quiet>
    </Sheet>
  );
}

/** Which rules it lives by, and from where they are known. */
export function Rules({ sheet, Part }: { sheet: Country; Part: Part }): React.JSX.Element {
  return (
    <Part title={`Rules in ${insideOf(sheet)}`}>
      <Row title='Profit' detail={sheet.profit.text} />
      {sheet.sales && (
        <Row
          title={sheet.sales.name}
          detail={`${Math.round(sheet.sales.rate * 1000) / 10}%${sheet.sales.over === null ? '' : sheet.sales.over ? `, once it sells for more than ${local(sheet.sales.over, sheet.currency)} a year` : ', from the first sale'}${sheet.sales.text ? `. ${sheet.sales.text}` : ''}`}
        />
      )}
      <Row title='Staff' detail={sheet.social.text} />
      <p className={cn('px-5 pt-1 pb-3 text-[13px] leading-[18px]', QUIET)}>
        {sheet.worked
          ? 'Worked out by Claude, not checked by anybody. '
          : `Looked up on ${new Date(sheet.looked).toLocaleDateString('en-US', { dateStyle: 'medium', timeZone: 'UTC' })}. `}
        These are the rules of this game, no advice.
        {sheet.open.length > 0 && ` Not confirmed: ${sheet.open.join(', ')}.`}
        {sheet.sources.map(([label, url]) => (
          <a
            key={url}
            href={url}
            target='_blank'
            rel='noreferrer'
            className='mt-1 block font-medium text-(--co-text) underline-offset-2 hover:underline'
          >
            {label}
          </a>
        ))}
      </p>
    </Part>
  );
}
