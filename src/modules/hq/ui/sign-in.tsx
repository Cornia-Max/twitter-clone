import { useState } from 'react';
import cn from 'clsx';
import { ChevronRight, Lock } from 'lucide-react';
import { clock } from '@/kernel/clock';
import { checkCode, codeWaits, sendCode } from '@/world/accounts';
import { getPlayer, playerName } from '@/world/player';
import { getSeat } from '@/world/seats';
import { timeAgo } from '@/ui/format';
import { workAddress } from '../engine/opening';
import { edit, keyOf, logged, ownersPart, parentFor, runs, SESSION } from '../engine/state';
import { FirmLogo } from './logo';
import { accentOf, Button, Field, HOVER, LINE, QUIET } from './kit';
import type { ReactNode } from 'react';
import type { Firm } from '../engine/state';

export function Frame({
  children,
  accent = '#3b5bdb'
}: {
  children: ReactNode;
  accent?: string;
}): React.JSX.Element {
  return (
    <div
      style={accentOf(accent)}
      className='h-full overflow-y-auto bg-[#f3f4f6] font-sans text-[13px] text-[#1b1d21] @container/console dark:bg-[#101113] dark:text-[#e8eaed]'
    >
      <div className='flex min-h-full flex-col items-center px-4 pt-[12cqh] pb-8 @max-[40rem]/console:pt-10'>
        {children}
      </div>
    </div>
  );
}

const Card = ({ children }: { children: ReactNode }): React.JSX.Element => (
  <div className={cn('w-full max-w-[380px] rounded-[9px] border bg-white p-6 dark:bg-[#1a1c20]', LINE)}>
    {children}
  </div>
);

/** Single sign-on: a work address, then a code on the owner's phone. There is no password anywhere. */
export function SignIn({ firm }: { firm: Firm }): React.JSX.Element {
  const service = `hq:${firm.id}`;
  const [step, setStep] = useState<'who' | 'code'>(codeWaits(service) ? 'code' : 'who');
  const [email, setEmail] = useState(workAddress(firm));
  const [code, setCode] = useState('');
  const [error, setError] = useState('');
  const send = (): void => sendCode(service, { label: `${firm.name} SSO` });

  function who(event: React.FormEvent): void {
    event.preventDefault();
    const typed = email.trim().toLowerCase();
    if (!typed.endsWith(`@${firm.domain}`)) return setError(`Use your @${firm.domain} address.`);
    if (typed !== workAddress(firm))
      return setError(`${typed} is not in the directory. Your account is ${workAddress(firm)}.`);
    setError('');
    send();
    setStep('code');
  }
  function verify(event: React.FormEvent): void {
    event.preventDefault();
    const result = checkCode(service, code);
    if (result !== 'ok')
      return setError(
        result === 'wrong' ? 'That code is not right.' : 'That code has run out. Send a new one.'
      );
    edit(firm.id, (f) => void (f.signedInUntil = clock.now() + SESSION));
    logged(firm.id, playerName(), 'Signed in');
  }

  return (
    <Frame accent={firm.accent}>
      <Card>
        <div className='mb-5 flex items-center gap-2.5'>
          <FirmLogo firm={firm} size={30} />
          <div className='min-w-0 leading-tight'>
            <div className='truncate text-[15px] font-semibold'>{firm.tool}</div>
            <div className={cn('truncate text-[12px]', QUIET)}>{firm.name} single sign-on</div>
          </div>
        </div>
        {step === 'who' ? (
          <form onSubmit={who} className='space-y-4' noValidate>
            <Field
              label='Work email'
              type='email'
              value={email}
              onChange={(e) => setEmail(e.target.value)}
              error={error}
              autoComplete='off'
            />
            <Button type='submit' look='main' className='w-full'>
              Continue
            </Button>
          </form>
        ) : (
          <form onSubmit={verify} className='space-y-4' noValidate>
            <p className={QUIET}>
              We sent a code by text to the phone ending in{' '}
              {(getPlayer()?.phone ?? '').slice(-4) || 'your number'}.
            </p>
            <Field
              label='Code'
              inputMode='numeric'
              autoComplete='one-time-code'
              maxLength={7}
              value={code}
              onChange={(e) => {
                setCode(e.target.value);
                setError('');
              }}
              error={error}
              autoFocus
            />
            <Button
              type='submit'
              look='main'
              className='w-full'
              disabled={code.replace(/\D/g, '').length < 6}
            >
              Sign in
            </Button>
            <div className='flex justify-between'>
              <Button look='ghost' className='pl-0' onClick={() => setStep('who')}>
                Back
              </Button>
              <Button
                look='ghost'
                className='pr-0'
                onClick={() => {
                  setCode('');
                  setError('');
                  send();
                }}
              >
                Send a new code
              </Button>
            </div>
          </form>
        )}
      </Card>
      <p className={cn('mt-4 max-w-[380px] text-center text-[12px] text-pretty', QUIET)}>
        For staff and owners of {firm.name}. What you open and change is written to the access log.
      </p>
    </Frame>
  );
}

