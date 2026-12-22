import { useState } from 'react';
import cn from 'clsx';
import { Mail, Megaphone, Phone, UserPlus } from 'lucide-react';
import { clock, DAY } from '@/kernel/clock';
import { tryService } from '@/kernel/services';
import { getApp, openApp } from '@/os/api';
import { useActor } from '@/world/actors';
import { usd } from '@/world/money';
import { Avatar } from '@/ui/avatar';
import { count, plural } from '@/ui/format';
import { levelsNow } from '../../engine/books';
import { changeJob, letGo, severanceOf } from '../../engine/crew';
import { allHands } from '../../engine/talk';
import { nameOf, personThread, talks, unread, usePeople, useThread } from '../../engine/state';
import { Chat } from '../chat';
import {
  Area,
  Badge,
  Block,
  Button,
  Empty,
  Field,
  LINE,
  Modal,
  Page,
  problemText,
  QUIET,
  Row,
  Tabs,
  useConsole
} from '../kit';
import { Teams } from './desk';
import { Hiring } from './hiring';
import type { Person } from '../../engine/state';

const moodWord = (mood: number): { label: string; tone: 'good' | 'plain' | 'warn' | 'bad' } =>
  mood > 0.7
    ? { label: 'Good', tone: 'good' }
    : mood > 0.42
      ? { label: 'Fair', tone: 'plain' }
      : mood > 0.22
        ? { label: 'Low', tone: 'warn' }
        : { label: 'Very low', tone: 'bad' };

/** The organisation as a tree, everybody under the one they report to. */
function Chart({ people }: { people: Person[] }): React.JSX.Element {
  const { firm, go } = useConsole();
  const threads = talks.use((s) => s.byId);
  const ids = new Set(people.map(({ id }) => id));
  const under = (id?: string): Person[] =>
    people.filter((p) => (id ? p.managerId === id : !p.managerId || !ids.has(p.managerId)));
  const branch = (p: Person, depth: number): React.JSX.Element => {
    const thread = threads[`dm:${firm.id}:${p.id}`];
    const below = under(p.id);
    return (
      <li key={p.id}>
        <Row onClick={() => go(`/people/${p.id}`)} className='border-b-0 py-1.5'>
          <span className='flex min-w-0 flex-1 items-center gap-2.5' style={{ paddingLeft: depth * 22 }}>
            {depth > 0 && (
              <span
                aria-hidden
                className={cn('-mt-3 -mr-1 h-4 w-2.5 shrink-0 rounded-bl border-b border-l', LINE)}
              />
            )}
            <Face id={p.id} size={26} />
            <span className='min-w-0'>
              <span className={cn('block truncate font-medium', thread && unread(thread) && 'font-semibold')}>
                {nameOf(p.id)}
                {thread && unread(thread) && (
                  <span
                    aria-label='New message'
                    className='ml-1.5 inline-block size-2 rounded-full bg-[var(--ac)]'
                  />
                )}
              </span>
              <span className={cn('block truncate text-[12px]', QUIET)}>{p.title}</span>
            </span>
          </span>
          <span className={cn('w-40 truncate @max-2xl/console:hidden', QUIET)}>{p.department}</span>
          <span className='w-24 text-right tabular-nums @max-4xl/console:hidden'>
            {p.salaryCents ? usd(p.salaryCents, { compact: true }) : ''}
          </span>
          <span className='w-16 text-right @max-md/console:hidden'>
            <Badge tone={moodWord(p.mood).tone}>{moodWord(p.mood).label}</Badge>
          </span>
        </Row>
        {below.length > 0 && <ul>{below.map((b) => branch(b, depth + 1))}</ul>}
      </li>
    );
  };
  return (
    <>
      <div
        className={cn('flex gap-3 border-b px-3.5 py-1.5 text-[12px] @max-2xl/console:hidden', LINE, QUIET)}
      >
        <span className='flex-1'>Name</span>
        <span className='w-40'>Department</span>
        <span className='w-24 text-right @max-4xl/console:hidden'>Salary</span>
        <span className='w-16 text-right'>Mood</span>
      </div>
      <ul className='py-1'>{under().map((p) => branch(p, 0))}</ul>
    </>
  );
}
function Face({ id, size }: { id: string; size: number }): React.JSX.Element {
  const actor = useActor(id);
  return <Avatar src={actor?.avatarUrl} name={actor?.name ?? '?'} size={size} />;
}

