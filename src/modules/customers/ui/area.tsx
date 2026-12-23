import { useEffect, useState } from 'react';
import cn from 'clsx';
import { Check, Clock, FileText, Lock, RefreshCw, Upload, X } from 'lucide-react';
import { clock, MINUTE, useNow } from '@/kernel/clock';
import { mirror } from '@/mirror';
import { composeEmail } from '../engine/compose';
import { pickFiles } from '@/ui/file-picker';
import { describeSource, PayWith } from '@/ui/pay-with';
import { SimMark } from '@/ui/sim-mark';
import { areaAt, isPublicOffice } from '@/world/account-desk/address';
import { changeFile, isApproved, logLine, useFile } from '@/world/account-desk/files';
import { setAutopay } from '@/world/account-desk/bills';
import { handIn } from '@/world/account-desk/hand-in';
import { payInvoice, tellDesk } from '@/world/account-desk/settle';
import { playerEmail } from '@/world/comms';
import { usd } from '@/world/money';
import { playerName } from '@/world/player';
import { areas, useLook } from '../engine/look';
import type { CustomerFile, CustomerInvoice, Requirement } from '@/contracts/account-desk';
import type { Actor } from '@/contracts/actors';
import type { PaySource } from '@/contracts/money';
import type { CSSProperties, ReactNode } from 'react';

export interface CustomerAreaProps {
  url: string;
  onTitle: (text: string) => void;
  onNavigate: (url: string) => void;
}

const day = (at: number): string => new Date(at).toLocaleDateString('en-US', { dateStyle: 'medium' });

const STATUS: Record<CustomerFile['status'], string> = {
  open: 'Open',
  review: 'In review',
  approved: 'Approved',
  declined: 'Declined',
  frozen: 'On hold',
  closed: 'Closed'
};

const line = 'border-[color-mix(in_srgb,currentColor_16%,transparent)]';
const soft = 'opacity-65';

function Button({
  children,
  onClick,
  disabled,
  quiet
}: {
  children: ReactNode;
  /** Without it, it sends the form it is in. */
  onClick?: () => void;
  disabled?: boolean;
  quiet?: boolean;
}): React.JSX.Element {
  return (
    <button
      type={onClick ? 'button' : 'submit'}
      disabled={disabled}
      onClick={onClick}
      className={cn(
        'inline-flex min-h-11 cursor-pointer items-center justify-center gap-2 rounded-(--round) px-4 text-[15px] font-medium disabled:cursor-default disabled:opacity-45',
        quiet ? cn('border', line) : 'bg-(--accent) text-(--on-accent)'
      )}
    >
      {children}
    </button>
  );
}

const Section = ({
  title,
  id,
  children
}: {
  title: string;
  id?: string;
  children: ReactNode;
}): React.JSX.Element => (
  <section id={id} className={cn('border-t py-6', line)}>
    <h2 className='mb-3 text-[19px] font-semibold' style={{ fontFamily: 'var(--heading)' }}>
      {title}
    </h2>
    {children}
  </section>
);

const MARK = {
  missing: { icon: Clock, text: 'Still needed' },
  received: { icon: Clock, text: 'Received, being checked' },
  accepted: { icon: Check, text: 'Accepted' },
  rejected: { icon: X, text: 'Not accepted' }
};

/** For one point of the list, or for the case as a whole. */
async function upload(actorId: string, one?: Requirement): Promise<void> {
  const files = await pickFiles({ multiple: true, title: one?.text ?? 'Files for this case' });
  handIn(
    actorId,
    files.map(({ name, url, mime, sizeBytes }) => ({
      ...(one && { requirementId: one.id }),
      name,
      url,
      mime,
      sizeBytes
    })),
    'uploaded on the website'
  );
}

/** What is to be paid is paid under Invoices. Where nobody has written one yet, the player can ask for it. */
function Money({ one, file }: { one: Requirement; file: CustomerFile }): React.JSX.Element {
  const [asked, setAsked] = useState(false);
  if (file.invoices.some(({ status }) => status === 'open'))
    return (
      <div className='mt-2'>
        <Button
          quiet
          onClick={() => document.getElementById('invoices')?.scrollIntoView({ behavior: 'smooth' })}
        >
          Go to the invoice
        </Button>
      </div>
    );
  return (
    <div className='mt-2'>
      <Button
        quiet
        disabled={asked}
        onClick={() => {
          setAsked(true);
          logLine(file.actorId, 'player', `Asked for the invoice for ${one.text}`);
          tellDesk(
            file.actorId,
            `The customer pressed "Ask for the invoice" beside "${one.text}": they want to pay it and have nothing to pay. Issue the invoice now, with the whole amount.`,
            undefined,
            false,
            true
          );
        }}
      >
        {asked ? 'Invoice asked for' : 'Ask for the invoice'}
      </Button>
    </div>
  );
}

