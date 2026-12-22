import { useEffect, useState } from 'react';
import cn from 'clsx';
import { CalendarDays, Clock, UserMinus, Users, X } from 'lucide-react';
import { brainAvailable } from '@/brain';
import { MINUTE, useNow } from '@/kernel/clock';
import { toast } from '@/os/api';
import { Menu } from '@/ui/menu';
import { plural } from '@/ui/format';
import { getActor } from '@/world/actors';
import {
  answerInvite,
  disconnect,
  dismissSuggestion,
  invite,
  suggestPeople,
  toggleFollow,
  withdrawInvite
} from '../../engine/network';
import { linkedin, members } from '../../engine/state';
import {
  Area,
  Bones,
  Button,
  Card,
  Cover,
  Empty,
  Face,
  Go,
  RoundButton,
  Sheet,
  Silent,
  Small,
  SubBar,
  Tabs,
  Trouble,
  useNav,
  useWho
} from './kit';
import { age, Dots } from './post';
import type { Id } from '@/contracts/common';

/** Connect, Pending, Accept or Message, whichever fits. */
export function ConnectButton({
  id,
  className,
  size,
  primary
}: {
  id: Id;
  className?: string;
  size?: 'sm' | 'md';
  primary?: boolean;
}): React.JSX.Element {
  const { navigate } = useNav();
  const [asking, setAsking] = useState(false);
  const { connected, pending } = linkedin.use((s) => ({
    connected: !!s.connections[id],
    pending: s.invites.find((i) => i.actorId === id)
  }));
  const { name } = useWho(id);
  if (connected)
    return (
      <Button
        look={primary ? 'fill' : 'line'}
        size={size}
        className={className}
        onClick={() => navigate(`/messaging/${id}`)}
      >
        Message
      </Button>
    );
  if (pending?.direction === 'in')
    return (
      <Button look='line' size={size} className={className} onClick={() => answerInvite(id, true)}>
        Accept
      </Button>
    );
  if (pending)
    return (
      <Button
        look='grey'
        size={size}
        className={className}
        aria-label={`Pending, withdraw the invitation to ${name}`}
        onClick={() => {
          withdrawInvite(id);
          toast('Invitation withdrawn.');
        }}
      >
        <Clock size={16} /> Pending
      </Button>
    );
  return (
    <>
      <Button
        look={primary ? 'fill' : 'line'}
        size={size}
        className={className}
        aria-label={`Invite ${name} to connect`}
        onClick={() => setAsking(true)}
      >
        Connect
      </Button>
      <InviteDialog id={id} open={asking} onClose={() => setAsking(false)} />
    </>
  );
}

function InviteDialog({
  id,
  open,
  onClose
}: {
  id: Id;
  open: boolean;
  onClose: () => void;
}): React.JSX.Element {
  const { name } = useWho(id);
  const [note, setNote] = useState<string>();
  const done = (text?: string): void => {
    invite(id, text);
    toast(`Your invitation to ${name} was sent.`);
    setNote(undefined);
    onClose();
  };
  return (
    <Sheet
      open={open}
      onClose={onClose}
      title={note === undefined ? 'Add a note to your invitation?' : 'Add a note'}
      width='w-[552px]'
      small
      footer={
        note === undefined ? (
          <>
            <Button look='grey' onClick={() => setNote('')}>
              Add a note
            </Button>
            <Button onClick={() => done()}>Send without a note</Button>
          </>
        ) : (
          <>
            <Button look='text' onClick={() => setNote(undefined)}>
              Cancel
            </Button>
            <Button disabled={!note.trim()} onClick={() => done(note)}>
              Send
            </Button>
          </>
        )
      }
    >
      <p className='text-[14px] leading-5'>
        {note === undefined ? (
          <>
            Personalize your invitation to <b>{name}</b>. Members are more likely to accept invitations that
            include a note.
          </>
        ) : (
          'Include a personal message:'
        )}
      </p>
      {note !== undefined && (
        <Area
          label=''
          aria-label='Note'
          autoFocus
          rows={5}
          max={300}
          placeholder='Ex: We know each other from…'
          value={note}
          onChange={({ target }) => setNote(target.value)}
        />
      )}
    </Sheet>
  );
}

