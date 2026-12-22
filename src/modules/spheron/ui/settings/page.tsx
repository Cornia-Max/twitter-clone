import { useState } from 'react';
import cn from 'clsx';
import { CheckBadgeIcon, NoSymbolIcon, ShieldCheckIcon } from '@heroicons/react/24/solid';
import { BellRing, Trash2 } from 'lucide-react';
import { SECOND, useNow } from '@/kernel/clock';
import { service } from '@/kernel/services';
import { toast } from '@/os/api';
import { SERVICE, companyOf, saveProfile, useMe } from '../../engine/account';
import { alerts, cancelAlert, removeAlert, resubscribe } from '../../engine/alerts';
import { regionName } from '../../engine/catalog';
import { Badge, Empty, Field, IconButton, Input, Outline, Primary, Switch, Tabs } from '../kit/controls';
import { Box, Caps, Eyebrow, PageHead, Panel, Square } from '../kit/panel';
import { css } from '../kit/theme';
import { moment, rate } from '../labels';
import { ApiKeys, SshKeys } from './keys';

type Go = (to: string, options?: { replace?: boolean }) => void;
const TABS = [
  { id: 'profile', label: 'Profile' },
  { id: 'ssh-keys', label: 'SSH Keys' },
  { id: 'api-keys', label: 'API Keys' },
  { id: 'alerts', label: 'Alerts' },
  { id: 'notifications', label: 'Notifications' }
] as const;
type Tab = (typeof TABS)[number]['id'];

function Profile(): React.JSX.Element | null {
  const account = useMe();
  const [name, setName] = useState(account?.displayName ?? '');
  const [company, setCompany] = useState(account ? companyOf(account) : '');
  if (!account) return null;
  const changed = name.trim() !== account.displayName || company.trim() !== companyOf(account);
  return (
    <>
      <Panel
        pattern='grid'
        className='mt-[15px] flex flex-wrap items-center gap-x-[21px] gap-y-5 p-4 @2xl:p-[22px]'
      >
        <span className='relative shrink-0'>
          <span
            aria-hidden
            className={cn(css.blue, 'grid size-[72px] place-items-center font-mono text-[26px] text-white')}
            style={{ clipPath: 'polygon(11px 0, 100% 0, 100% 100%, 0 100%, 0 11px)' }}
          >
            {account.displayName[0]?.toUpperCase()}
          </span>
          <span
            aria-hidden
            className='absolute -right-0.5 -bottom-0.5 grid size-4 place-items-center bg-(--inner)'
          >
            <span className='size-[7px] rounded-full bg-(--good)' />
          </span>
        </span>
        <div className='min-w-0 flex-1 basis-52'>
          <p className='flex items-center gap-2'>
            <Square className='size-1' />
            <Caps className='text-(--accent-ink)'>Operator</Caps>
          </p>
          <p className='mt-1.5 truncate font-mono text-[21px] leading-7 font-bold'>{account.displayName}</p>
          <p className='mt-1 truncate text-[13px] text-(--muted)'>{account.email}</p>
        </div>
        <dl className='flex text-[13px]'>
          <div className='grid gap-1.5 border-l border-(--hair) px-3.5'>
            <dt>
              <Caps>Status</Caps>
            </dt>
            <dd className='flex items-center gap-1.5'>
              <CheckBadgeIcon aria-hidden className='size-3.5 text-(--good)' /> Active
            </dd>
          </div>
          <div className='grid gap-1.5 border-l border-(--hair) px-3.5'>
            <dt>
              <Caps>Joined</Caps>
            </dt>
            <dd className='font-mono'>
              {new Date(account.createdAt).toLocaleDateString('en-US', { month: 'short', year: 'numeric' })}
            </dd>
          </div>
        </dl>
      </Panel>
      <Panel className='mt-[22px] p-4 @2xl:p-[22px]'>
        <form
          onSubmit={(event) => {
            event.preventDefault();
            if (!changed || !name.trim()) return;
            saveProfile({ name, company });
            toast('Profile saved');
          }}
        >
          <Eyebrow>Identity</Eyebrow>
          <h2 className='mt-1.5 border-b border-(--hair) pb-[18px] font-mono text-base font-bold'>
            Profile Information
          </h2>
          <div className='mt-7 grid gap-x-[18px] gap-y-7 @3xl:grid-cols-2'>
            <Field label='Full Name' error={name.trim() ? null : 'Enter your name.'}>
              {(props) => (
                <Input
                  {...props}
                  value={name}
                  maxLength={60}
                  className='h-9'
                  onChange={(event) => setName(event.target.value)}
                />
              )}
            </Field>
            <Field label='Email Address' hint='Locked. Email is managed via your account provider.'>
              {(props) => (
                <span className='relative block'>
                  <Input
                    {...props}
                    readOnly
                    value={account.email ?? ''}
                    className='h-9 bg-(--raised)! pr-9 text-(--soft)'
                  />
                  <ShieldCheckIcon aria-hidden className='absolute top-2.5 right-2.5 size-4' />
                </span>
              )}
            </Field>
            <Field label='Company' className='@3xl:col-span-2'>
              {(props) => (
                <Input
                  {...props}
                  value={company}
                  maxLength={80}
                  className='h-9'
                  placeholder='Your company name'
                  onChange={(event) => setCompany(event.target.value)}
                />
              )}
            </Field>
          </div>
          <div className='mt-[22px] flex flex-wrap items-center justify-between gap-3 border-t border-(--hair) pt-3.5'>
            <p className='text-[11.5px] text-(--muted)'>
              Changes apply to your operator profile across all teams.
            </p>
            <Primary type='submit' className='min-w-[179px]' disabled={!changed || !name.trim()}>
              Save Changes
            </Primary>
          </div>
        </form>
      </Panel>
    </>
  );
}