function Needed({ one, file }: { one: Requirement; file: CustomerFile }): React.JSX.Element {
  const { actorId } = file;
  const [writing, setWriting] = useState<string | null>(null);
  const { icon: Icon, text } = MARK[one.state];
  const wanted = one.state === 'missing' || one.state === 'rejected';
  return (
    <li className={cn('border-b py-3 last:border-0', line)}>
      <div className='flex items-start gap-3'>
        <Icon size={18} className='mt-0.5 shrink-0' aria-hidden />
        <div className='min-w-0 flex-1'>
          <p className='text-[15px] font-medium'>{one.text}</p>
          <p className={cn('text-[13px]', soft)}>
            {text}
            {one.from ? `, ${one.from}` : ''}
            {one.at ? `, ${day(one.at)}` : ''}
          </p>
          {one.why && <p className='mt-1 text-[13px]'>{one.why}</p>}
          {wanted && writing === null && one.kind !== 'money' && (
            <div className='mt-2 flex flex-wrap gap-2'>
              {one.kind === 'paper' && (
                <Button quiet onClick={() => void upload(actorId, one)}>
                  <Upload size={16} /> Upload
                </Button>
              )}
              <Button quiet onClick={() => setWriting('')}>
                {one.kind === 'website' ? 'Enter address' : 'Write an answer'}
              </Button>
            </div>
          )}
          {wanted && one.kind === 'money' && <Money one={one} file={file} />}
          {!wanted && one.kind === 'paper' && (
            <div className='mt-2'>
              <Button quiet onClick={() => void upload(actorId, one)}>
                <RefreshCw size={15} /> Replace
              </Button>
            </div>
          )}
          {writing !== null && (
            <form
              className='mt-2 grid gap-2'
              onSubmit={(event) => {
                event.preventDefault();
                if (!writing.trim()) return;
                handIn(
                  actorId,
                  [{ requirementId: one.id, name: 'answer', text: writing.trim() }],
                  'written on the website'
                );
                setWriting(null);
              }}
            >
              <textarea
                autoFocus
                aria-label={one.text}
                rows={one.kind === 'website' ? 1 : 3}
                value={writing}
                onChange={(event) => setWriting(event.target.value)}
                className={cn('w-full rounded-(--round) border bg-transparent px-3 py-2 text-[16px]', line)}
              />
              <div className='flex gap-2'>
                <Button>Send</Button>
                <Button quiet onClick={() => setWriting(null)}>
                  Cancel
                </Button>
              </div>
            </form>
          )}
        </div>
      </div>
    </li>
  );
}

function Invoice({ invoice, actorId }: { invoice: CustomerInvoice; actorId: string }): React.JSX.Element {
  const [source, setSource] = useState<PaySource | null>(null);
  const [paying, setPaying] = useState(false);
  const [error, setError] = useState<string | null>(null);
  const late = invoice.status === 'open' && invoice.dueAt < clock.now();
  return (
    <li className={cn('border-b py-3 last:border-0', line)}>
      <div className='flex items-baseline justify-between gap-3'>
        <p className='text-[15px] font-medium'>{invoice.text}</p>
        <p className='text-[15px] font-semibold tabular-nums'>{usd(invoice.amountCents)}</p>
      </div>
      <p className={cn('text-[13px]', soft)}>
        {invoice.number},{' '}
        {invoice.status === 'open'
          ? `${late ? 'overdue since' : 'due'} ${day(invoice.dueAt)}`
          : `${invoice.status}${invoice.paidAt ? ` ${day(invoice.paidAt)}` : ''}`}
      </p>
      {invoice.status === 'open' && !paying && (
        <div className='mt-2'>
          <Button onClick={() => setPaying(true)}>Pay</Button>
        </div>
      )}
      {invoice.status === 'open' && paying && (
        <div className='mt-3 grid gap-3'>
          <PayWith value={source} onChange={setSource} showBalance />
          {error && <p className='text-[13px] font-medium'>{error}</p>}
          <Button
            disabled={!source}
            onClick={() => {
              if (!source) return;
              const paid = payInvoice(actorId, invoice.id, source);
              if (!paid.ok) setError(paid.message);
            }}
          >
            Pay {usd(invoice.amountCents)}
          </Button>
        </div>
      )}
    </li>
  );
}

