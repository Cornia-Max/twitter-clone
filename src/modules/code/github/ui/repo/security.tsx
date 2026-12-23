import { useState } from 'react';
import cn from 'clsx';
import { loadFile } from '../../data/source';
import { asPerson, useMe } from '../../engine/account';
import { heldAt, letThrough, resolveAlert, scans, shielding } from '../../engine/protection';
import { A, usePage } from '../context';
import { Icon } from '../icon';
import { areaClass, Blank, Button, Copy, Counter, Dropdown, Flash, Pill, Segments, When } from '../kit';
import { NotFound } from '../not-found';
import { useAsync } from '../use';
import { at, useRepo } from './context';
import { ExcusePicker } from './excuse';
import type { ReactNode } from 'react';
import type { Excuse, Resolution, SecretAlert } from '../../engine/protection';
import type { RepoRecord } from '../../engine/types';
import type { IconName } from '../icon';

export const RESOLUTIONS: Record<Resolution, { label: string; hint: string }> = {
  revoked: { label: 'Revoked', hint: 'This secret has been revoked.' },
  used_in_tests: { label: 'Used in tests', hint: 'This secret is not in production code.' },
  false_positive: { label: 'False positive', hint: 'This alert is not valid.' },
  wont_fix: { label: "Won't fix", hint: 'This alert is not relevant.' }
};
const EXCUSES: Record<Excuse, string> = {
  tests: 'used in tests',
  false_positive: 'false positive',
  later: 'will fix later'
};

const useAlerts = (own: RepoRecord): SecretAlert[] =>
  shielding.use((s) => ({ list: s.alerts[own.volume] })).list ?? [];

export const openAlerts = (volume: string | undefined): number =>
  (volume ? (shielding.get().alerts[volume] ?? []) : []).filter(({ state }) => state === 'open').length;

function Frame({ active, children }: { active: string; children: ReactNode }): React.JSX.Element {
  const { repo, base } = useRepo();
  const open = useAlerts(repo.own!).filter(({ state }) => state === 'open').length;
  const items: { id: string; icon: IconName; label: string; to: string; count?: number }[] = [
    { id: 'overview', icon: 'shield', label: 'Overview', to: `${base}/security` },
    {
      id: 'secrets',
      icon: 'key',
      label: 'Secret scanning',
      to: `${base}/security/secret-scanning`,
      count: open
    }
  ];
  return (
    <div className='mx-auto flex w-full max-w-[1280px] flex-col gap-6 px-4 py-6 @3xl:flex-row @3xl:px-8'>
      <nav
        aria-label='Security'
        className='no-scrollbar flex shrink-0 gap-1 overflow-x-auto @3xl:w-64 @3xl:flex-col'
      >
        {items.map(({ id, icon, label, to, count }) => (
          <A
            key={id}
            to={to}
            aria-current={id === active ? 'page' : undefined}
            className={cn(
              'flex h-8 shrink-0 items-center gap-2 rounded-md px-3 text-sm hover:bg-(--c-hover)',
              id === active && 'bg-(--c-hover) font-semibold'
            )}
          >
            <Icon name={icon} className='text-(--c-fg2)' /> {label}
            {!!count && <Counter className='@3xl:ml-auto'>{count}</Counter>}
          </A>
        ))}
      </nav>
      <div className='min-w-0 flex-1'>{children}</div>
    </div>
  );
}