function AllHands({ onClose }: { onClose: () => void }): React.JSX.Element {
  const { firm, go } = useConsole();
  const [text, setText] = useState('');
  const [busy, setBusy] = useState(false);
  const [error, setError] = useState('');
  const [said, setSaid] = useState<{ by: string; text: string }[]>();
  return (
    <Modal
      open
      onClose={onClose}
      title={`Message to everybody at ${firm.name}`}
      size='w-[560px]'
      footer={
        said ? (
          <Button look='main' onClick={onClose}>
            Close
          </Button>
        ) : (
          <Button
            look='main'
            busy={busy}
            disabled={!text.trim()}
            onClick={async () => {
              setBusy(true);
              setError('');
              try {
                setSaid(await allHands(firm.id, text));
              } catch (e) {
                setError(problemText(e));
              }
              setBusy(false);
            }}
          >
            Send to everybody
          </Button>
        )
      }
    >
      {said ? (
        <>
          <p className={cn('border-l-2 border-[var(--ac)] pl-3 whitespace-pre-wrap')}>{text}</p>
          <h3 className={cn('pt-1 text-[12px]', QUIET)}>
            {said.length ? 'In the channel afterwards' : 'Nobody wrote anything in the channel.'}
          </h3>
          <ul className='space-y-3'>
            {said.map((s) => (
              <li key={s.by} className='flex gap-2.5'>
                <Face id={s.by} size={28} />
                <div className='min-w-0'>
                  <button
                    type='button'
                    className='font-semibold hover:underline'
                    onClick={() => go(`/people/${s.by}`)}
                  >
                    {nameOf(s.by)}
                  </button>
                  <p className='leading-[1.45] whitespace-pre-wrap'>{s.text}</p>
                </div>
              </li>
            ))}
          </ul>
        </>
      ) : (
        <>
          <Area
            label='What you say'
            rows={8}
            autoFocus
            value={text}
            onChange={(e) => setText(e.target.value)}
          />
          <p className={QUIET}>
            {count(levelsNow(firm)?.headcount ?? 0)} people read this. It can find its way outside.
          </p>
          {error && <p className='text-[#b3261e] dark:text-[#ff9b93]'>{error}</p>}
        </>
      )}
    </Modal>
  );
}

function JobForm({ person, onClose }: { person: Person; onClose: () => void }): React.JSX.Element {
  const [title, setTitle] = useState(person.title);
  const [pay, setPay] = useState(String(Math.round(person.salaryCents / 100)));
  const cents = Number(pay.replace(/[^\d.]/g, '')) * 100;
  const change = person.salaryCents ? cents / person.salaryCents - 1 : 0;
  return (
    <Modal
      open
      onClose={onClose}
      title={`Position and pay, ${nameOf(person.id)}`}
      footer={
        <Button
          look='main'
          disabled={
            !title.trim() || !(cents > 0) || (cents === person.salaryCents && title.trim() === person.title)
          }
          onClick={() => {
            if (changeJob(person.id, { title, salaryCents: cents })) onClose();
          }}
        >
          Save
        </Button>
      }
    >
      <Field label='Title' value={title} onChange={(e) => setTitle(e.target.value)} />
      <Field
        label='Pay a year, in US dollars'
        inputMode='numeric'
        value={pay}
        onChange={(e) => setPay(e.target.value)}
        hint={
          Math.abs(change) > 0.001
            ? `${change > 0 ? 'Raise' : 'Cut'} of ${Math.abs(change * 100).toFixed(1)}%, from ${usd(person.salaryCents)}.`
            : `Now ${usd(person.salaryCents)}.`
        }
      />
    </Modal>
  );
}

