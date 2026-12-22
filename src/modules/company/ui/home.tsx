import { useContext, useState } from 'react';
import cn from 'clsx';
import { Check, ChevronsUpDown, EllipsisVertical, FileText, Plus } from 'lucide-react';
import { MINUTE, SECOND, useNow } from '@/kernel/clock';
import { vfs } from '@/kernel/vfs';
import { completeInstall, isInstalled, openApp, openUrl, toast } from '@/os/api';
import { BrandLogo } from '@/ui/brand-logo';
import { Menu } from '@/ui/menu';
import { listPaymentSources, PayWith, sameSource } from '@/ui/pay-with';
import { companies } from '@/world/company';
import { money, usd } from '@/world/money';
import { useActors } from './people';
import { actFor, drawLogo, legalNameOf, plainName, register, setCompanyLogo } from '../engine';
import { letterLogo } from '../engine/logo';
import { desk } from '../engine/state';
import { faceOf } from './face';
import { LogoButton } from './logo-button';
import { FILL, FOCUS, LINE, LookContext, QUIET, SURFACE, useLook } from './look';
import { Mark } from './mark';
import { useNameCheck, Verdict } from './name-check';
import { BusinessCard } from './paper';
import { Link, Primary, Quiet, Row, Sheet } from './parts';
import { accountsFor, stepsOf } from './steps';
import type { Company, CompanyStatus } from '@/contracts/company';
import type { Id } from '@/contracts/common';
import type { PaySource } from '@/contracts/money';

const STATUS: Record<CompanyStatus, string> = {
  filing: 'Being filed',
  active: 'Active',
  delinquent: 'Behind with its taxes',
  chapter11: 'In Chapter 11',
  chapter7: 'In Chapter 7',
  dissolved: 'Closed'
};
const day = (at: number): string => new Date(at).toLocaleDateString('en-US', { dateStyle: 'medium' });

type Open = 'logo' | 'name' | 'close' | 'switch' | null;