function AutoPay({ file }: { file: CustomerFile }): React.JSX.Element {
  const [choosing, setChoosing] = useState(false);
  const [source, setSource] = useState<PaySource | null>(file.autopay ?? null);
  const from = file.autopay && describeSource(file.autopay);
  const set = (next: PaySource | undefined): void => {
    setAutopay(file.actorId, next);
    setChoosing(false);
  };
  if (!choosing)
    return (
      <div className='mt-4 flex flex-wrap items-center justify-between gap-3'>
        <p className={cn('min-w-0 flex-1 text-[14px]', soft)}>
          {from ? `Paid by itself on the due date from ${from.title}` : 'Invoices are not paid by themselves'}
        </p>
        <Button quiet onClick={() => setChoosing(true)}>
          {from ? 'Change' : 'Turn on AutoPay'}
        </Button>
      </div>
    );
  return (
    <div className='mt-4 grid gap-3'>
      <PayWith value={source} onChange={setSource} showBalance />
      <div className='flex flex-wrap gap-2'>
        <Button disabled={!source} onClick={() => source && set(source)}>
          Pay from here
        </Button>
        <Button quiet onClick={() => (file.autopay ? set(undefined) : setChoosing(false))}>
          {file.autopay ? 'Turn off' : 'Cancel'}
        </Button>
      </div>
    </div>
  );
}

function Record({ file, actor }: { file: CustomerFile; actor: Actor }): React.JSX.Element {
  const office = isPublicOffice(actor);
  const notices = file.notices.filter(
    ({ dismissed, until }) => !dismissed && (!until || until > clock.now())
  );
  const terms = file.terms.filter(({ until }) => !until || until > clock.now());
  return (
    <>
      {notices.map((notice) => (
        <div key={notice.id} className={cn('mb-4 flex gap-3 rounded-(--round) border p-3 text-[14px]', line)}>
          <p className='flex-1'>{notice.text}</p>
          <button
            type='button'
            aria-label='Close'
            className='-m-2 grid size-10 cursor-pointer place-items-center'
            onClick={() =>
              changeFile(actor.id, (f) => {
                for (const one of f.notices) if (one.id === notice.id) one.dismissed = true;
              })
            }
          >
            <X size={16} />
          </button>
        </div>
      ))}
      <h1 className='text-[26px] leading-tight font-semibold' style={{ fontFamily: 'var(--heading)' }}>
        {file.subject}
      </h1>
      <dl className='my-5 grid grid-cols-2 gap-x-4 gap-y-3 text-[14px]'>
        {[
          ['Status', STATUS[file.status]],
          ...(isApproved(file) && file.status !== 'approved'
            ? [['Customer since', day(file.approvedAt ?? file.openedAt)]]
            : []),
          [office ? 'File number' : 'Customer number', file.number],
          [office ? 'About' : 'Customer', file.holder],
          ['Your contact', file.contact ? `${file.contact.name}, ${file.contact.role}` : actor.name],
          ...(file.status === 'review' && file.review ? [['Answer by', day(file.review.dueAt)]] : [])
        ].map(([label, value]) => (
          <div key={label} className='min-w-0'>
            <dt className={cn('text-[12px]', soft)}>{label}</dt>
            <dd className='font-medium break-words'>{value}</dd>
          </div>
        ))}
      </dl>
      {file.reason && <p className='mb-5 text-[15px]'>{file.reason}</p>}
      {file.requirements.length > 0 && (
        <Section title='What we need from you'>
          <ul>
            {file.requirements.map((one) => (
              <Needed key={one.id} one={one} file={file} />
            ))}
          </ul>
        </Section>
      )}
      {file.invoices.length > 0 && (
        <Section title='Invoices' id='invoices'>
          <ul>
            {[...file.invoices].reverse().map((one) => (
              <Invoice key={one.id} invoice={one} actorId={actor.id} />
            ))}
          </ul>
          <AutoPay file={file} />
        </Section>
      )}
      {terms.length > 0 && (
        <Section title='Your terms'>
          <dl className='grid gap-2 text-[14px]'>
            {terms.map(({ label, value, until }) => (
              <div key={label} className='flex justify-between gap-4'>
                <dt className={soft}>{label}</dt>
                <dd className='text-right font-medium'>
                  {value}
                  {until ? `, until ${day(until)}` : ''}
                </dd>
              </div>
            ))}
          </dl>
        </Section>
      )}
      {file.bookings.length > 0 && (
        <Section title='Kept for you'>
          <ul className='grid gap-2 text-[14px]'>
            {file.bookings.map(({ id, what, from, until }) => (
              <li key={id}>
                <span className='font-medium'>{what}</span>
                <span className={soft}>
                  , from {day(from)}
                  {until ? ` to ${day(until)}` : ''}
                </span>
              </li>
            ))}
          </ul>
        </Section>
      )}
      {file.log.length > 0 && (
        <Section title='History'>
          <ol className='grid gap-2 text-[14px]'>
            {file.log
              .slice(-12)
              .reverse()
              .map(({ at, text }, i) => (
                <li key={i} className='flex gap-3'>
                  <span className={cn('w-24 shrink-0', soft)}>{day(at)}</span>
                  <span className='min-w-0'>{text}</span>
                </li>
              ))}
          </ol>
        </Section>
      )}
      <div className={cn('flex flex-wrap gap-2 border-t py-6', line)}>
        <Button quiet onClick={() => void upload(actor.id)}>
          <FileText size={16} /> Send a file
        </Button>
        <Button quiet onClick={() => composeEmail(actor, file)}>
          Write to us
        </Button>
      </div>
    </>
  );
}