function Overview({ own }: { own: RepoRecord }): React.JSX.Element {
  const { repo, base } = useRepo();
  const { navigate } = usePage();
  const alerts = useAlerts(own);
  const off = shielding.use((s) => ({ off: s.off[own.volume] })).off;
  const policy = useAsync(
    () => loadFile(repo, own.defaultBranch, 'SECURITY.md'),
    [own.defaultBranch, own.pushedAt],
    own.key
  );
  const hasPolicy = policy.data?.state === 'ok';
  const open = alerts.filter(({ state }) => state === 'open').length;
  const watched = !own.private && !off?.scan;
  const row = 'flex flex-wrap items-center gap-3 border-t border-(--c-line-soft) p-4 first:border-t-0';
  return (
    <Frame active='overview'>
      <h2 className='mb-4 text-2xl'>Security overview</h2>
      <div className='rounded-md border border-(--c-line) text-sm'>
        <div className={row}>
          <Icon name='law' className='text-(--c-fg2)' />
          <div className='min-w-0 flex-1 basis-56'>
            <p>
              <b className='font-semibold'>Security policy</b>{' '}
              <span className='text-(--c-fg2)'>• {hasPolicy ? 'Enabled' : 'Disabled'}</span>
            </p>
            <p className='text-(--c-fg2)'>
              {hasPolicy
                ? 'View how to securely report security vulnerabilities for this repository'
                : 'Define how users should report security vulnerabilities for this repository'}
            </p>
          </div>
          <Button
            size='sm'
            onClick={() =>
              navigate(
                hasPolicy
                  ? at(base, 'blob', own.defaultBranch, 'SECURITY.md')
                  : `${base}/new/${encodeURIComponent(own.defaultBranch)}?filename=SECURITY.md&value=${encodeURIComponent(POLICY)}`
              )
            }
          >
            {hasPolicy ? 'View security policy' : 'Set up a security policy'}
          </Button>
        </div>
        <div className={row}>
          <Icon name='key' className='text-(--c-fg2)' />
          <div className='min-w-0 flex-1 basis-56'>
            <p>
              <b className='font-semibold'>Secret scanning alerts</b>{' '}
              <span className='text-(--c-fg2)'>• {watched ? 'Enabled' : 'Disabled'}</span>
            </p>
            <p className='text-(--c-fg2)'>
              {own.private
                ? 'Free for public repositories only'
                : 'Get notified when a secret is pushed to this repository'}
            </p>
          </div>
          {!own.private && (
            <Button
              size='sm'
              onClick={() =>
                navigate(
                  watched || alerts.length ? `${base}/security/secret-scanning` : `${base}/settings/security`
                )
              }
              counter={open || undefined}
            >
              {watched || alerts.length ? 'View detected secrets' : 'Enable'}
            </Button>
          )}
        </div>
      </div>
    </Frame>
  );
}

const POLICY = `# Security Policy

## Supported Versions

| Version | Supported          |
| ------- | ------------------ |
| latest  | :white_check_mark: |

## Reporting a Vulnerability

Tell people how to report a vulnerability: where to write, how soon you answer,
and what happens when it is accepted or declined.
`;

const badge = (alert: SecretAlert): React.JSX.Element =>
  alert.state === 'open' ? (
    <Icon name='shield' className='mt-1 text-(--c-open)' />
  ) : (
    <Icon name='shield-check' className='mt-1 text-(--c-done)' />
  );

