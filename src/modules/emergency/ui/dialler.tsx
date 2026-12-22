import { useEffect, useRef, useState } from 'react';
import cn from 'clsx';
import { ArrowLeft, ChevronRight, Delete, Grip, IdCard, Phone } from 'lucide-react';
import { tryService } from '@/kernel/services';
import { SECOND } from '@/kernel/clock';
import { os } from '@/os/api';
import { useMetrics } from '@/os/shell/metrics';
import { StatusIcons } from '@/os/shell/status-icons';
import { clockTime, useMinute } from '@/os/shell/time';
import { Overlay } from '@/os/surface';
import { SimulatedEmergency } from '@/ui/real-help';
import { forcesText } from '@/world/emergency-numbers';
import { playerName, usePlayer } from '@/world/player';
import { emergency } from '../engine/state';
import { ForceIcon, TAP } from './parts';
import type {} from '@/contracts/system';

/** The dialler Android opens from the locked screen: a few numbers, and what a medic needs to know. */
export default function EmergencyDialler({ close }: { close: () => void }): React.JSX.Element {
  const { statusBar } = useMetrics();
  const [page, setPage] = useState<'numbers' | 'pad' | 'info'>('numbers');
  const [note, setNote] = useState('');
  const minute = useMinute();

  const call = (number: string): void => {
    const radio = os.get().quick.airplane;
    if (radio) setNote('Turning on radio…');
    setTimeout(
      () => {
        const problem = tryService('calls')?.dial(number);
        if (problem) setNote(problem);
        else close();
      },
      radio ? 1.4 * SECOND : 0
    );
  };

  return (
    <Overlay>
      <div
        role='dialog'
        aria-label='Emergency dialer'
        className='dark @container absolute inset-0 flex flex-col overflow-hidden bg-[radial-gradient(130%_70%_at_50%_0%,#4a1f24,#17181c_70%)] font-google text-white [color-scheme:dark]'
        style={{ paddingTop: statusBar }}
      >
        <div
          className='pointer-events-none absolute inset-x-0 top-0 flex items-end justify-between px-6 pb-1.5 text-[14px] leading-none font-medium [--status-inverse:#111]'
          style={{ height: statusBar }}
        >
          {clockTime(minute)}
          <StatusIcons />
        </div>
        {page === 'info' ? (
          <Information back={() => setPage('numbers')} />
        ) : page === 'pad' ? (
          <Pad call={call} back={() => setPage('numbers')} note={note} clear={() => setNote('')} />
        ) : (
          <Numbers
            call={call}
            note={note}
            close={close}
            pad={() => {
              setNote('');
              setPage('pad');
            }}
            info={() => setPage('info')}
          />
        )}
      </div>
    </Overlay>
  );
}

function Numbers({
  call,
  close,
  pad,
  info,
  note
}: {
  call: (number: string) => void;
  close: () => void;
  pad: () => void;
  info: () => void;
  note: string;
}): React.JSX.Element {
  const numbers = tryService('emergency')?.numbers() ?? [];
  const [sure, setSure] = useState('');
  useEffect(() => {
    if (!sure) return;
    const timer = setTimeout(() => setSure(''), 5 * SECOND);
    return () => clearTimeout(timer);
  }, [sure]);
  return (
    <>
      <div className='min-h-0 flex-1 overflow-y-auto px-5 pt-3'>
        <div className='mx-auto max-w-[30rem]'>
          <button
            type='button'
            onClick={info}
            className={cn(
              'flex min-h-16 w-full items-center gap-4 rounded-[24px] bg-white/12 px-5 text-left',
              TAP
            )}
          >
            <IdCard size={24} aria-hidden className='shrink-0' />
            <span className='min-w-0 flex-1'>
              <span className='block text-[16px] font-medium'>Emergency information</span>
              <span className='block truncate text-[13px] text-white/75'>{playerName()}</span>
            </span>
            <ChevronRight size={20} aria-hidden />
          </button>
          <SimulatedEmergency dark what='phone' className='mt-3' />
          <h1 className='mt-8 text-center text-[26px]'>Emergency numbers</h1>
          <p role='status' className='mt-1 mb-5 min-h-5 text-center text-[14px] text-white/80'>
            {note || (sure ? `Tap again to call ${sure}` : 'Tap a number twice to call it')}
          </p>
          <ul className='space-y-2.5'>
            {numbers.map(({ number, forces, forwards }) => (
              <li key={number}>
                <button
                  type='button'
                  aria-label={
                    sure === number ? `Tap again to call ${number}` : `${number}, ${forcesText(forces)}`
                  }
                  onClick={() => (sure === number ? call(number) : setSure(number))}
                  className={cn(
                    'flex min-h-20 w-full items-center gap-4 rounded-[28px] px-5 text-left',
                    sure === number ? 'bg-[#c5221f]' : 'bg-white/12',
                    TAP
                  )}
                >
                  {sure === number ? (
                    <span className='grid size-10 shrink-0 place-items-center rounded-full bg-white text-[#c5221f]'>
                      <Phone size={20} fill='currentColor' aria-hidden />
                    </span>
                  ) : (
                    <ForceIcon force={forces[0]} />
                  )}
                  <span className='min-w-0'>
                    <span className='block text-[24px] leading-7 font-medium tabular-nums'>{number}</span>
                    <span className='block text-[14px] text-white/80'>
                      {sure === number
                        ? 'Tap again to call'
                        : forwards
                          ? 'Any emergency, put through'
                          : forcesText(forces)}
                    </span>
                  </span>
                </button>
              </li>
            ))}
          </ul>
        </div>
      </div>
      <div className='flex shrink-0 items-center justify-between px-6 pt-4 pb-9'>
        <button
          type='button'
          onClick={close}
          className={cn('min-h-11 rounded-full px-4 text-[14px] font-medium', TAP)}
        >
          Back
        </button>
        <button
          type='button'
          aria-label='Emergency dialpad'
          onClick={pad}
          className={cn('grid size-16 place-items-center rounded-full bg-[#ff8a80] text-[#3b0806]', TAP)}
        >
          <Grip size={26} />
        </button>
        <span className='w-[68px]' />
      </div>
    </>
  );
}