export function Home({
  company,
  navigate
}: {
  company: Company;
  navigate: (to: string, options?: { replace?: boolean }) => void;
}): React.JSX.Element {
  useNow(SECOND * 2);
  const [open, setOpen] = useState<Open>(null);
  const [due, setDue] = useState<Id | null>(null);
  const { logos } = desk.use((s) => ({ logos: s.logos }));
  const { items, currentId } = companies.use((s) => ({ items: s.items, currentId: s.currentId }));
  money.use((s) => s.accounts);
  const face = faceOf(company, logos[company.id]);
  const look = useLook(company.name, face.colour);
  const office = register();
  const filings = office?.filings(company.id) ?? [];
  const papers = office?.papers(company.id) ?? [];
  const dues = office?.dues(company.id) ?? [];
  const steps = stepsOf(company);
  const accounts = accountsFor(company);
  const people = useActors(currentId === company.id);
  const all = Object.values(items);
  const closed = company.status === 'dissolved';
  const running = company.status === 'active' || company.status === 'delinquent';
  const acting = items[currentId ?? ''];
  const shares = company.holders.reduce((sum, h) => sum + h.shares, 0);
  const names = filings.filter(({ kind, status }) => kind !== 'dissolution' && status === 'approved');
  const pending = filings.find(({ status, kind }) => status === 'pending' && kind !== 'formation');
  const undone = steps.filter(({ done }) => !done);

  return (
    <LookContext value={look}>
      <div
        style={look}
        className='@container/company no-scrollbar relative h-full overflow-y-auto bg-(--desk) font-google text-[#15181d] dark:text-[#eceef2]'
      >
        <div className='sticky top-0 z-10 flex items-center justify-between bg-(--desk) px-2 py-1.5'>
          <button
            type='button'
            aria-label='Your companies'
            onClick={() => setOpen('switch')}
            className={cn(
              'flex h-12 min-w-0 items-center gap-2 rounded-full px-4 text-[17px] font-semibold',
              FOCUS
            )}
          >
            <span className='truncate'>{company.name}</span>
            <ChevronsUpDown size={17} className={cn('shrink-0', QUIET)} aria-hidden />
          </button>
          <Menu
            trigger={
              <button
                type='button'
                aria-label='More'
                className={cn('grid size-12 place-items-center rounded-full', FOCUS)}
              >
                <EllipsisVertical size={21} aria-hidden />
              </button>
            }
            items={[
              running && { label: 'Change the name', onSelect: () => setOpen('name') },
              !!company.fileNumber && {
                label: 'Public record in Delaware',
                onSelect: () => openUrl(`https://corp.delaware.gov/entity/${company.fileNumber}`)
              },
              { label: 'New company', onSelect: () => navigate('/new') },
              running && 'divider',
              running && { label: 'Close this company', danger: true, onSelect: () => setOpen('close') }
            ]}
          />
        </div>
        <div className='mx-auto max-w-[980px] pb-8 @3xl/company:grid @3xl/company:grid-cols-[minmax(0,1fr)_minmax(0,1fr)] @3xl/company:gap-6 @3xl/company:px-6'>
          <div>
            <div className='grid place-items-center pt-3 pb-7'>
              <BusinessCard face={face} width={286} />
            </div>
            <div className='flex flex-wrap items-center gap-x-4 gap-y-3 px-6 pb-6'>
              <LogoButton
                id={company.id}
                name={company.name}
                logo={face.logo}
                src={face.src}
                size={72}
                onLogo={(logo) =>
                  void (logo ? Promise.resolve(logo) : letterLogo(company.name)).then((next) => {
                    setCompanyLogo(company.id, next);
                    toast('The new logo is on X, in Admin and everywhere else too');
                  })
                }
                onDraw={() => void drawLogo(company.id, company.name, company.description)}
              />
              <div className='min-w-0 flex-1'>
                <h1 className='text-[24px] leading-7 font-semibold tracking-[-0.02em] [overflow-wrap:anywhere]'>
                  {company.legalName}
                </h1>
                <p className={cn('mt-1 text-[14px] leading-5', QUIET)}>
                  {pending ? 'A change is with Delaware' : STATUS[company.status]}
                  {company.fileNumber && `, file number ${company.fileNumber}`}
                </p>
                {company.ein && (
                  <p className={cn('text-[14px] leading-5 tabular-nums', QUIET)}>Tax number {company.ein}</p>
                )}
              </div>
            </div>
            {running && acting && acting.id !== company.id && (
              <div className={cn('mx-4 mb-4 flex items-center gap-3 rounded-[24px] px-5 py-3.5', SURFACE)}>
                <p className='min-w-0 flex-1 text-[14px] leading-5'>
                  Other apps still act for {acting.name}.
                </p>
                <Link onClick={() => actFor(company.id)}>Use {company.name}</Link>
              </div>
            )}
          </div>

          <div className='space-y-3 @3xl/company:pt-3'>
            {running && (
              <Part title={undone.length ? 'What comes next' : 'Everything is set up'}>
                {[...undone, ...steps.filter(({ done }) => done)].map((step) => (
                  <Row
                    key={step.id}
                    icon={
                      <span className='relative -mr-1 size-12 shrink-0'>
                        <Mark
                          logo={face.logo}
                          src={face.src}
                          name={company.name}
                          size={40}
                          className='rounded-[12px]'
                        />
                        <span className='absolute right-0 bottom-0 rounded-[8px] bg-white p-0.5 dark:bg-[#1a1d23]'>
                          <BrandLogo brand={step.brand} variant='tile' size={18} />
                        </span>
                      </span>
                    }
                    title={step.title}
                    detail={step.detail}
                    end={
                      step.done ? (
                        <span
                          role='img'
                          aria-label='Done'
                          className='grid size-6 shrink-0 place-items-center rounded-full bg-(--go) text-(--go-on)'
                        >
                          <Check size={15} strokeWidth={3} aria-hidden />
                        </span>
                      ) : undefined
                    }
                    onClick={() => {
                      // What is opened there belongs to this company, not to the one from before.
                      if (currentId !== company.id) actFor(company.id);
                      step.open();
                    }}
                  />
                ))}
                <Row
                  icon={
                    <span className='grid w-11 place-items-center'>
                      <BrandLogo brand='admin' variant='tile' size={36} />
                    </span>
                  }
                  title='Run it from Admin'
                  detail='Books, team, requests, website'
                  onClick={() => {
                    if (!isInstalled('admin')) completeInstall('admin');
                    openApp('admin', `/${company.domain ?? company.id}`);
                  }}
                />
              </Part>
            )}

            {accounts.length > 0 && (
              <Part title='Money'>
                {accounts.map((account) => (
                  <Row
                    key={account.id}
                    icon={<BrandLogo brand={account.institution} variant='tile' size={36} />}
                    title={usd(account.balanceCents)}
                    detail={account.name}
                    onClick={() =>
                      account.institution === 'stripe'
                        ? openApp('stripe')
                        : openApp('bank', `/account/${account.id}`)
                    }
                  />
                ))}
              </Part>
            )}

            {dues.length > 0 && (
              <Part title='To pay'>
                {dues.map((one) => (
                  <Row
                    key={one.id}
                    title={one.label}
                    detail={`${usd(one.cents)}, due ${day(one.dueAt)}`}
                    end={<Link onClick={() => setDue(one.id)}>Pay</Link>}
                  />
                ))}
              </Part>
            )}

            {papers.length > 0 && (
              <Part title='Papers'>
                {papers.map((paper) => (
                  <Row
                    key={paper.name}
                    icon={
                      <FileText
                        size={22}
                        strokeWidth={1.8}
                        className='shrink-0 text-(--co-text)'
                        aria-hidden
                      />
                    }
                    title={paper.title}
                    detail={day(paper.at)}
                    onClick={() => void showPaper(company.id, paper)}
                  />
                ))}
              </Part>
            )}

            <Part title='Owners'>
              {company.holders
                .filter(({ shares: held }) => held > 0)
                .map((holder, index) => (
                  <Row
                    key={`${holder.name}${index}`}
                    title={holder.name}
                    detail={
                      company.type === 'LLC'
                        ? undefined
                        : `${holder.shares.toLocaleString('en-US')} ${holder.class} shares`
                    }
                    end={
                      <span className='text-[16px] font-medium tabular-nums'>
                        {Number(((holder.shares / (shares || 1)) * 100).toFixed(1))}%
                      </span>
                    }
                  />
                ))}
            </Part>

            {people.length > 0 && (
              <Part title='People'>
                {people.map(({ id, name, title }) => (
                  <Row key={id} title={name} detail={title} />
                ))}
              </Part>
            )}

            <Part title='Registration'>
              {names.length > 1 && (
                <Row
                  title='Earlier names'
                  detail={names
                    .slice(1)
                    .map(({ name, decidedAt }) => `${name}, from ${day(decidedAt ?? 0)}`)
                    .join('\n')}
                />
              )}
              <Row
                title='Founded'
                detail={`${day(company.incorporatedAt ?? company.filedAt)} in ${company.state}`}
              />
              {company.address && <Row title='Address' detail={company.address} />}
              {!closed && office && (
                <Row
                  title='Every year'
                  detail={office
                    .yearly(company.type)
                    .map(
                      ({ label, cents, note }) =>
                        `${label} ${usd(cents).replace('.00', '')}${note ? `, ${note[0].toLowerCase()}${note.slice(1)}` : ''}`
                    )
                    .join('\n')}
                />
              )}
            </Part>
          </div>
        </div>
      </div>

      {open === 'switch' && (
        <Sheet title='Your companies' onClose={() => setOpen(null)}>
          {all.map((other) => (
            <Row
              key={other.id}
              icon={
                <Mark
                  logo={faceOf(other, logos[other.id]).logo}
                  src={other.logoUrl}
                  name={other.name}
                  size={44}
                  className={cn('rounded-[13px]', other.status === 'dissolved' && 'opacity-50 grayscale')}
                />
              }
              title={other.name}
              detail={
                other.id === currentId && !closed ? 'Other apps act for this one' : STATUS[other.status]
              }
              end={
                other.id === company.id ? (
                  <Check size={20} aria-label='Shown' className='text-(--co-text)' />
                ) : undefined
              }
              onClick={() => {
                setOpen(null);
                if (other.status === 'active') actFor(other.id);
                navigate(`/c/${other.id}`, { replace: true });
              }}
            />
          ))}
          <Row
            icon={
              <span className={cn('grid size-11 shrink-0 place-items-center rounded-[13px]', FILL)}>
                <Plus size={22} aria-hidden />
              </span>
            }
            title='New company'
            onClick={() => {
              setOpen(null);
              navigate('/new');
            }}
          />
        </Sheet>
      )}
      {open === 'name' && <Rename company={company} onClose={() => setOpen(null)} />}
      {open === 'close' && <Close company={company} onClose={() => setOpen(null)} />}
      {due && <PayDue company={company} due={due} onClose={() => setDue(null)} />}
    </LookContext>
  );
}