/** The app asks which organisation; only those the player runs are in the directory. */
export function ChooseFirm({
  firms,
  onOpen
}: {
  firms: Firm[];
  onOpen: (key: string) => void;
}): React.JSX.Element {
  const [address, setAddress] = useState('');
  const [error, setError] = useState('');
  const open = firms.filter(({ id }) => runs(id));
  return (
    <Frame>
      <Card>
        <h1 className='mb-1 text-[17px] font-semibold'>
          {open.length ? 'Your companies' : 'Sign in to a company'}
        </h1>
        <p className={cn('mb-4', QUIET)}>
          {open.length
            ? 'Each company has its own console.'
            : 'Admin opens the internal console of a company you control: one you bought, one that made you its head, or your own.'}
        </p>
        {open.length > 0 && (
          <ul className={cn('mb-4 overflow-hidden rounded-[6px] border', LINE)}>
            {open.map((firm) => (
              <li key={firm.id} className={cn('border-b last:border-b-0', LINE)}>
                <button
                  type='button'
                  onClick={() => onOpen(keyOf(firm))}
                  className={cn('flex w-full items-center gap-3 px-3 py-2.5 text-left', HOVER)}
                >
                  <FirmLogo firm={firm} size={28} />
                  <span className='min-w-0 flex-1'>
                    <span className='block truncate font-medium'>{firm.name}</span>
                    <span className={cn('block truncate text-[12px]', QUIET)}>
                      {firm.domain ? `admin.${firm.domain}` : 'No domain yet'} ·{' '}
                      {getSeat(firm.id)?.title ??
                        (parentFor(firm)
                          ? `Belongs to ${parentFor(firm)!.name}`
                          : `${(ownersPart(firm) * 100).toFixed(ownersPart(firm) === 1 ? 0 : 1)}% yours`)}
                    </span>
                  </span>
                  <ChevronRight size={16} className={QUIET} />
                </button>
              </li>
            ))}
          </ul>
        )}
        <form
          onSubmit={(event) => {
            event.preventDefault();
            const key = address
              .trim()
              .toLowerCase()
              .replace(/^https?:\/\//, '')
              .replace(/^admin\./, '')
              .replace(/\/.*$/, '');
            const firm = firms.find(({ domain }) => domain === key);
            if (firm) onOpen(keyOf(firm));
            else setError(key ? `You have no account at ${key}.` : 'Enter the address of the company.');
          }}
          className='space-y-3'
          noValidate
        >
          <Field
            label='Company address'
            placeholder='company.com'
            value={address}
            autoCapitalize='none'
            autoCorrect='off'
            onChange={(e) => {
              setAddress(e.target.value);
              setError('');
            }}
            error={error}
          />
          <Button type='submit' look={open.length ? 'plain' : 'main'} className='w-full'>
            Continue
          </Button>
        </form>
      </Card>
    </Frame>
  );
}

export function Closed({ firm, onLeave }: { firm: Firm; onLeave?: () => void }): React.JSX.Element {
  return (
    <Frame accent={firm.accent}>
      <Card>
        <div className='mb-4 flex items-center gap-2.5'>
          <FirmLogo firm={firm} size={30} />
          <span className='text-[15px] font-semibold'>{firm.tool}</span>
        </div>
        <h1 className='mb-1 flex items-center gap-1.5 text-[15px] font-semibold'>
          <Lock size={15} /> Your access has ended
        </h1>
        <p className={QUIET}>
          {firm.endReason}
          {firm.endedAt ? `, ${timeAgo(firm.endedAt, { style: 'long' })}` : ''}. The account{' '}
          {workAddress(firm)} was closed. Questions go to{' '}
          {firm.domain ? `it-support@${firm.domain}` : 'the company'}.
        </p>
        {onLeave && (
          <Button className='mt-4' onClick={onLeave}>
            Your companies
          </Button>
        )}
      </Card>
    </Frame>
  );
}

export function NoAccess({ host }: { host: string }): React.JSX.Element {
  return (
    <Frame>
      <Card>
        <h1 className='mb-1 flex items-center gap-1.5 text-[15px] font-semibold'>
          <Lock size={15} /> Staff only
        </h1>
        <p className={QUIET}>{host} is an internal system. You have no account here.</p>
      </Card>
    </Frame>
  );
}