/** What the customer of an organisation sees behind "Sign in" on its website, in the colours and type of that website. */
export default function CustomerArea({
  url,
  onTitle,
  onNavigate
}: CustomerAreaProps): React.JSX.Element | null {
  useNow(MINUTE);
  const found = areaAt(url);
  const file = useFile(found?.actor.id);
  const host = new URL(url).hostname;
  const look = useLook(host);
  const { signedIn } = areas.use(({ signedIn: all }) => ({ signedIn: !!all[host] }));
  const actor = found?.actor;
  const office = !!actor && isPublicOffice(actor);
  const title = office ? 'Your file' : 'Customer area';
  useEffect(() => {
    if (actor) onTitle(`${title} - ${actor.name}`);
  }, [actor, title, onTitle]);
  if (!actor || !file) return null;
  const style = {
    background: look.background,
    color: look.text,
    fontFamily: look.font,
    '--accent': look.accent,
    '--on-accent': look.accentText,
    '--round': look.radius,
    '--heading': look.headingFont
  } as CSSProperties;
  return (
    <div className='h-full overflow-y-auto' style={style} data-page-title={`${title} - ${actor.name}`}>
      <header className={cn('flex h-16 items-center gap-3 border-b px-5', line)}>
        <button
          type='button'
          onClick={() => onNavigate(`https://${host}/`)}
          className='flex min-w-0 cursor-pointer items-center gap-2.5 text-[17px] font-semibold'
          style={{ fontFamily: 'var(--heading)' }}
        >
          <img
            alt=''
            src={mirror.faviconUrl(host.replace(/^www\./, ''), 64)}
            className='size-6 shrink-0 object-contain'
            onError={(event) => (event.currentTarget.hidden = true)}
          />
          <span className='truncate'>{actor.name}</span>
        </button>
        {actor.real && <SimMark provenance='simulated' />}
        {signedIn && (
          <button
            type='button'
            className='ml-auto min-h-11 cursor-pointer text-[14px] whitespace-nowrap'
            onClick={() => areas.set((s) => void delete s.signedIn[host])}
          >
            Sign out
          </button>
        )}
      </header>
      <main className='mx-auto max-w-2xl px-5 pt-6 pb-16'>
        {signedIn ? (
          <Record file={file} actor={actor} />
        ) : (
          <div className='mx-auto grid max-w-sm gap-4 pt-8'>
            <Lock size={22} aria-hidden />
            <h1 className='text-[26px] leading-tight font-semibold' style={{ fontFamily: 'var(--heading)' }}>
              {title}
            </h1>
            <p className={cn('text-[15px]', soft)}>
              {office ? 'File' : 'Customer'} {file.number}, {file.holder}
            </p>
            <Button onClick={() => areas.set((s) => void (s.signedIn[host] = true))}>
              Continue as {file.email ?? playerEmail()?.email ?? playerName()}
            </Button>
          </div>
        )}
      </main>
    </div>
  );
}
