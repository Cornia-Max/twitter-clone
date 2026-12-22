import { useState } from 'react';
import { toast } from '@/os/api';
import { signOut, updateAccount } from '@/world/accounts';
import { useEmployees } from '@/world/company';
import { RelativeTime } from '@/ui/format';
import { isEmail } from '../../shared/sign-in';
import { invite as sendInvite, removeMember, staffIn, withdraw } from '../engine/access';
import { usePlan } from '../engine/plan';
import { SERVICE, vercel } from '../engine/state';
import { Button, Input, Select } from '../kit/controls';
import { Orb } from '../kit/marks';
import { Note, Pill, Setting } from '../kit/surface';
import { useNav } from '../nav';
import { BillingSettings } from './billing';
import { SettingsFrame } from './frame';
import { Tokens } from './tokens';
import type { TeamInvite } from '../engine/state';

function General(): React.JSX.Element {
  const { scope, go } = useNav();
  const [name, setName] = useState(scope.name);
  const [slug, setSlug] = useState(scope.slug);
  return (
    <>
      <Setting
        title='Team Name'
        text='This is your team’s visible name within Vercel. For example, the name of your company or department.'
        note='Please use 32 characters at maximum.'
        action={
          <Button
            size='small'
            disabled={!name.trim() || name === scope.name}
            onClick={() => {
              vercel.set((s) => void (s.teamName = name.trim()));
              toast('Team name saved');
            }}
          >
            Save
          </Button>
        }
      >
        <Input
          value={name}
          maxLength={32}
          aria-label='Team name'
          className='max-w-80'
          onChange={(e) => setName(e.target.value)}
        />
      </Setting>
      <Setting
        title='Team URL'
        text='This is your team’s URL namespace on Vercel. Within it, your team can inspect their projects and configure settings.'
        note='Please use 48 characters at maximum.'
        action={
          <Button
            size='small'
            disabled={slug.length < 2 || slug === scope.slug || RESERVED.has(slug)}
            onClick={() => {
              vercel.set((s) => void (s.slug = slug));
              toast('Team URL saved');
              go(`/${slug}/~/settings`, { replace: true });
            }}
          >
            Save
          </Button>
        }
      >
        <Input
          before={<span className='text-sm'>vercel.com/</span>}
          value={slug}
          maxLength={48}
          aria-label='Team URL'
          className='max-w-96'
          onChange={(e) => setSlug(e.target.value.toLowerCase().replace(/[^a-z0-9-]+/g, '-'))}
        />
      </Setting>
    </>
  );
}

/** First path segments that are pages of the site, not teams. */
export const RESERVED = new Set([
  'new',
  'login',
  'signup',
  'oauth',
  'domains',
  'support',
  'dashboard',
  'project',
  'account',
  'home',
  'docs',
  'pricing',
  'templates',
  'blog',
  'legal',
  'changelog',
  'customers',
  'solutions',
  'products',
  'about',
  'contact',
  'geist',
  'api',
  'enterprise',
  'security',
  'guides',
  'kb',
  'resources',
  'ai',
  'ship',
  'partners',
  'careers',
  'press',
  'abuse',
  'help'
]);

const ROLES: TeamInvite['role'][] = ['Member', 'Developer', 'Billing', 'Viewer'];