function Part({ title, children }: { title: string; children: React.ReactNode }): React.JSX.Element {
  return (
    <section className={cn('mx-3 overflow-hidden rounded-[28px] pt-4 pb-2 whitespace-pre-line', SURFACE)}>
      <h2 className='px-5 pb-1 text-[18px] font-semibold tracking-[-0.01em]'>{title}</h2>
      {children}
    </section>
  );
}

/** Opens the copy in Files, and puts it back there first if it was thrown away. */
async function showPaper(companyId: Id, paper: { title: string; url: string }): Promise<void> {
  const company = companies.get().items[companyId];
  const path = `/Documents/${plainName(company.name).replace(/[\\/:*?"<>|]+/g, ' ')}/${paper.title.replace(/[\\/:*?"<>|]+/g, ' ')}.pdf`;
  if (!(await vfs.exists('phone', path)))
    await vfs.write(
      'phone',
      path,
      Uint8Array.from(atob(paper.url.slice(paper.url.indexOf(',') + 1)), (c) => c.charCodeAt(0))
    );
  openApp('files', `/open?volume=phone&path=${encodeURIComponent(path)}`);
}

/* ------------------------------------------------------ sheets ---------------------------------------------------- */

function Paying({
  total,
  busy,
  label,
  danger,
  disabled,
  onPay
}: {
  total: number;
  busy: boolean;
  label: string;
  danger?: boolean;
  disabled?: boolean;
  onPay: (source: PaySource) => void;
}): React.JSX.Element {
  const [source, setSource] = useState<PaySource | null>(null);
  const [trouble, setTrouble] = useState('');
  const look = useContext(LookContext);
  return (
    <div style={look}>
      <PayWith
        value={source}
        onChange={(next) => (setTrouble(''), setSource(next))}
        variant='select'
        autoSelect
        label='Pay with'
        className={cn('mt-4 border-y', LINE)}
        appearance={{
          row: 'min-h-15 py-2.5',
          list: 'divide-y divide-[#dfe2e8] dark:divide-[#2d3139]',
          radio: 'size-5 shrink-0 accent-(--go)',
          title: 'text-[16px] font-medium',
          detail: cn('text-[14px]', QUIET),
          add: 'flex w-full items-center gap-3 py-4 text-left text-[15px] font-semibold text-(--co-text)'
        }}
      />
      {trouble && (
        <p role='alert' className='mt-3 text-[14px] leading-5 text-[#b3261e] dark:text-[#ffb4ab]'>
          {trouble}
        </p>
      )}
      <Primary
        className={cn('mt-5 w-full', danger && 'bg-[#b3261e]! text-white!')}
        disabled={busy || disabled}
        onClick={() => {
          const paying = listPaymentSources().find((s) => sameSource(s.source, source));
          if (!source) return setTrouble('Choose how to pay.');
          if (paying && paying.availableCents < total)
            return setTrouble(
              `${paying.title} has ${usd(Math.max(0, paying.availableCents))}, and this costs ${usd(total)}.`
            );
          onPay(source);
        }}
      >
        {busy ? 'One moment' : label}
      </Primary>
    </div>
  );
}