function LetGo({ person, onClose }: { person: Person; onClose: () => void }): React.JSX.Element {
  const { firm, go } = useConsole();
  const [reason, setReason] = useState('');
  const [severance, setSeverance] = useState(true);
  return (
    <Modal
      open
      onClose={onClose}
      title={`Let ${nameOf(person.id)} go`}
      footer={
        <>
          <Button onClick={onClose}>Cancel</Button>
          <Button
            look='danger'
            disabled={!reason.trim()}
            onClick={() => {
              if (letGo(firm.id, person.id, reason, severance)) {
                onClose();
                go('/people');
              }
            }}
          >
            Let go
          </Button>
        </>
      }
    >
      <Area
        label='Reason, as they will read it'
        value={reason}
        onChange={(e) => setReason(e.target.value)}
        rows={4}
        autoFocus
      />
      {firm.kind === 'held' && person.salaryCents > 0 && (
        <label className='flex items-start gap-2'>
          <input
            type='checkbox'
            checked={severance}
            onChange={(e) => setSeverance(e.target.checked)}
            className='mt-0.5 size-4 accent-[var(--ac)]'
          />
          <span>
            Pay {usd(severanceOf(person))} severance
            <span className={cn('block text-[12px]', QUIET)}>
              A month for every year here. Without it people talk to lawyers, and to each other.
            </span>
          </span>
        </label>
      )}
    </Modal>
  );
}

function Profile({ person }: { person: Person }): React.JSX.Element {
  const { firm } = useConsole();
  const actor = useActor(person.id);
  const [modal, setModal] = useState<'job' | 'go' | null>(null);
  const known = useThread(`dm:${firm.id}:${person.id}`);
  const thread = known ?? {
    id: `dm:${firm.id}:${person.id}`,
    firmId: firm.id,
    kind: 'person' as const,
    withId: person.id,
    title: '',
    at: 0,
    movedAt: 0,
    seenAt: 0,
    messages: []
  };
  const active = person.status === 'active';
  const email = actor?.handles.email;
  const years = Math.floor((clock.now() - person.since) / (365 * DAY));
  return (
    <Page
      parent={{ label: 'People', path: '/people' }}
      title={
        <span className='flex items-center gap-3'>
          <Avatar src={actor?.avatarUrl} name={actor?.name ?? '?'} size={44} />
          <span className='min-w-0'>
            <span className='block'>{actor?.name}</span>
            <span className={cn('block text-[13px] font-normal tracking-normal', QUIET)}>
              {person.title}
              {!person.title.toLowerCase().includes(person.department.toLowerCase()) &&
                `, ${person.department}`}
            </span>
          </span>
        </span>
      }
      actions={
        active && (
          <>
            {getApp('phone') && (
              <Button
                icon={<Phone size={14} />}
                onClick={() => openApp('phone', `/call/${encodeURIComponent(person.id)}`)}
              >
                Call
              </Button>
            )}
            {email && (
              <Button
                icon={<Mail size={14} />}
                onClick={() => openApp('gmail', `/compose?to=${encodeURIComponent(email)}`)}
              >
                Mail
              </Button>
            )}
            {firm.kind === 'held' && person.salaryCents > 0 && (
              <Button onClick={() => setModal('job')}>Position and pay</Button>
            )}
            <Button look='danger' onClick={() => setModal('go')}>
              Let go
            </Button>
          </>
        )
      }
    >
      <div className='grid gap-4 @4xl/console:grid-cols-[minmax(0,1fr)_260px]'>
        <Block
          flush
          className='flex h-[min(620px,64cqh)] min-h-[340px] flex-col [&>div]:min-h-0 [&>div]:flex-1'
        >
          <Chat
            key={known ? 'known' : 'new'}
            className='h-full'
            thread={thread}
            starts={() => void personThread(firm, person.id)}
            placeholder={`Message ${actor?.name.split(' ')[0] ?? ''}`}
            locked={active ? undefined : `${actor?.name} no longer works here. ${person.leftWhy ?? ''}`}
          />
        </Block>
        <Block title='Details'>
          <dl className='space-y-1.5'>
            {[
              ['Reports to', person.managerId ? nameOf(person.managerId) : 'You'],
              [
                'Here since',
                `${new Date(person.since).getFullYear()}${years ? ` (${plural(years, 'year')})` : ''}`
              ],
              ['Pay a year', person.salaryCents ? usd(person.salaryCents) : 'None'],
              ['Based in', actor?.location],
              ['Mood', moodWord(person.mood).label],
              ['Good at', person.skills.join(', ')],
              ['Mail', email]
            ].map(
              ([label, value]) =>
                value && (
                  <div key={label} className='flex justify-between gap-3'>
                    <dt className={cn('shrink-0', QUIET)}>{label}</dt>
                    <dd className='min-w-0 text-right break-words'>{value}</dd>
                  </div>
                )
            )}
          </dl>
        </Block>
      </div>
      {modal === 'job' && <JobForm person={person} onClose={() => setModal(null)} />}
      {modal === 'go' && <LetGo person={person} onClose={() => setModal(null)} />}
    </Page>
  );
}