function Members(): React.JSX.Element {
  const { scope, go, team } = useNav();
  const { plan } = usePlan();
  const { invites, members, barred } = vercel.use((s) => ({
    invites: s.invites,
    members: s.members,
    barred: s.barred
  }));
  useEmployees();
  const staff = staffIn(barred).filter(({ id }) => !members.some(({ actorId }) => actorId === id));
  const people = [
    ...members.map(({ actorId, name, email: address, role: as }) => ({
      id: actorId,
      name,
      note: address,
      as
    })),
    ...staff.map(({ id, name }) => ({ id, name, note: 'Works for your company', as: 'Developer' }))
  ];
  const [email, setEmail] = useState('');
  const [role, setRole] = useState<TeamInvite['role']>('Member');
  const [error, setError] = useState<string | null>(null);
  const invite = (): void => {
    const address = email.trim().toLowerCase();
    if (!isEmail(address)) return setError('Please enter a valid email address.');
    if (
      address === scope.account.email?.toLowerCase() ||
      [...invites, ...members].some((i) => i.email.toLowerCase() === address)
    )
      return setError('This person is already on the list.');
    sendInvite(address, role);
    setEmail('');
    toast(`Invited ${address}`);
  };
  return (
    <>
      <Setting
        title='Invite New Members'
        text='Members of your team can see and deploy its projects.'
        note={plan === 'hobby' ? 'This feature is available on the Pro plan.' : 'Seats for viewers are free.'}
        action={
          plan === 'hobby' ? (
            <Button size='small' onClick={() => go(team('settings/billing'))}>
              Upgrade
            </Button>
          ) : (
            <Button size='small' disabled={!email.trim()} onClick={invite}>
              Invite
            </Button>
          )
        }
      >
        <div className='grid gap-3 @lg:grid-cols-[1fr_160px]'>
          <Input
            type='email'
            value={email}
            disabled={plan === 'hobby'}
            aria-label='Email address'
            placeholder='jane@example.com'
            invalid={!!error}
            onChange={(e) => {
              setError(null);
              setEmail(e.target.value);
            }}
          />
          <Select
            label='Role'
            value={role}
            onChange={setRole}
            options={ROLES.map((r) => ({ value: r, label: r }))}
          />
        </div>
        {error && (
          <Note kind='error' className='mt-3'>
            {error}
          </Note>
        )}
      </Setting>
      <Setting title='Members'>
        <ul className='rounded-lg shadow-[0_0_0_1px_var(--edge)]'>
          <li className='flex items-center gap-3 px-4 py-3'>
            <Orb seed={scope.account.id} src={scope.account.avatarUrl} size={32} />
            <span className='min-w-0 flex-1'>
              <span className='block truncate font-medium'>{scope.account.displayName}</span>
              <span className='block truncate text-(--muted)'>{scope.account.email}</span>
            </span>
            Owner
          </li>
          {people.map(({ id, name, note, as }) => (
            <li key={id} className='flex flex-wrap items-center gap-3 border-t border-(--edge) px-4 py-3'>
              <Orb seed={name} size={32} />
              <span className='min-w-0 flex-1 basis-40'>
                <span className='block truncate font-medium'>{name}</span>
                <span className='block truncate text-(--muted)'>{note}</span>
              </span>
              {as}
              <Button size='small' look='secondary' onClick={() => removeMember(id)}>
                Remove
              </Button>
            </li>
          ))}
          {invites.map((i) => (
            <li key={i.id} className='flex flex-wrap items-center gap-3 border-t border-(--edge) px-4 py-3'>
              <Orb seed={i.email} size={32} />
              <span className='min-w-0 flex-1 basis-40'>
                <span className='block truncate font-medium'>{i.email}</span>
                <span className='text-(--muted)'>
                  Invited <RelativeTime at={i.at} style='long' />
                </span>
              </span>
              <Pill tone='amber'>Pending</Pill>
              {i.role}
              <Button size='small' look='secondary' onClick={() => withdraw(i.id)}>
                Revoke
              </Button>
            </li>
          ))}
        </ul>
      </Setting>
    </>
  );
}

function Account(): React.JSX.Element {
  const { scope, go } = useNav();
  const [name, setName] = useState(scope.account.displayName);
  const { theme } = vercel.use((s) => ({ theme: s.theme }));
  return (
    <>
      <Setting
        title='Display Name'
        text='Please enter your full name, or a display name you are comfortable with.'
        note='Please use 32 characters at maximum.'
        action={
          <Button
            size='small'
            disabled={!name.trim() || name === scope.account.displayName}
            onClick={() => {
              updateAccount(scope.account.id, { displayName: name.trim() });
              toast('Display name saved');
            }}
          >
            Save
          </Button>
        }
      >
        <Input
          value={name}
          maxLength={32}
          aria-label='Display name'
          className='max-w-80'
          onChange={(e) => setName(e.target.value)}
        />
      </Setting>
      <Setting title='Email' text='The address you sign in with. Invoices and notices go there.'>
        <p className='flex h-9 max-w-80 items-center rounded-md bg-(--hover) px-3'>{scope.account.email}</p>
      </Setting>
      <Setting title='Appearance' text='Choose how the dashboard looks on this device.'>
        <Select
          label='Theme'
          value={theme}
          className='w-44'
          onChange={(to) => vercel.set((s) => void (s.theme = to))}
          options={[
            { value: 'system', label: 'System' },
            { value: 'light', label: 'Light' },
            { value: 'dark', label: 'Dark' }
          ]}
        />
      </Setting>
      <Setting
        title='Log Out'
        text='Vercel CLI on this phone is signed out as well.'
        action={
          <Button
            size='small'
            look='secondary'
            onClick={() => {
              signOut(SERVICE);
              go('/login', { replace: true });
            }}
          >
            Log Out
          </Button>
        }
      />
    </>
  );
}

const PAGES = [
  ['general', 'General'],
  ['billing', 'Billing'],
  ['members', 'Members'],
  ['tokens', 'Tokens'],
  ['account', 'My Account']
] as const;

export function TeamSettings({ tab = 'general' }: { tab?: string }): React.JSX.Element {
  const { team } = useNav();
  const active = PAGES.some(([id]) => id === tab) ? tab : 'general';
  return (
    <SettingsFrame
      title='Team Settings'
      active={active}
      items={PAGES.map(([id, label]) => ({
        id,
        label,
        to: team(id === 'general' ? 'settings' : `settings/${id}`)
      }))}
    >
      {active === 'general' && <General />}
      {active === 'billing' && <BillingSettings />}
      {active === 'members' && <Members />}
      {active === 'tokens' && <Tokens />}
      {active === 'account' && <Account />}
    </SettingsFrame>
  );
}
