import { useEffect, useRef, useState } from 'react';
import cn from 'clsx';
import {
  ArrowLeft,
  Asterisk,
  ChevronRight,
  ClipboardPlus,
  FileText,
  Phone,
  Plus,
  Trash2,
  UsersRound
} from 'lucide-react';
import { clock, MINUTE, SECOND, useNow } from '@/kernel/clock';
import { tryService } from '@/kernel/services';
import { openApp, toast } from '@/os/api';
import { Dialog } from '@/ui/dialog';
import { SimulatedEmergency } from '@/ui/real-help';
import { actors } from '@/world/actors';
import { inHomeTime } from '@/world/brief';
import { sendSms } from '@/world/comms';
import { FORCE_NAME, forcesText } from '@/world/emergency-numbers';
import { playerName } from '@/world/player';
import { emergency } from '../engine/state';
import { here } from '../engine/where';
import { ForceIcon, TAP } from './parts';
import type { ReactNode } from 'react';
import type { SurfaceProps } from '@/contracts/module';
import type { Case, MedicalCard, Unit } from '../engine/state';

const when = (at: number): string =>
  inHomeTime(at, { weekday: 'short', month: 'short', day: 'numeric', hour: 'numeric', minute: '2-digit' });

/** Google's Safety app, plus what came of the player's own calls for help. */
export default function Safety({ path, navigate, back }: SurfaceProps): React.JSX.Element {
  const [, page = '', id = ''] = path.split('?')[0].split('/');
  return (
    <div className='flex h-full flex-col overflow-hidden bg-[#f8f9fd] font-google text-[#1b1b1f] [color-scheme:light] dark:bg-[#121316] dark:text-[#e4e2e6] dark:[color-scheme:dark]'>
      {page === 'medical' ? (
        <Medical back={back} />
      ) : page === 'contacts' ? (
        <Contacts back={back} />
      ) : page === 'sos' ? (
        <Sos back={back} />
      ) : page === 'case' ? (
        <CasePage id={id} back={back} />
      ) : (
        <Home navigate={navigate} />
      )}
    </div>
  );
}

function Page({
  title,
  back,
  children
}: {
  title: string;
  back?: () => void;
  children: ReactNode;
}): React.JSX.Element {
  return (
    <>
      <header className='flex h-16 shrink-0 items-center gap-1 px-2'>
        {back ? (
          <button
            type='button'
            aria-label='Back'
            onClick={back}
            className={cn('grid size-12 place-items-center rounded-full', TAP)}
          >
            <ArrowLeft size={24} />
          </button>
        ) : (
          <span className='w-3' />
        )}
        <h1 className='truncate text-[22px]'>{title}</h1>
      </header>
      <div className='min-h-0 flex-1 overflow-y-auto px-4 pb-8'>
        <div className='mx-auto max-w-[40rem]'>{children}</div>
      </div>
    </>
  );
}

const CARD = 'rounded-[24px] bg-white dark:bg-[#1e1f24]';
const SUB = 'text-[14px] text-[#45464f] dark:text-[#c6c5d0]';

function Row({
  icon,
  title,
  text,
  onClick
}: {
  icon: ReactNode;
  title: string;
  text: string;
  onClick: () => void;
}): React.JSX.Element {
  return (
    <button
      type='button'
      onClick={onClick}
      className={cn('flex min-h-[72px] w-full items-center gap-4 rounded-[24px] px-4 py-3 text-left', TAP)}
    >
      {icon}
      <span className='min-w-0 flex-1'>
        <span className='line-clamp-3 text-[16px] font-medium'>{title}</span>
        <span className={cn('line-clamp-2', SUB)}>{text}</span>
      </span>
      <ChevronRight size={20} aria-hidden className='shrink-0 opacity-60' />
    </button>
  );
}
const Dot = ({ children }: { children: ReactNode }): React.JSX.Element => (
  <span
    aria-hidden
    className='grid size-10 shrink-0 place-items-center rounded-full bg-[#dbe1ff] text-[#00174b] dark:bg-[#334578] dark:text-[#dbe1ff]'
  >
    {children}
  </span>
);