function PersonCard({ id }: { id: Id }): React.JSX.Element {
  const who = useWho(id);
  return (
    <li className='relative flex flex-col items-center overflow-hidden rounded-lg border border-(--li-line) bg-(--li-card) pb-3 text-center'>
      <Cover seed={id} className='h-14 w-full' />
      <button
        type='button'
        aria-label={`Dismiss ${who.name}`}
        className='absolute top-1.5 right-1.5 grid size-7 place-items-center rounded-full bg-black/60 text-white hover:bg-black/80'
        onClick={() => dismissSuggestion(id)}
      >
        <X size={16} />
      </button>
      <Go to={who.path} className='flex w-full flex-1 flex-col items-center px-2'>
        <span className='-mt-11 rounded-full border-2 border-(--li-card)'>
          <Face id={id} size={88} />
        </span>
        <b className='mt-1 line-clamp-1 text-[16px] leading-6'>{who.name}</b>
        <span className='line-clamp-2 min-h-10 text-[14px] leading-5 text-(--li-soft)'>{who.headline}</span>
        <Small className='mt-2'>{getActor(id)?.location}</Small>
      </Go>
      <ConnectButton id={id} className='mt-3 w-[calc(100%-24px)]' />
    </li>
  );
}

function InviteRow({ id }: { id: Id }): React.JSX.Element {
  const who = useWho(id);
  const now = useNow(MINUTE);
  const entry = linkedin.use((s) => s.invites.find((i) => i.actorId === id));
  if (!entry) return <></>;
  const out = entry.direction === 'out';
  return (
    <li className='flex flex-wrap items-start gap-x-3 gap-y-2 border-t border-(--li-line) px-4 py-3 @xl:flex-nowrap'>
      <Go to={who.path} label={who.name}>
        <Face id={id} size={64} />
      </Go>
      <div className='min-w-0 flex-1 basis-[calc(100%-76px)] text-[14px] leading-5 @xl:basis-0'>
        <Go to={who.path} className='font-semibold hover:underline'>
          {who.name}
        </Go>
        <p className='line-clamp-2 text-(--li-soft)'>{who.headline}</p>
        <Small className='mt-0.5'>
          {out ? 'Sent' : 'Received'} {age(entry.at, now)}
          {age(entry.at, now) !== 'now' && ' ago'}
        </Small>
        {entry.note && (
          <p className='mt-2 rounded-lg bg-(--li-box) px-3 py-2 whitespace-pre-wrap'>{entry.note}</p>
        )}
      </div>
      <div className='ml-auto flex shrink-0 items-center gap-1 @xl:self-center'>
        {out ? (
          <Button look='text' onClick={() => withdrawInvite(id)}>
            Withdraw
          </Button>
        ) : (
          <>
            <Button look='text' onClick={() => answerInvite(id, false)}>
              Ignore
            </Button>
            <Button look='line' onClick={() => answerInvite(id, true)}>
              Accept
            </Button>
          </>
        )}
      </div>
    </li>
  );
}

