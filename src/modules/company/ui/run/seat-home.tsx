import { useState } from 'react';
import cn from 'clsx';
import { Building2, ChevronsUpDown, EllipsisVertical } from 'lucide-react';
import { MINUTE, useNow } from '@/kernel/clock';
import { tryService } from '@/kernel/services';
import { brainAvailable } from '@/brain';
import { completeInstall, getApp, isInstalled, openApp, openUrl, toast } from '@/os/api';
import { BrandLogo } from '@/ui/brand-logo';
import { Menu } from '@/ui/menu';
import { MoveCard } from '@/ui/run-company/move';
import { Avatar } from '@/ui/avatar';
import { SimMark } from '@/ui/sim-mark';
import { Spinner } from '@/ui/spinner';
import { accountsOf, switchAccount } from '@/world/accounts';
import { getActor, useActor } from '@/world/actors';
import { agreements } from '@/world/agreements';
import { companyAddress } from '@/world/inname';
import { usd } from '@/world/money';
import { organisationOf } from '@/world/papers';
import { FOCUS, LookContext, QUIET, SURFACE, useLook } from '../look';
import { Primary, Quiet, Row, Sheet } from '../parts';
import { AutopilotPart } from '../autopilot';
import { LegalPart } from '../legal/part';
import { Badge } from './badge';
import { useCompanyColour } from './colour';
import { Switcher } from './switcher';
import type { ReactNode } from 'react';
import type { Seat } from '@/world/seats';

type Go = (to: string, options?: { replace?: boolean }) => void;

const day = (at: number): string => new Date(at).toLocaleDateString('en-US', { dateStyle: 'medium' });
const clockTime = (at: number): string =>
  new Date(at).toLocaleString('en-US', { weekday: 'short', hour: 'numeric', minute: '2-digit' });

function Part({ title, children }: { title: string; children: ReactNode }): React.JSX.Element {
  return (
    <section className={cn('mx-3 overflow-hidden rounded-[28px] pt-4 pb-2', SURFACE)}>
      <h2 className='px-5 pb-1 text-[18px] font-semibold tracking-[-0.01em]'>{title}</h2>
      {children}
    </section>
  );
}
const Icon = ({ brand }: { brand: string }): React.JSX.Element => (
  <span className='grid w-11 shrink-0 place-items-center'>
    <BrandLogo brand={brand} variant='tile' size={38} />
  </span>
);

export function openConsole(seat: Pick<Seat, 'companyId' | 'domain'>, path = ''): void {
  if (!isInstalled('admin')) completeInstall('admin');
  openApp('admin', `/${encodeURIComponent(seat.domain ?? seat.companyId)}${path}`);
}