function List({ own }: { own: RepoRecord }): React.JSX.Element {
  const { base } = useRepo();
  const { navigate } = usePage();
  const alerts = useAlerts(own);
  const [state, setState] = useState<'open' | 'resolved'>('open');
  shielding.use((s) => ({ off: s.off[own.volume] }));
  const shown = alerts.filter((alert) => alert.state === state);
  const count = (which: 'open' | 'resolved'): number => alerts.filter((a) => a.state === which).length;
  return (
    <Frame active='secrets'>
      <h2 className='mb-4 text-2xl'>Secret scanning alerts</h2>
      {!scans(own) && !alerts.length ? (
        <Blank
          icon='shield'
          title={own.private ? 'Secret scanning is free for public repositories' : 'Secret scanning is off'}
          action={
            !own.private && (
              <Button look='primary' onClick={() => navigate(`${base}/settings/security`)}>
                Go to settings
              </Button>
            )
          }
        >
          It looks for keys and tokens of more than 200 services in everything that is pushed.
        </Blank>
      ) : (
        <div className='rounded-md border border-(--c-line)'>
          <div className='flex gap-4 rounded-t-md border-b border-(--c-line) bg-(--c-muted) px-4 py-3 text-sm'>
            {(['open', 'resolved'] as const).map((id) => (
              <button
                key={id}
                type='button'
                aria-pressed={id === state}
                onClick={() => setState(id)}
                className={cn('cursor-pointer', id === state ? 'font-semibold' : 'text-(--c-fg2)')}
              >
                {id === 'open' ? 'Open' : 'Closed'} <Counter>{count(id)}</Counter>
              </button>
            ))}
          </div>
          {shown.map((alert) => (
            <div
              key={alert.num}
              className='flex gap-3 border-t border-(--c-line-soft) px-4 py-3 text-sm first:border-t-0 hover:bg-(--c-muted)'
            >
              {badge(alert)}
              <div className='min-w-0'>
                <p>
                  <A
                    to={`${base}/security/secret-scanning/${alert.num}`}
                    className='text-base font-semibold hover:text-(--c-link)'
                  >
                    {alert.type}
                  </A>{' '}
                  <code className='font-mono text-xs break-all text-(--c-fg2)'>{alert.shown}</code>
                </p>
                <p className='text-xs text-(--c-fg2)'>
                  #{alert.num} opened <When at={alert.at} /> • Detected secret in {alert.path}:{alert.line}
                  {alert.bypass && ' • Push protection bypassed'}
                </p>
              </div>
              {alert.resolution && <Pill className='ml-auto'>{RESOLUTIONS[alert.resolution].label}</Pill>}
            </div>
          ))}
          {!shown.length && (
            <Blank
              boxed={false}
              icon='shield-check'
              title={`No ${state === 'open' ? 'open' : 'closed'} alerts`}
            >
              {state === 'open' && 'Nothing that looks like a key or a token stands in this repository.'}
            </Blank>
          )}
        </div>
      )}
    </Frame>
  );
}

/** The lines around the find, with the secret as it stands there. */
function Location({ alert }: { alert: SecretAlert }): React.JSX.Element {
  const { repo, base } = useRepo();
  const { data } = useAsync(
    () => loadFile(repo, alert.sha, alert.path),
    [alert.sha, alert.path],
    `${alert.sha}:${alert.path}`
  );
  const lines = data?.state === 'ok' ? (data.data.text ?? '').split('\n') : [];
  const from = Math.max(1, alert.line - 2);
  return (
    <div className='overflow-hidden rounded-md border border-(--c-line)'>
      <p className='flex flex-wrap items-center gap-x-2 border-b border-(--c-line) bg-(--c-muted) px-4 py-2 text-xs'>
        <A
          to={`${at(base, 'blob', alert.sha, alert.path)}#L${alert.line}`}
          className='font-mono font-semibold break-all hover:text-(--c-link)'
        >
          {alert.path}:{alert.line}
        </A>
        <A to={`${base}/commit/${alert.sha}`} className='ml-auto font-mono text-(--c-link) hover:underline'>
          {alert.sha.slice(0, 7)}
        </A>
      </p>
      <div className='overflow-x-auto py-2 font-mono text-xs leading-5'>
        {lines.slice(from - 1, alert.line + 2).map((text, i) => (
          <div
            key={from + i}
            className={cn('flex w-max min-w-full pr-4', from + i === alert.line && 'bg-(--c-attention-bg)')}
          >
            <span className='w-12 shrink-0 pr-3 text-right text-(--c-fg2) select-none'>{from + i}</span>
            <span className='whitespace-pre'>{text}</span>
          </div>
        ))}
      </div>
    </div>
  );
}