export function Network({ view }: { view?: string }): React.JSX.Element {
  const { navigate } = useNav();
  const { invites, connections, following } = linkedin.use((s) => ({
    invites: s.invites,
    connections: s.connections,
    following: s.following
  }));
  const incoming = invites.filter((i) => i.direction === 'in');
  const rows = [
    {
      label: 'Connections',
      n: Object.keys(connections).length,
      to: '/mynetwork/connections',
      icon: <Users size={22} />
    },
    {
      label: 'Following',
      n: Object.keys(following).length,
      to: '/mynetwork/following',
      icon: <UserMinus size={22} />
    },
    {
      label: 'Invitations',
      n: invites.length,
      to: '/mynetwork/invitation-manager',
      icon: <CalendarDays size={22} />
    }
  ];
  if (view === 'invitation-manager') return <Invitations />;
  if (view === 'connections' || view === 'following') return <Circle kind={view} />;
  return (
    <div className='h-full overflow-y-auto'>
      <div className='mx-auto grid max-w-[1128px] items-start gap-2 @3xl:gap-6 @3xl:px-4 @3xl:py-6 @4xl:grid-cols-[300px_minmax(0,1fr)] @7xl:px-0'>
        <Card className='py-2'>
          <h2 className='hidden px-4 py-2 text-[16px] font-semibold @4xl:block'>Manage my network</h2>
          {rows.map(({ label, n, to, icon }) => (
            <Go
              key={label}
              to={to}
              className='flex items-center gap-3 px-4 py-2.5 text-[16px] font-semibold text-(--li-soft) hover:bg-(--li-hover)'
            >
              {icon} <span className='flex-1'>{label}</span>
              <span>{n}</span>
            </Go>
          ))}
        </Card>
        <div className='min-w-0 space-y-2'>
          <Card>
            <div className='flex items-center justify-between px-4 py-3'>
              <h2 className='text-[16px] font-semibold'>
                {incoming.length ? `Invitations (${incoming.length})` : 'No pending invitations'}
              </h2>
              <Button look='text' onClick={() => navigate('/mynetwork/invitation-manager')}>
                {incoming.length ? 'Show all' : 'Manage'}
              </Button>
            </div>
            <ul>
              {incoming.slice(0, 3).map((i) => (
                <InviteRow key={i.actorId} id={i.actorId} />
              ))}
            </ul>
          </Card>
          <Suggestions />
        </div>
      </div>
    </div>
  );
}
function Suggestions(): React.JSX.Element {
  const [state, setState] = useState<'idle' | 'loading' | 'failed'>('idle');
  const { suggested } = members.use((s) => ({ suggested: s.suggested }));
  const { connections } = linkedin.use((s) => ({ connections: s.connections }));
  const invited = linkedin.use((s) => s.invites.filter((i) => i.direction === 'in').map((i) => i.actorId));
  const ids = suggested.filter((id) => !connections[id] && !invited.includes(id));
  const load = (force: boolean): void => {
    if (!brainAvailable('live')) return;
    setState('loading');
    void suggestPeople(force).then(
      () => setState('idle'),
      () => setState('failed')
    );
  };
  useEffect(() => load(false), []);
  return (
    <Card className='px-4 py-3'>
      <h2 className='mb-3 text-[16px] font-semibold'>People you may know based on your profile</h2>
      <ul className='grid grid-cols-2 gap-2 @2xl:grid-cols-3 @5xl:grid-cols-4'>
        {ids.map((id) => (
          <PersonCard key={id} id={id} />
        ))}
      </ul>
      {state === 'loading' && <Bones rows={ids.length ? 1 : 3} className='px-0' />}
      {state === 'failed' && <Trouble text='No suggestions could be loaded.' onRetry={() => load(true)} />}
      <Silent what='No new people can be found' />
      {state === 'idle' && brainAvailable('live') && (
        <div className='mt-4 text-center'>
          <Button look='grey' onClick={() => load(true)}>
            {ids.length ? 'Show more people' : 'Find people'}
          </Button>
        </div>
      )}
    </Card>
  );
}