/** A job at the top: badge, contract, the ways into the company, and the way out. */
export function SeatHome({ seat, go }: { seat: Seat; go: Go }): React.JSX.Element {
  const now = useNow(MINUTE / 2);
  const [open, setOpen] = useState<'switch' | 'leave' | null>(null);
  const [trouble, setTrouble] = useState('');
  const papers = organisationOf(seat.companyId);
  const workAddress = companyAddress(seat.companyId)?.email;
  const actor = useActor(seat.companyId);
  const look = useLook(seat.name, useCompanyColour(seat.companyId));
  const agreement = agreements.use((s) => ({
    one: seat.agreementId ? s.items[seat.agreementId] : undefined
  })).one;
  const social = tryService('social')?.companyAccount(seat.companyId);
  const slack = tryService('slack');
  const active = seat.status === 'active';
  const hq = tryService('hq');
  const returnable = seat.status === 'left' && (hq?.seats.canReturn(seat.companyId) ?? false);
  const settling = active && !seat.board.length;
  const waiting = seat.decisions.filter(({ status }) => status === 'open').length;
  const next = seat.calendar.find(({ endAt }) => endAt > now);
  const minute = seat.minutes[0];
  const chair = seat.board[0];

  return (
    <LookContext value={look}>
      <div
        style={look}
        className='@container/company no-scrollbar relative h-full overflow-y-auto bg-(--desk) font-google text-[#15181d] dark:text-[#eceef2]'
      >
        <div className='sticky top-0 z-20 flex items-center justify-between px-2 py-1.5'>
          <button
            type='button'
            aria-label='Your companies'
            onClick={() => setOpen('switch')}
            className={cn(
              'flex h-12 max-w-[42%] min-w-0 items-center gap-2 rounded-full bg-(--desk) px-4 text-[17px] font-semibold',
              FOCUS
            )}
          >
            <span className='truncate'>{seat.name}</span>
            <ChevronsUpDown size={17} className={cn('shrink-0', QUIET)} aria-hidden />
          </button>
          <Menu
            trigger={
              <button
                type='button'
                aria-label='More'
                className={cn('grid size-12 place-items-center rounded-full bg-(--desk)', FOCUS)}
              >
                <EllipsisVertical size={21} aria-hidden />
              </button>
            }
            items={[
              !!seat.domain && { label: 'Its website', onSelect: () => openUrl(`https://${seat.domain}`) },
              { label: 'Run another company', onSelect: () => go('/run') },
              active && 'divider',
              active && { label: 'Step down', danger: true, onSelect: () => setOpen('leave') }
            ]}
          />
        </div>
        <div className='mx-auto max-w-[980px] pb-8 @3xl/company:grid @3xl/company:grid-cols-[minmax(0,1fr)_minmax(0,1fr)] @3xl/company:gap-6 @3xl/company:px-6'>
          <div className='-mt-[60px] pb-6'>
            <Badge seat={seat} logo={actor?.avatarUrl} over={!active} />
            <div className='px-6 pt-6 text-center'>
              <h1 className='text-[24px] leading-7 font-semibold tracking-[-0.02em] text-balance'>
                {active ? `${seat.title} of ${seat.name}` : seat.endReason}
              </h1>
              <p className={cn('mt-1.5 text-[14px] leading-5', QUIET)}>
                {active
                  ? `Appointed by its board on ${day(seat.since)}. Everything inside is invented.`
                  : `${day(seat.since)} to ${day(seat.endedAt ?? now)}. Your badge no longer opens a door.`}
              </p>
            </div>
            <div className='px-6 pt-5'>
              {active ? (
                <Primary className='w-full' onClick={() => openConsole(seat)}>
                  Open the console
                </Primary>
              ) : returnable ? (
                <>
                  <Primary
                    className='w-full'
                    onClick={() => {
                      const done = hq!.seats.takeBack(seat.companyId);
                      if (done.ok) toast(`You are back at ${seat.name}`);
                      else setTrouble(done.message);
                    }}
                  >
                    Take the chair back
                  </Primary>
                  <p className={cn('mt-3 text-center text-[14px]', QUIET)}>
                    It stays empty until {clockTime((seat.endedAt ?? now) + 24 * 60 * MINUTE)}.
                  </p>
                </>
              ) : (
                <Primary className='w-full' onClick={() => go('/run')}>
                  Run another company
                </Primary>
              )}
              {trouble && (
                <p role='alert' className='mt-3 text-center text-[14px] text-[#b3261e] dark:text-[#ffb4ab]'>
                  {trouble}
                </p>
              )}
            </div>
          </div>

          <div className='space-y-3 @3xl/company:pt-3'>
            {settling && (
              <div className={cn('mx-3 flex items-center gap-4 rounded-[28px] px-5 py-4', SURFACE)}>
                {brainAvailable('react') && <Spinner size={22} label='In progress' />}
                <p className='text-[15px] leading-[21px]'>
                  {brainAvailable('react')
                    ? 'The board is writing your letter and your contract. The console opens as soon as your files are together.'
                    : 'The board and the staff are played by Claude. Connect it in Settings and they start by themselves.'}
                </p>
              </div>
            )}
            {active && <MoveCard companyId={seat.companyId} className='mx-3 rounded-[28px]! border-0!' />}
            {active && !settling && <AutopilotPart companyId={seat.companyId} open={go} />}
            {active && (
              <Part title='Your day'>
                <Row
                  icon={<Icon brand='admin' />}
                  title={
                    waiting
                      ? `${waiting} ${waiting === 1 ? 'decision waits' : 'decisions wait'} for you`
                      : 'Console'
                  }
                  detail='Staff, orders, money, website, moderation'
                  onClick={() => openConsole(seat)}
                />
                {next && (
                  <Row
                    icon={<Icon brand='calendar' />}
                    title={next.title}
                    detail={`${clockTime(next.at)}, ${next.where}`}
                    onClick={() => openApp('calendar')}
                  />
                )}
                {slack && getApp('slack') && (
                  <Row
                    icon={<Icon brand='slack' />}
                    title='Slack'
                    detail='Where everybody talks'
                    onClick={() => openApp('slack', slack.path(seat.companyId))}
                  />
                )}
                <Row
                  icon={<Icon brand='x' />}
                  title={social ? `Post as @${social.handle}` : 'X account'}
                  detail={
                    social
                      ? 'The account of the company is yours now'
                      : 'The team hands it over within minutes'
                  }
                  onClick={() => {
                    if (social && accountsOf('x').some(({ id }) => id === social.id))
                      switchAccount(social.id);
                    openApp('x', social ? `/${social.handle}` : '/');
                  }}
                />
                <Row
                  icon={<Icon brand='gmail' />}
                  title='Open the company mailbox'
                  detail={workAddress ?? 'The board and the staff write here'}
                  onClick={() => openApp('gmail', `/company/${encodeURIComponent(seat.companyId)}`)}
                />
                <Row
                  icon={<Building2 size={22} strokeWidth={1.8} aria-hidden />}
                  title='Buy a company'
                  detail={`With the money of ${seat.name}, and in its name`}
                  onClick={() =>
                    openUrl(`https://fairbairnvale.com/new?for=${encodeURIComponent(seat.companyId)}`)
                  }
                />
              </Part>
            )}
            {papers && (
              <LegalPart company={papers} open={() => go(`/org/${encodeURIComponent(papers.id)}/legal`)} />
            )}
            {agreement && (
              <Part title='Contract'>
                <Row
                  icon={<Icon brand='docusign' />}
                  title={
                    agreement.status === 'offered'
                      ? 'Read and sign'
                      : agreement.status === 'signed'
                        ? `${usd(seat.salaryCents).replace('.00', '')} a year`
                        : 'Not signed'
                  }
                  detail={
                    agreement.status === 'offered'
                      ? `${usd(agreement.valueCents ?? 0).replace('.00', '')} a year${seat.grant ? ` and ${Number((seat.grant * 100).toPrecision(2))}% of the company` : ''}. For other terms, write to ${getActor(chair?.id ?? '')?.name ?? 'the chair'}.`
                      : agreement.status === 'signed'
                        ? `Paid monthly into your own account${seat.grant ? `, with ${Number((seat.vested * 100).toPrecision(2))}% of ${Number((seat.grant * 100).toPrecision(2))}% of the shares so far` : ''}`
                        : 'Without a contract there is no pay'
                  }
                  onClick={() =>
                    openApp(
                      'docusign',
                      agreement.status === 'offered' ? `/sign/${agreement.id}` : `/agreements/${agreement.id}`
                    )
                  }
                />
              </Part>
            )}
            {seat.board.length > 0 && (
              <Part title='The board'>
                {minute && active && (
                  <p className='px-5 pt-1 pb-3 text-[15px] leading-[22px] whitespace-pre-line'>
                    <span className='line-clamp-5'>{minute.text}</span>
                    <span className={cn('mt-1 block text-[13px]', QUIET)}>{day(minute.at)}</span>
                  </p>
                )}
                {seat.board.map((member) => {
                  const person = getActor(member.id);
                  const vote = !active && seat.votes?.find(({ id }) => id === member.id);
                  return (
                    <Row
                      key={member.id}
                      icon={<Avatar src={person?.avatarUrl} name={person?.name ?? '?'} size={44} />}
                      title={
                        <span className='flex items-center gap-1.5'>
                          <span className='truncate'>{person?.name}</span>
                          <SimMark provenance='simulated' />
                        </span>
                      }
                      detail={vote ? `${vote.stays ? 'For you' : 'Against you'}: ${vote.why}` : member.role}
                      onClick={active ? () => openConsole(seat, `/board/${member.id}`) : undefined}
                    />
                  );
                })}
              </Part>
            )}
          </div>
        </div>
      </div>
      {open === 'switch' && <Switcher at={seat.companyId} go={go} onClose={() => setOpen(null)} />}
      {open === 'leave' && (
        <Sheet title={`Step down from ${seat.name}?`} onClose={() => setOpen(null)} className='px-6'>
          <p className={cn('text-[15px] leading-[21px]', QUIET)}>
            Your access ends at once, and what you ordered stops. Pay ends too.
            {seat.vested > 0 && ` You keep ${Number((seat.vested * 100).toPrecision(2))}% of the shares.`} The
            board keeps the chair free for one day, in case you change your mind.
          </p>
          <Primary
            className='mt-5 w-full bg-[#b3261e]! text-white!'
            onClick={() => {
              setOpen(null);
              const done = hq?.seats.stepDown(seat.companyId);
              if (done && !done.ok) setTrouble(done.message);
            }}
          >
            Step down
          </Primary>
          <Quiet className='mt-3 w-full' onClick={() => setOpen(null)}>
            Stay
          </Quiet>
        </Sheet>
      )}
    </LookContext>
  );
}