function Pad({
  call,
  back,
  note,
  clear
}: {
  call: (number: string) => void;
  back: () => void;
  note: string;
  clear: () => void;
}): React.JSX.Element {
  const [typed, setTyped] = useState('');
  const [problem, setProblem] = useState('');
  const root = useRef<HTMLDivElement>(null);
  useEffect(() => root.current?.focus({ preventScroll: true }), []);
  const press = (key: string): void => {
    setProblem('');
    clear();
    setTyped((now) => (now + key).slice(0, 18));
  };
  const dial = (): void => {
    if (!typed) return setProblem("Can't call. Dial an emergency number.");
    if (!tryService('emergency')?.line(typed)) {
      setProblem(
        tryService('emergency')?.refusal(typed) ?? `Can't call. ${typed} is not an emergency number.`
      );
      setTyped('');
      return;
    }
    call(typed);
  };
  return (
    <div
      ref={root}
      tabIndex={-1}
      className='flex min-h-0 flex-1 flex-col outline-none'
      onKeyDown={(event) => {
        if (/^[\d*#]$/.test(event.key)) press(event.key);
        else if (event.key === 'Backspace') setTyped(typed.slice(0, -1));
        else if (event.key === 'Enter' && event.target === event.currentTarget) dial();
      }}
    >
      <div className='flex min-h-0 flex-1 flex-col overflow-y-auto px-6'>
        <button
          type='button'
          aria-label='Back'
          onClick={back}
          className={cn('-ml-3 grid size-12 shrink-0 place-items-center rounded-full', TAP)}
        >
          <ArrowLeft size={24} />
        </button>
        <SimulatedEmergency dark what='phone' />
        <h1 className='mt-6 text-center text-[20px]'>Emergency Dialpad</h1>
        <p
          aria-label='Number'
          className='mt-3 min-h-14 truncate text-center text-[44px] leading-14 font-light tabular-nums'
        >
          {typed}
        </p>
        <p
          role='status'
          className='mx-auto mb-3 min-h-10 max-w-[24rem] text-center text-[14px] text-[#ffb4ab]'
        >
          {problem || note}
        </p>
      </div>
      <div className='mx-auto grid w-full max-w-[22rem] shrink-0 grid-cols-3 gap-2.5 px-6 pb-9'>
        {[...'123456789*0#'].map((key) => (
          <button
            key={key}
            type='button'
            onClick={() => press(key)}
            className={cn('h-14 rounded-full bg-white/12 text-[26px] active:rounded-2xl', TAP)}
          >
            {key}
          </button>
        ))}
        <span />
        <button
          type='button'
          aria-label='Call'
          onClick={dial}
          className={cn('mt-1 grid h-16 place-items-center rounded-full bg-[#c5221f]', TAP)}
        >
          <Phone size={26} fill='currentColor' aria-hidden />
        </button>
        <button
          type='button'
          aria-label='Delete'
          onClick={() => setTyped(typed.slice(0, -1))}
          className={cn('mt-1 grid h-16 place-items-center rounded-full', !typed && 'invisible', TAP)}
        >
          <Delete size={24} />
        </button>
      </div>
    </div>
  );
}

function Information({ back }: { back: () => void }): React.JSX.Element {
  const { card, contacts } = emergency.use();
  const me = usePlayer();
  const rows: [string, string][] = [
    ['Name', playerName()],
    ['Home address', card.address],
    ['Blood type', card.bloodType],
    ['Allergies', card.allergies],
    ['Medications', card.medications],
    ['Medical notes', card.notes],
    ['Organ donor', card.organDonor],
    ['Phone', me?.phone ?? '']
  ];
  const bare = !Object.values(card).some(Boolean) && !contacts.length;
  return (
    <div className='min-h-0 flex-1 overflow-y-auto px-5 pb-10'>
      <div className='mx-auto max-w-[30rem]'>
        <button
          type='button'
          aria-label='Back'
          onClick={back}
          className={cn('-ml-2 grid size-12 place-items-center rounded-full', TAP)}
        >
          <ArrowLeft size={24} />
        </button>
        <h1 className='mb-4 text-[28px]'>Emergency information</h1>
        <dl className='divide-y divide-white/12 rounded-[24px] bg-white/10 px-5'>
          {rows
            .filter(([, value]) => value)
            .map(([label, value]) => (
              <div key={label} className='py-3'>
                <dt className='text-[13px] text-white/70'>{label}</dt>
                <dd className='text-[17px] break-words'>{value}</dd>
              </div>
            ))}
        </dl>
        {contacts.length > 0 && (
          <>
            <h2 className='mt-6 mb-2 text-[14px] text-white/75'>Emergency contacts</h2>
            <ul className='divide-y divide-white/12 rounded-[24px] bg-white/10 px-5'>
              {contacts.map(({ name, phone }) => (
                <li key={phone} className='py-3'>
                  <span className='block text-[17px]'>{name}</span>
                  <span className='block text-[14px] text-white/75 tabular-nums'>{phone}</span>
                </li>
              ))}
            </ul>
          </>
        )}
        {bare && (
          <p className='mt-4 px-2 text-[14px] leading-5 text-white/75'>
            Add your blood type, allergies and contacts in the Safety app. Then a medic can read them here
            without your PIN.
          </p>
        )}
      </div>
    </div>
  );
}