function Invitations(): React.JSX.Element {
  const [tab, setTab] = useState<'in' | 'out'>('in');
  const list = linkedin.use((s) => s.invites.filter((i) => i.direction === tab));
  return (
    <Page title='Manage invitations'>
      <Tabs
        tabs={
          [
            { id: 'in', label: 'Received' },
            { id: 'out', label: 'Sent' }
          ] as const
        }
        value={tab}
        onChange={setTab}
        className='px-2'
      />
      <ul>
        {[...list].reverse().map((i) => (
          <InviteRow key={i.actorId} id={i.actorId} />
        ))}
      </ul>
      {!list.length && (
        <Empty art='letter' title={tab === 'in' ? 'No new invitations' : 'No sent invitations'} />
      )}
    </Page>
  );
}
function Circle({ kind }: { kind: 'connections' | 'following' }): React.JSX.Element {
  const [words, setWords] = useState('');
  const { navigate } = useNav();
  const at = linkedin.use((s) => (kind === 'connections' ? s.connections : s.following));
  const ids = Object.keys(at)
    .sort((a, b) => at[b] - at[a])
    .filter((id) => getActor(id)?.name.toLowerCase().includes(words.trim().toLowerCase()));
  const total = Object.keys(at).length;
  return (
    <Page title={kind === 'connections' ? plural(total, 'connection') : `Following ${total}`}>
      <div className='px-4 pb-3'>
        <input
          value={words}
          aria-label='Search by name'
          placeholder='Search by name'
          className='h-9 w-full rounded-[4px] bg-(--li-field) px-3 text-[14px] outline-none'
          onChange={({ target }) => setWords(target.value)}
        />
      </div>
      <ul>
        {ids.map((id) => (
          <Contact key={id} id={id} kind={kind} />
        ))}
      </ul>
      {!ids.length && (
        <Empty
          art='people'
          title={
            words
              ? 'Nobody with that name'
              : kind === 'connections'
                ? 'You have no connections yet'
                : 'You are not following anybody'
          }
        >
          <Button look='line' onClick={() => navigate('/mynetwork')}>
            Find people
          </Button>
        </Empty>
      )}
    </Page>
  );
}
function Contact({ id, kind }: { id: Id; kind: 'connections' | 'following' }): React.JSX.Element {
  const who = useWho(id);
  const now = useNow(MINUTE);
  const { navigate } = useNav();
  const at = linkedin.use((s) => (kind === 'connections' ? s.connections[id] : s.following[id]));
  return (
    <li className='flex items-center gap-3 border-t border-(--li-line) px-4 py-3'>
      <Go to={who.path} label={who.name}>
        <Face id={id} size={64} />
      </Go>
      <div className='min-w-0 flex-1 text-[14px] leading-5'>
        <Go to={who.path} className='font-semibold hover:underline'>
          {who.name}
        </Go>
        <p className='line-clamp-2 text-(--li-soft)'>{who.headline}</p>
        <Small>
          {kind === 'connections' ? 'Connected' : 'Followed'}{' '}
          {age(at, now) === 'now' ? 'just now' : `${age(at, now)} ago`}
        </Small>
      </div>
      {kind === 'connections' ? (
        <>
          <Button look='line' onClick={() => navigate(`/messaging/${id}`)}>
            Message
          </Button>
          <Menu
            align='end'
            trigger={
              <RoundButton aria-label={`More for ${who.name}`} className='size-8'>
                <Dots />
              </RoundButton>
            }
            items={[
              {
                label: 'Remove connection',
                icon: <UserMinus size={18} />,
                onSelect: () => {
                  disconnect(id);
                  toast(`${who.name} is no longer a connection.`);
                }
              }
            ]}
          />
        </>
      ) : (
        <Button look='grey' onClick={() => toggleFollow(id)}>
          Following
        </Button>
      )}
    </li>
  );
}
export function Page({
  title,
  children,
  className
}: {
  title: string;
  children: React.ReactNode;
  className?: string;
}): React.JSX.Element {
  return (
    <div className='flex h-full flex-col'>
      <SubBar title={title} />
      <div className='min-h-0 flex-1 overflow-y-auto'>
        <div className={cn('mx-auto max-w-[780px] @3xl:px-4 @3xl:py-6', className)}>
          <Card className='min-h-full pt-2 pb-4'>
            <h1 className='hidden px-4 py-2 text-[20px] font-semibold @3xl:block'>{title}</h1>
            {children}
          </Card>
        </div>
      </div>
    </div>
  );
}