const title = (one: Case): string =>
  one.what || (one.belief === 'prank' ? 'Call without an emergency' : 'Call without words');

function Home({ navigate }: Pick<SurfaceProps, 'navigate'>): React.JSX.Element {
  const { cases, card, contacts } = emergency.use();
  useNow(10 * SECOND);
  const filled = Object.values(card).filter(Boolean).length;
  return (
    <Page title='Safety'>
      <div className={cn(CARD, 'p-2')}>
        <Row
          icon={
            <span
              aria-hidden
              className='grid size-10 shrink-0 place-items-center rounded-full bg-[#c5221f] text-white'
            >
              <Asterisk size={24} />
            </span>
          }
          title='Emergency SOS'
          text='Call for help and tell your contacts where you are'
          onClick={() => navigate('/sos')}
        />
      </div>
      <h2 className={cn('px-4 pt-6 pb-2 font-medium', SUB)}>Your info</h2>
      <div className={cn(CARD, 'p-2')}>
        <Row
          icon={
            <Dot>
              <ClipboardPlus size={21} />
            </Dot>
          }
          title='Medical information'
          text={
            filled
              ? [card.bloodType, card.allergies && `Allergies: ${card.allergies}`]
                  .filter(Boolean)
                  .join(' · ') || 'Added'
              : 'Blood type, allergies, medication'
          }
          onClick={() => navigate('/medical')}
        />
        <Row
          icon={
            <Dot>
              <UsersRound size={21} />
            </Dot>
          }
          title='Emergency contacts'
          text={contacts.length ? contacts.map(({ name }) => name).join(', ') : 'Nobody added'}
          onClick={() => navigate('/contacts')}
        />
      </div>
      <h2 className={cn('px-4 pt-6 pb-2 font-medium', SUB)}>Your calls and reports</h2>
      {cases.length ? (
        <ul className={cn(CARD, 'p-2')}>
          {cases.map((one) => (
            <li key={one.id}>
              <Row
                icon={
                  one.units[0] ? (
                    <ForceIcon force={one.units[0].force} />
                  ) : (
                    <Dot>
                      <Phone size={19} />
                    </Dot>
                  )
                }
                title={title(one)}
                text={`${when(one.openedAt)} · ${one.dialled} · ${stateOf(one)}`}
                onClick={() => navigate(`/case/${one.id}`)}
              />
            </li>
          ))}
        </ul>
      ) : (
        <p className={cn('px-4', SUB)}>When you call an emergency number, what came of it is kept here.</p>
      )}
      <SimulatedEmergency what='phone' className='mt-6' />
    </Page>
  );
}

const minutes = (unit: Unit): string => {
  const left = Math.ceil((unit.arrivesAt - clock.now()) / MINUTE);
  return left > 90
    ? `in about ${Math.round(left / 60)} hours`
    : left > 1
      ? `in about ${left} min`
      : 'any moment now';
};

function stateOf(one: Case): string {
  if (one.units.some(({ status }) => status === 'there')) return 'They are there';
  const coming = one.units.find(({ status }) => status === 'on_the_way');
  if (coming) return `${coming.name} on the way`;
  if (one.report) return `Report ${one.report.ref}`;
  return one.status === 'open' ? 'Open' : 'Closed';
}