const sumOf = (lines: { cents: number }[]): number => lines.reduce((sum, { cents }) => sum + cents, 0);

function Rename({ company, onClose }: { company: Company; onClose: () => void }): React.JSX.Element {
  const kind = company.type === 'LLC' ? 'LLC' : 'C Corporation';
  const [name, setName] = useState('');
  const [busy, setBusy] = useState(false);
  const [trouble, setTrouble] = useState('');
  const check = useNameCheck(name, kind, company.id);
  const total = sumOf(register()?.cost('amendment', company.id) ?? []);
  const legal = legalNameOf(name, kind);
  return (
    <Sheet title='Change the name' onClose={onClose} className='px-6'>
      <p className={cn('text-[15px] leading-[21px]', QUIET)}>
        It is {company.legalName} now. The old name stays in the record.
      </p>
      <input
        aria-label='New name'
        placeholder='New name'
        value={name}
        maxLength={80}
        autoComplete='off'
        spellCheck={false}
        onChange={(event) => (setTrouble(''), setName(event.target.value))}
        className={cn(
          'mt-4 mb-2 h-14 w-full rounded-[16px] px-4 text-[20px] font-semibold outline-none focus-visible:ring-2 focus-visible:ring-(--co-text)',
          FILL
        )}
      />
      <Verdict typed={name} kind={kind} check={check} />
      {trouble && (
        <p role='alert' className='mt-2 text-[14px] text-[#b3261e] dark:text-[#ffb4ab]'>
          {trouble}
        </p>
      )}
      <Paying
        total={total}
        busy={busy}
        label={`Change it for ${usd(total).replace('.00', '')}`}
        disabled={
          !legal || legal === company.legalName || !check || check === 'asking' || check.state !== 'free'
        }
        onPay={(source) => {
          setBusy(true);
          void register()
            ?.changeOnline('amendment', company.id, source, legal)
            .then((result) => {
              setBusy(false);
              if (!result.ok) return setTrouble(result.message);
              toast(`Delaware is changing it to ${legal}`);
              onClose();
            });
        }}
      />
    </Sheet>
  );
}