export function People(): React.JSX.Element {
  const { firm, go, rest } = useConsole();
  const people = usePeople(firm);
  const [speaking, setSpeaking] = useState(false);
  const [tab, setTab] = useState('org');
  const person = people.find(({ id }) => id === rest[0]);
  if (person) return <Profile key={person.id} person={person} />;
  const hiring = rest[0] === 'hiring';
  const active = people.filter(({ status }) => status === 'active');
  const left = people.filter(({ status }) => status === 'left');
  const heads = Math.round(levelsNow(firm)?.headcount ?? active.length);
  const shown = hiring ? 'hiring' : tab;
  return (
    <Page
      title='People'
      sub={
        heads > active.length
          ? `${count(heads)} on the payroll. The ${active.length} you deal with are listed here.`
          : plural(heads, 'person', 'people')
      }
      actions={
        <>
          {getApp('slack') && tryService('slack')?.has(firm.id) && (
            <Button onClick={() => openApp('slack', tryService('slack')!.path(firm.id))}>Slack</Button>
          )}
          <Button icon={<Megaphone size={14} />} disabled={!active.length} onClick={() => setSpeaking(true)}>
            Message to everybody
          </Button>
          <Button look='main' icon={<UserPlus size={14} />} onClick={() => go('/people/hiring')}>
            Hire
          </Button>
        </>
      }
    >
      <Tabs
        label='People'
        value={shown}
        onChange={(id) => {
          if (id === 'hiring') return go('/people/hiring');
          setTab(id);
          if (hiring) go('/people');
        }}
        items={[
          { id: 'org', label: 'Organisation' },
          !!firm.teams?.length && { id: 'teams', label: 'Teams', count: firm.teams.length },
          {
            id: 'hiring',
            label: 'Hiring',
            count: firm.openings.filter(({ status }) => status === 'open').length
          },
          { id: 'left', label: 'Left', count: left.length }
        ].filter((item) => !!item)}
      />
      {shown === 'hiring' ? (
        <Hiring />
      ) : shown === 'teams' ? (
        <Teams all />
      ) : shown === 'left' ? (
        <Block flush>
          {left.map((p) => (
            <Row key={p.id} onClick={() => go(`/people/${p.id}`)}>
              <Face id={p.id} size={26} />
              <span className='min-w-0 flex-1'>
                <span className='block truncate font-medium'>{nameOf(p.id)}</span>
                <span className={cn('line-clamp-2 text-[12px]', QUIET)}>
                  {p.title} · {p.leftWhy}
                </span>
              </span>
              {p.leftAt && <span className={QUIET}>{new Date(p.leftAt).toLocaleDateString('en-US')}</span>}
            </Row>
          ))}
          {!left.length && <Empty>Nobody has left since you came.</Empty>}
        </Block>
      ) : (
        <div
          className={cn(
            'grid items-start gap-4',
            firm.departments.length > 0 && '@5xl/console:grid-cols-[minmax(0,1fr)_260px]'
          )}
        >
          <Block flush>
            {active.length ? (
              <Chart people={active} />
            ) : (
              <Empty action={<Button onClick={() => go('/people/hiring')}>Open a position</Button>}>
                Nobody works at {firm.name} yet.
              </Empty>
            )}
          </Block>
          {firm.departments.length > 0 && (
            <Block title='Departments'>
              <ul className='space-y-1.5'>
                {[...firm.departments]
                  .sort((a, b) => b.count - a.count)
                  .map((d) => (
                    <li key={d.name} className='flex justify-between gap-3'>
                      <span className='min-w-0'>{d.name}</span>
                      <span className={cn('tabular-nums', QUIET)}>{count(d.count)}</span>
                    </li>
                  ))}
              </ul>
            </Block>
          )}
        </div>
      )}
      {speaking && <AllHands onClose={() => setSpeaking(false)} />}
    </Page>
  );
}