function CasePage({ id, back }: { id: string; back: () => void }): React.JSX.Element {
  const one = emergency.use((s) => ({ one: s.cases.find((other) => other.id === id) })).one;
  useNow(5 * SECOND);
  if (!one)
    return (
      <Page title='Report' back={back}>
        <p className={cn('px-4 pt-6', SUB)}>This report is no longer on the phone.</p>
      </Page>
    );
  return (
    <Page title={one.report ? `Report ${one.report.ref}` : `Call to ${one.dialled}`} back={back}>
      <section className={cn(CARD, 'p-5')}>
        <p className='text-[18px] leading-6 font-medium'>{title(one)}</p>
        <p className={cn('mt-1', SUB)}>
          {when(one.openedAt)} · {one.place.name}
          {one.place.address && one.place.address !== one.place.name ? `, ${one.place.address}` : ''}
        </p>
        <p className={cn('mt-1', SUB)}>File number {one.number}</p>
        {one.report && <p className='mt-3 text-[15px] leading-6'>{one.report.text}</p>}
      </section>
      {one.units.length > 0 && (
        <ul className={cn(CARD, 'mt-3 divide-y divide-black/8 px-5 dark:divide-white/10')}>
          {one.units.map((unit) => (
            <li key={unit.id} className='flex items-center gap-4 py-4'>
              <ForceIcon force={unit.force} />
              <span className='min-w-0'>
                <span className='block text-[16px] font-medium'>{unit.name}</span>
                <span className={cn('block', SUB)}>
                  {unit.status === 'on_the_way'
                    ? `On the way${unit.from.name ? ` from ${unit.from.name}` : ''}, ${minutes(unit)}`
                    : unit.status === 'there'
                      ? 'There now'
                      : unit.status === 'called_off'
                        ? 'Called off'
                        : `Was there: ${unit.crew.map(({ rank, name, badge }) => `${rank} ${name} (${badge})`).join(', ')}`}
                </span>
              </span>
            </li>
          ))}
        </ul>
      )}
      {one.log.length > 0 && (
        <ol className={cn(CARD, 'mt-3 space-y-3 p-5')}>
          {one.log.map(({ at, text }, i) => (
            <li key={i} className='text-[15px] leading-5'>
              <span className={cn('block text-[13px]', SUB)}>{when(at)}</span>
              {text}
            </li>
          ))}
        </ol>
      )}
      <div className='mt-4 flex flex-wrap gap-2'>
        <Pill onClick={() => dial(one.dialled)} icon={<Phone size={18} />}>
          {`Call ${one.dialled} again`}
        </Pill>
        {one.units.some(({ status }) => status === 'there' || status === 'on_the_way') && (
          <Pill onClick={() => openApp('outside')}>Show on the map</Pill>
        )}
        {one.report && (
          <Pill
            icon={<FileText size={18} />}
            onClick={() =>
              void navigator.clipboard?.writeText(one.report?.ref ?? '').then(() => toast('Number copied'))
            }
          >
            Copy report number
          </Pill>
        )}
      </div>
    </Page>
  );
}

function Pill({
  children,
  icon,
  onClick
}: {
  children: string;
  icon?: ReactNode;
  onClick: () => void;
}): React.JSX.Element {
  return (
    <button
      type='button'
      onClick={onClick}
      className={cn(
        'flex min-h-11 items-center gap-2 rounded-full bg-[#dbe1ff] px-5 text-[14px] font-medium text-[#00174b] dark:bg-[#334578] dark:text-[#dbe1ff]',
        TAP
      )}
    >
      {icon}
      {children}
    </button>
  );
}

function dial(number: string): void {
  const problem = tryService('calls')?.dial(number);
  if (problem) toast(problem);
}

/* ------------------------------------------------------ your info ------------------------------------------------- */

const BLOOD = ['', 'O+', 'O−', 'A+', 'A−', 'B+', 'B−', 'AB+', 'AB−'];
const FIELD =
  'mt-1 block min-h-12 w-full rounded-xl border border-[#757680] bg-transparent px-4 py-3 text-[16px] outline-none focus:border-2 focus:border-[#4059a9] dark:border-[#90909a] dark:focus:border-[#b6c4ff]';