function Close({ company, onClose }: { company: Company; onClose: () => void }): React.JSX.Element {
  const [busy, setBusy] = useState(false);
  const [trouble, setTrouble] = useState('');
  const lines = register()?.cost('dissolution', company.id) ?? [];
  const total = sumOf(lines);
  return (
    <Sheet title={`Close ${company.name}`} onClose={onClose} className='px-6'>
      <p className={cn('text-[15px] leading-[21px]', QUIET)}>
        {company.legalName} ends for good. Its papers stay with you, and the yearly costs stop.
      </p>
      <dl className='mt-4 space-y-1.5 text-[14px]'>
        {lines.map(({ label, cents }) => (
          <div key={label} className='flex justify-between gap-6'>
            <dt>{label}</dt>
            <dd className='tabular-nums'>{usd(cents)}</dd>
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
        busy={busy}
        danger
        label={`Close it for ${usd(total).replace('.00', '')}`}
        onPay={(source) => {
          setBusy(true);
          void register()
            ?.changeOnline('dissolution', company.id, source)
            .then((result) => {
              setBusy(false);
              if (!result.ok) return setTrouble(result.message);
              onClose();
            });
        }}
      />
      <Quiet className='mt-3 w-full' onClick={onClose}>
        Keep it
      </Quiet>
    </Sheet>
  );
}

function PayDue({
  company,
  due,
  onClose
}: {
  company: Company;
  due: Id;
  onClose: () => void;
}): React.JSX.Element {
  useNow(MINUTE);
  const [trouble, setTrouble] = useState('');
  const one = register()
    ?.dues(company.id)
    .find(({ id }) => id === due);
  const total = one?.cents ?? 0;
  return (
    <Sheet title={one?.label ?? 'Paid'} onClose={onClose} className='px-6'>
      {trouble && (
        <p role='alert' className='mt-2 text-[14px] text-[#b3261e] dark:text-[#ffb4ab]'>
          {trouble}
        </p>
      )}
      <Paying
        total={total}
        busy={false}
        disabled={!one}
        label={`Pay ${usd(total)}`}
        onPay={(source) => {
          const result = register()?.payDue(due, source);
          if (result && !result.ok) return setTrouble(result.message);
          toast('Paid to Delaware');
          onClose();
        }}
      />
    </Sheet>
  );
}