function Alerts({ go }: { go: Go }): React.JSX.Element {
  const items = alerts.use((s) => s.items);
  return (
    <Panel className='mt-[15px] p-4 @2xl:p-[22px]'>
      <div className='border-b border-(--hair) pb-4'>
        <Eyebrow>Availability</Eyebrow>
        <h2 className='mt-1.5 font-mono text-base font-bold'>Alerts</h2>
        <p className='mt-2.5 text-[13px] text-(--muted)'>
          One email when a sold-out GPU returns or when a price falls to what you set.
        </p>
      </div>
      {items.length ? (
        <ul className='mt-[22px] grid gap-[11px]'>
          {items.map((alert) => (
            <li key={alert.id}>
              <Box
                className='flex flex-wrap items-center gap-x-4 gap-y-3 px-[18px] py-4'
                mark={alert.status === 'pending' ? 'blue' : 'grey'}
              >
                <div className='min-w-0 flex-1 basis-52'>
                  <p className='flex flex-wrap items-center gap-2.5 text-[14px]'>
                    {alert.gpuCount ? `${alert.gpuCount}x ` : ''}
                    {alert.gpuName}
                    <Badge
                      tone={
                        alert.status === 'pending' ? 'amber' : alert.status === 'notified' ? 'green' : 'grey'
                      }
                    >
                      {alert.status}
                    </Badge>
                  </p>
                  <p className='mt-1 text-[11.5px] leading-4 text-(--muted)'>
                    {alert.targetCents === undefined
                      ? 'When it is back in stock'
                      : `At or below ${rate(alert.targetCents)}/hr`}
                    {alert.spot !== undefined && `, ${alert.spot ? 'Spot' : 'Dedicated'}`}
                    {alert.cluster ? `, ${regionName(alert.cluster)}` : ', any region'}
                    {' · '}
                    {alert.notifiedAt
                      ? `sent ${moment(alert.notifiedAt)}`
                      : `since ${moment(alert.createdAt)}`}
                  </p>
                </div>
                {alert.status === 'pending' ? (
                  <Outline onClick={() => cancelAlert(alert.id)}>Unsubscribe</Outline>
                ) : (
                  <Outline onClick={() => resubscribe(alert.id)}>Resubscribe</Outline>
                )}
                <IconButton
                  label={`Delete alert for ${alert.gpuName}`}
                  className='text-(--bad)'
                  onClick={() => removeAlert(alert.id)}
                >
                  <Trash2 size={14} />
                </IconButton>
              </Box>
            </li>
          ))}
        </ul>
      ) : (
        <div className='mt-[22px]'>
          <Empty
            icon={<BellRing size={18} />}
            title='No alerts'
            action={<Outline onClick={() => go('/deploy?view=all')}>Browse GPUs</Outline>}
          >
            Click Notify me on a sold-out GPU, or set a price alert in the price history of an offer.
          </Empty>
        </div>
      )}
    </Panel>
  );
}

const ALWAYS = [
  'Deployment succeeded and deployment failed',
  'Low-balance warnings and what happens at zero',
  'Payment receipts and failed auto top-ups',
  'Timers that are about to act'
];
function Notifications(): React.JSX.Element {
  useNow(SECOND);
  const cloud = service('cloud');
  return (
    <Panel className='mt-[15px] p-4 @2xl:p-[22px]'>
      <div className='border-b border-(--hair) pb-4'>
        <Eyebrow>Email</Eyebrow>
        <h2 className='mt-1.5 font-mono text-base font-bold'>Notifications</h2>
      </div>
      <Box className='mt-[22px] flex items-center gap-4 p-[18px]'>
        <div className='min-w-0 flex-1'>
          <p className='text-[14px]'>Product and offer emails</p>
          <p className='mt-1 text-[12px] leading-[18px] text-(--muted)'>
            Offers from our team, for example a contract for reserved GPUs. You can turn them off at any time.
          </p>
        </div>
        <Switch
          on={cloud.marketing(SERVICE)}
          label='Product and offer emails'
          onChange={(on) => {
            cloud.setMarketing(SERVICE, on);
            toast(on ? 'You get offers again' : 'You get no more offers');
          }}
        />
      </Box>
      <Box className='mt-[11px] p-[18px]'>
        <p className='text-[14px]'>Account and billing emails</p>
        <ul className='mt-2 grid gap-1.5 text-[12px] text-(--muted)'>
          {ALWAYS.map((text) => (
            <li key={text} className='flex items-center gap-2'>
              <Square className='size-1' />
              {text}
            </li>
          ))}
        </ul>
        <p className='mt-3 flex items-center gap-1.5 text-[11.5px] text-(--muted)'>
          <NoSymbolIcon aria-hidden className='size-3.5' /> Always sent. They cannot be turned off.
        </p>
      </Box>
    </Panel>
  );
}

export function Settings({
  tab: asked,
  query,
  go
}: {
  tab: string;
  query: URLSearchParams;
  go: Go;
}): React.JSX.Element {
  const tab: Tab = TABS.find((t) => t.id === asked)?.id ?? 'profile';
  return (
    <>
      <PageHead
        small
        title='Settings'
        hint='Configure your operator profile, authentication keys, and programmatic access.'
      />
      <Tabs
        className='mt-[22px]'
        label='Settings'
        tabs={TABS}
        value={tab}
        onChange={(id) => go(`/settings/${id}`, { replace: true })}
      />
      {tab === 'profile' && <Profile />}
      {tab === 'ssh-keys' && <SshKeys adding={query.get('add') === '1'} />}
      {tab === 'api-keys' && <ApiKeys />}
      {tab === 'alerts' && <Alerts go={go} />}
      {tab === 'notifications' && <Notifications />}
    </>
  );
}