function Medical({ back }: { back: () => void }): React.JSX.Element {
  const { card } = emergency.use();
  const set = (key: keyof MedicalCard, value: string): void =>
    emergency.set((s) => void Object.assign(s.card, { [key]: value.slice(0, 300) }));
  const texts: [keyof MedicalCard, string][] = [
    ['allergies', 'Allergies'],
    ['medications', 'Medications'],
    ['address', 'Address'],
    ['notes', 'Medical notes']
  ];
  return (
    <Page title='Medical information' back={back}>
      <p className={cn('px-1 pb-4', SUB)}>
        Everybody who picks up your phone can read this without your PIN. An ambulance crew sees it, too. Only
        for this game: write nothing here that is private in real life.
      </p>
      <div className={cn(CARD, 'space-y-5 p-5')}>
        <label className='block text-[14px]'>
          Blood type
          <select
            value={card.bloodType}
            onChange={(event) => set('bloodType', event.target.value)}
            className={FIELD}
          >
            {BLOOD.map((type) => (
              <option key={type} value={type}>
                {type || 'Unknown'}
              </option>
            ))}
          </select>
        </label>
        {texts.map(([key, label]) => (
          <label key={key} className='block text-[14px]'>
            {label}
            <input value={card[key]} onChange={(event) => set(key, event.target.value)} className={FIELD} />
          </label>
        ))}
        <label className='block text-[14px]'>
          Organ donor
          <select
            value={card.organDonor}
            onChange={(event) => set('organDonor', event.target.value)}
            className={FIELD}
          >
            {['', 'Yes', 'No'].map((value) => (
              <option key={value} value={value}>
                {value || 'Unknown'}
              </option>
            ))}
          </select>
        </label>
      </div>
    </Page>
  );
}

function Contacts({ back }: { back: () => void }): React.JSX.Element {
  const { contacts } = emergency.use();
  const byId = actors.use((s) => s.byId);
  const [adding, setAdding] = useState(false);
  const known = Object.values(byId)
    .filter(
      ({ kind, handles, relation }) =>
        (kind === 'persona' || kind === 'public_figure') &&
        handles.phone &&
        relation.familiarity >= 12 &&
        !contacts.some(({ phone }) => phone === handles.phone)
    )
    .sort((a, b) => b.relation.familiarity - a.relation.familiarity)
    .slice(0, 40);
  return (
    <Page title='Emergency contacts' back={back}>
      <p className={cn('px-1 pb-4', SUB)}>
        They get a text with the place where you are when you start Emergency SOS.
      </p>
      {contacts.length > 0 && (
        <ul className={cn(CARD, 'mb-4 px-5')}>
          {contacts.map(({ name, phone }) => (
            <li key={phone} className='flex min-h-16 items-center gap-3'>
              <span className='min-w-0 flex-1'>
                <span className='block truncate text-[16px] font-medium'>{name}</span>
                <span className={cn('block tabular-nums', SUB)}>{phone}</span>
              </span>
              <button
                type='button'
                aria-label={`Remove ${name}`}
                onClick={() =>
                  emergency.set(
                    (s) => void (s.contacts = s.contacts.filter((other) => other.phone !== phone))
                  )
                }
                className={cn('grid size-12 place-items-center rounded-full', TAP)}
              >
                <Trash2 size={20} />
              </button>
            </li>
          ))}
        </ul>
      )}
      <Pill icon={<Plus size={18} />} onClick={() => setAdding(true)}>
        Add contact
      </Pill>
      <Dialog
        open={adding}
        onClose={() => setAdding(false)}
        label='Choose a contact'
        placement='sheet'
        className='max-h-[80%] w-full max-w-[34rem] overflow-y-auto rounded-t-[28px] bg-white p-3 pt-5 font-google text-[#1b1b1f] dark:bg-[#1e1f24] dark:text-[#e4e2e6]'
      >
        <h2 className='px-3 pb-2 text-[18px] font-medium'>Choose a contact</h2>
        {known.map(({ id, name, handles, headline }) => (
          <button
            key={id}
            type='button'
            onClick={() => {
              emergency.set((s) => void s.contacts.push({ name, phone: handles.phone ?? '' }));
              setAdding(false);
            }}
            className={cn('block min-h-14 w-full rounded-2xl px-3 py-2 text-left', TAP)}
          >
            <span className='block text-[16px]'>{name}</span>
            <span className={cn('block truncate', SUB)}>{headline || handles.phone}</span>
          </button>
        ))}
        {!known.length && (
          <p className={cn('px-3 pb-6', SUB)}>Nobody you know well has given you a number yet.</p>
        )}
      </Dialog>
    </Page>
  );
}