function CloseMenu({ own, alert }: { own: RepoRecord; alert: SecretAlert }): React.JSX.Element {
  const [reason, setReason] = useState<Resolution | null>(null);
  const [comment, setComment] = useState('');
  if (alert.state === 'resolved')
    return (
      <Button size='sm' onClick={() => resolveAlert(own, alert.num, null)}>
        Reopen
      </Button>
    );
  return (
    <Dropdown
      label='Close as'
      className='w-72'
      trigger={
        <Button size='sm' caret>
          Close as
        </Button>
      }
    >
      {(close) => (
        <form
          className='grid gap-1 p-1'
          onSubmit={(e) => {
            e.preventDefault();
            if (!reason) return;
            resolveAlert(own, alert.num, reason, comment);
            close();
          }}
        >
          <b className='px-1 text-xs font-semibold'>Select a reason to close</b>
          {(Object.keys(RESOLUTIONS) as Resolution[]).map((id) => (
            <label
              key={id}
              className='flex cursor-pointer items-start gap-2 rounded-md px-1 py-1.5 hover:bg-(--c-hover)'
            >
              <input
                type='radio'
                name='resolution'
                checked={reason === id}
                onChange={() => setReason(id)}
                className='mt-1'
              />
              <span>
                {RESOLUTIONS[id].label}
                <span className='block text-xs text-(--c-fg2)'>{RESOLUTIONS[id].hint}</span>
              </span>
            </label>
          ))}
          <textarea
            aria-label='Comment'
            placeholder='Add a comment (optional)'
            rows={2}
            maxLength={280}
            value={comment}
            onChange={(e) => setComment(e.target.value)}
            className={areaClass}
          />
          <Button type='submit' look='primary' size='sm' disabled={!reason} className='mt-1 justify-self-end'>
            Close alert
          </Button>
        </form>
      )}
    </Dropdown>
  );
}

function Detail({ own, num }: { own: RepoRecord; num: number }): React.JSX.Element {
  const alert = useAlerts(own).find((one) => one.num === num);
  const account = useMe();
  if (!alert) return <NotFound />;
  const issuer = alert.type.replace(/ (Personal |User )?(Access|API|Bot|Test)\b.*$/, '');
  const dot = 'relative flex items-start gap-2 pb-4 text-sm';
  return (
    <Frame active='secrets'>
      <div className='flex flex-wrap items-start gap-2'>
        <h2 className='min-w-0 flex-1 basis-60 text-2xl'>
          {alert.type} <span className='text-(--c-fg2)'>#{alert.num}</span>
        </h2>
        <CloseMenu own={own} alert={alert} />
      </div>
      <p className='mt-2 mb-4 flex flex-wrap items-center gap-2 border-b border-(--c-line-soft) pb-4 text-sm text-(--c-fg2)'>
        <span
          className={cn(
            'inline-flex h-8 items-center gap-1 rounded-full px-3 font-medium text-white',
            alert.state === 'open' ? 'bg-(--c-green)' : 'bg-[#8250df]'
          )}
        >
          <Icon name={alert.state === 'open' ? 'shield' : 'shield-check'} />
          {alert.state === 'open' ? 'Open' : 'Closed'}
        </span>
        Opened <When at={alert.at} />
      </p>
      {alert.state === 'open' && (
        <Flash tone='warning' icon='alert' className='mb-4'>
          <b className='font-semibold'>Rotate this secret, then close this alert as revoked.</b>
          <ol className='mt-1 list-decimal pl-5'>
            <li>Make a new secret at {issuer} and put it where the old one is used.</li>
            <li>Revoke the old one at {issuer}. Whoever has copied it keeps it until then.</li>
            <li>Look for signs that somebody has used it.</li>
          </ol>
        </Flash>
      )}
      <div className='mb-4 flex items-center gap-2 rounded-md border border-(--c-line) px-4 py-2 text-sm'>
        <Icon name='key' className='text-(--c-fg2)' />
        <code className='min-w-0 flex-1 font-mono text-xs break-all'>{alert.shown}</code>
        <Copy text={alert.shown} label='Copy the shortened secret' />
      </div>
      <h3 className='mb-2 text-sm font-semibold'>Detected in 1 location</h3>
      <Location alert={alert} />
      <div className='mt-6 border-l-2 border-(--c-line-soft) pl-4'>
        <p className={dot}>
          <Icon name='shield' className='mt-0.5 text-(--c-fg2)' />
          <span>
            <b className='font-semibold'>GitHub</b> opened this alert <When at={alert.at} />
          </span>
        </p>
        {alert.bypass && (
          <p className={dot}>
            <Icon name='alert' className='mt-0.5 text-(--c-fg2)' />
            <span>
              <b className='font-semibold'>{own.owner}</b> bypassed push protection as “
              {EXCUSES[alert.bypass]}”
            </span>
          </p>
        )}
        {alert.resolution && (
          <p className={dot}>
            <Icon name='shield-check' className='mt-0.5 text-(--c-done)' />
            <span>
              <b className='font-semibold'>{alert.bypass ? own.owner : asPerson(account).login}</b> closed
              this as {RESOLUTIONS[alert.resolution].label.toLowerCase()}{' '}
              <When at={alert.resolvedAt ?? alert.at} />
              {alert.comment && <span className='block text-(--c-fg2)'>{alert.comment}</span>}
            </span>
          </p>
        )}
      </div>
    </Frame>
  );
}