/* --------------------------------------------------------- SOS ---------------------------------------------------- */

const HOLD = 3 * SECOND;
const COUNT = 5;

/** Hold for three seconds, five more to change one's mind, then the call: as on a real phone. */
function Sos({ back }: { back: () => void }): React.JSX.Element {
  const { contacts } = emergency.use();
  const number = tryService('emergency')?.numbers()[0]?.number ?? '112';
  const forces = tryService('emergency')?.numbers()[0]?.forces ?? [];
  const [left, setLeft] = useState<number | null>(null);
  const [held, setHeld] = useState(false);
  const timer = useRef<ReturnType<typeof setTimeout>>(undefined);
  useEffect(() => () => clearTimeout(timer.current), []);
  useEffect(() => {
    if (left === null) return;
    if (left > 0) {
      const next = setTimeout(() => setLeft(left - 1), SECOND);
      return () => clearTimeout(next);
    }
    const next = setTimeout(() => {
      setLeft(null);
      const place = here();
      for (const { name, phone } of contacts)
        sendSms(
          phone,
          `Emergency SOS from ${playerName()}. I started an emergency call. I am at ${[place.address ?? place.name, place.city].filter(Boolean).join(', ')}.`,
          name
        );
      dial(number);
    }, 0);
    return () => clearTimeout(next);
  }, [left, contacts, number]);
  const press = (): void => {
    setHeld(true);
    timer.current = setTimeout(() => {
      setHeld(false);
      setLeft(COUNT);
    }, HOLD);
  };
  const release = (): void => {
    setHeld(false);
    clearTimeout(timer.current);
  };
  return (
    <Page title='Emergency SOS' back={back}>
      <SimulatedEmergency what='phone' />
      <div className='flex flex-col items-center gap-6 py-10 text-center'>
        <button
          type='button'
          aria-label={left === null ? 'Hold for 3 seconds to start' : `Calling in ${left}`}
          onPointerDown={() => left === null && press()}
          onPointerUp={release}
          onPointerLeave={release}
          onPointerCancel={release}
          onContextMenu={(event) => event.preventDefault()}
          onKeyDown={(event) => event.key === 'Enter' && !event.repeat && left === null && setLeft(COUNT)}
          className='relative grid size-52 touch-none place-items-center overflow-hidden rounded-full bg-[#c5221f] text-white outline-offset-4 select-none focus-visible:outline-4 focus-visible:outline-[#c5221f]'
        >
          <span
            aria-hidden
            className={cn('absolute inset-0 origin-bottom bg-black/25', held ? 'scale-y-100' : 'scale-y-0')}
            style={{ transition: held ? `scale ${HOLD}ms linear` : 'scale 200ms' }}
          />
          <span className='relative text-[56px] leading-none font-medium tabular-nums'>
            {left ?? <Asterisk size={84} />}
          </span>
        </button>
        <p role='status' className='max-w-[22rem] text-[16px] leading-6'>
          {left === null
            ? `Hold for 3 seconds. Your phone then calls ${number}${forces.length === 1 ? ` (${FORCE_NAME[forces[0]].toLowerCase()})` : ` (${forcesText(forces).toLowerCase()})`}${contacts.length ? ` and texts ${contacts.map(({ name }) => name).join(', ')}` : ''}.`
            : `Calling ${number}${contacts.length ? ' and texting your contacts' : ''}`}
        </p>
        {left !== null && <Pill onClick={() => setLeft(null)}>Cancel</Pill>}
      </div>
    </Page>
  );
}