/** Where the link in a refused push leads. */
function Unblock({ own, id }: { own: RepoRecord; id: string }): React.JSX.Element {
  const { base } = useRepo();
  const { navigate } = usePage();
  shielding.use((s) => ({ held: s.held[own.volume] }));
  const held = heldAt(own, id);
  const [excuse, setExcuse] = useState<Excuse | null>(null);
  if (!held) return <NotFound />;
  return (
    <div className='mx-auto w-full max-w-[640px] px-4 py-8 text-sm'>
      <h1 className='text-2xl'>Push protection</h1>
      {held.allowed ? (
        <Flash tone='success' icon='check-circle-fill' className='mt-4'>
          <b className='font-semibold'>You can now push this secret.</b> Push again within three hours. After
          that it is blocked once more.
        </Flash>
      ) : (
        <Flash tone='danger' icon='shield-lock' className='mt-4'>
          <b className='font-semibold'>{held.type}</b> was found in your push. If somebody can read this
          repository, they can read and use the secret.
        </Flash>
      )}
      <dl className='my-4 grid grid-cols-[auto_1fr] gap-x-4 gap-y-1 rounded-md border border-(--c-line) p-4'>
        <dt className='text-(--c-fg2)'>Secret</dt>
        <dd className='font-mono text-xs leading-5 break-all'>{held.shown}</dd>
        <dt className='text-(--c-fg2)'>Location</dt>
        <dd className='font-mono text-xs leading-5 break-all'>
          {held.path}:{held.line}
        </dd>
        <dt className='text-(--c-fg2)'>Commit</dt>
        <dd className='font-mono text-xs leading-5'>{held.sha.slice(0, 7)}</dd>
      </dl>
      {held.allowed ? (
        <Button onClick={() => navigate(base)}>Go to {own.name}</Button>
      ) : (
        <>
          <ExcusePicker value={excuse} onChange={setExcuse} />
          <Button
            look='danger'
            className='mt-5'
            disabled={!excuse}
            onClick={() => excuse && letThrough(own, held.id, excuse)}
          >
            Allow me to expose this secret
          </Button>
        </>
      )}
    </div>
  );
}

export function SecurityPage({ rest }: { rest: string[] }): React.JSX.Element {
  const { repo, mine } = useRepo();
  const { own } = repo;
  if (!own || !mine) return <NotFound />;
  if (rest[0] !== 'secret-scanning') return <Overview own={own} />;
  if (rest[1] === 'unblock-secret') return <Unblock key={rest[2]} own={own} id={rest[2] ?? ''} />;
  return rest[1] ? <Detail key={rest[1]} own={own} num={Number(rest[1])} /> : <List own={own} />;
}
