import { useState } from 'react';
import cn from 'clsx';
import { Filter, House, PlayCircle, RefreshCw, Search, ShieldCheck } from 'lucide-react';
import { clock } from '@/kernel/clock';
import { service } from '@/kernel/services';
import { toast } from '@/os/api';
import { updateAccount, useAccount } from '@/world/accounts';
import { setMethodOnFile, useMethodOnFile } from '@/world/methods';
import { usd } from '@/world/money';
import { BrandLogo } from '@/ui/brand-logo';
import { Menu } from '@/ui/menu';
import { PayWith } from '@/ui/pay-with';
import { names } from '../../../engine/names';
import { namecheap, SERVICE } from '../engine/state';
import { Button, css, Field, focus, Input, Modal, Notice, payLook, SHOP } from '../kit';
import { SearchBox } from '../shop/search';
import { useExpiring, useMyDomains } from './frame';
import { ApiAccess } from './tools';
import type { DomainRecord } from '@/contracts/web';
import type { PaySource } from '@/contracts/money';
import type { Go } from '../shop/frame';

export const shortDay = (at: number): string =>
  new Date(at).toLocaleDateString('en-US', { dateStyle: 'medium' });

const controlPanel = (name: string, tab = 'domain'): string => `/Domains/DomainControlPanel/${name}/${tab}`;

export function Renew({ domain, onClose }: { domain: DomainRecord; onClose: () => void }): React.JSX.Element {
  const onFile = useMethodOnFile(SERVICE);
  const [source, setSource] = useState<PaySource | null>(onFile);
  const [years, setYears] = useState(1);
  const [error, setError] = useState<string | null>(null);
  const most = Math.max(1, 10 - Math.ceil((domain.expiresAt - clock.now()) / (365 * 86_400_000)));
  return (
    <Modal
      title={`Add years to ${domain.name}`}
      onClose={onClose}
      action={`Pay ${usd(domain.renewalCents * years)}`}
      disabled={!source}
      onAction={() => {
        if (!source) return;
        const answer = service('web').renewDomain(domain.id, years, source);
        if (!answer.ok) return setError(answer.message ?? 'The payment did not go through.');
        setMethodOnFile(SERVICE, source);
        toast(
          `${domain.name} is renewed until ${shortDay(
            service('web')
              .domains()
              .find((d) => d.id === domain.id)!.expiresAt
          )}`
        );
        onClose();
      }}
    >
      <div className='grid grid-cols-[minmax(0,1fr)] gap-5'>
        <Field
          label='Years'
          hint={`${usd(domain.renewalCents)} per year. A domain can be registered for 10 years at most.`}
        >
          {(id) => (
            <Input
              id={id}
              type='number'
              min={1}
              max={most}
              value={years}
              onChange={(event) =>
                setYears(Math.min(most, Math.max(1, Math.round(Number(event.target.value) || 1))))
              }
              className='max-w-28'
            />
          )}
        </Field>
        <PayWith value={source} onChange={setSource} autoSelect appearance={payLook} />
        {error && <Notice kind='error'>{error}</Notice>}
      </div>
    </Modal>
  );
}

export function DomainTable({
  domains,
  go,
  title
}: {
  domains: DomainRecord[];
  go: Go;
  title: string;
}): React.JSX.Element {
  const [query, setQuery] = useState('');
  const [chosen, setChosen] = useState<ReadonlySet<string>>(new Set());
  const [filter, setFilter] = useState<'all' | 'renewing' | 'manual' | 'expired'>('all');
  const now = clock.now();
  const rows = domains.filter(
    (d) =>
      d.name.includes(query.trim().toLowerCase()) &&
      (filter === 'all' ||
        (filter === 'renewing' && d.autoRenew) ||
        (filter === 'manual' && !d.autoRenew) ||
        (filter === 'expired' && d.expiresAt < now))
  );
  const picked = rows.filter(({ id }) => chosen.has(id));
  const each = (run: (d: DomainRecord) => { ok: boolean; message?: string }, done: string): void => {
    const failed = picked.map(run).find(({ ok }) => !ok);
    toast(failed?.message ?? done);
    setChosen(new Set());
  };
  const web = service('web');
  return (
    <>
      <div className='flex items-center gap-4 border-b border-(--line) pb-5'>
        <h1 className='text-2xl font-light text-(--muted)'>{title}</h1>
        <button
          type='button'
          onClick={() => {
            setQuery('');
            setFilter('all');
            setChosen(new Set());
          }}
          className={cn(focus, 'flex items-center gap-1.5 text-[11px] font-bold text-(--teal-ink) uppercase')}
        >
          <RefreshCw size={12} /> Refresh
        </button>
      </div>
      <div className='flex flex-wrap gap-3 py-5'>
        <Menu
          label='Actions'
          align='start'
          className={cn(
            css.namecheap,
            'min-w-52 rounded border border-(--line) bg-white py-1 text-sm shadow-lg'
          )}
          itemClassName='px-4 py-2 focus:bg-(--teal-soft)'
          items={[
            {
              label: 'Turn auto-renew on',
              disabled: !picked.length,
              onSelect: () => each((d) => web.updateDomain(d.id, { autoRenew: true }), 'Auto-renew is on')
            },
            {
              label: 'Turn auto-renew off',
              disabled: !picked.length,
              onSelect: () => each((d) => web.updateDomain(d.id, { autoRenew: false }), 'Auto-renew is off')
            },
            {
              label: 'Lock',
              disabled: !picked.length,
              onSelect: () => each((d) => web.updateDomain(d.id, { locked: true }), 'The domains are locked')
            },
            {
              label: 'Unlock',
              disabled: !picked.length,
              onSelect: () =>
                each((d) => web.updateDomain(d.id, { locked: false }), 'The domains are unlocked')
            }
          ]}
          trigger={
            <button
              type='button'
              className={cn(
                focus,
                'flex h-9 items-center gap-2 rounded-[3px] border border-[#c9c9c9] bg-linear-to-b from-white to-[#ececec] px-3 text-(--muted)'
              )}
            >
              <PlayCircle size={15} /> Actions ▾
            </button>
          }
        />
        <Menu
          label='Filters'
          align='start'
          className={cn(
            css.namecheap,
            'min-w-48 rounded border border-(--line) bg-white py-1 text-sm shadow-lg'
          )}
          itemClassName='px-4 py-2 focus:bg-(--teal-soft)'
          items={(
            [
              ['all', 'All domains'],
              ['renewing', 'Auto-renew on'],
              ['manual', 'Auto-renew off'],
              ['expired', 'Expired']
            ] as const
          ).map(([id, label]) => ({ label, checked: filter === id, onSelect: () => setFilter(id) }))}
          trigger={
            <button
              type='button'
              className={cn(
                focus,
                'flex h-9 items-center gap-2 rounded-[3px] border border-[#c9c9c9] bg-linear-to-b from-white to-[#ececec] px-3 text-(--muted)'
              )}
            >
              <Filter size={14} /> {filter === 'all' ? 'Filters' : 'Filtered'} ▾
            </button>
          }
        />
        <span className='relative min-w-0 flex-1 basis-40 @xl:max-w-56'>
          <Input
            value={query}
            type='search'
            placeholder='Search'
            aria-label='Search domains'
            className='h-9! pr-9'
            onChange={(e) => setQuery(e.target.value)}
          />
          <Search size={15} className='pointer-events-none absolute top-2.5 right-3 text-(--muted)' />
        </span>
      </div>
      <div className='grid grid-cols-[28px_minmax(0,1fr)_auto] items-center gap-x-3 border-y-2 border-(--teal) py-4 font-bold text-(--muted) @2xl:grid-cols-[28px_minmax(0,1.5fr)_minmax(0,1fr)_120px_100px]'>
        <input
          type='checkbox'
          aria-label='All'
          className='size-4 accent-(--teal-ink)'
          checked={!!rows.length && picked.length === rows.length}
          onChange={(e) => setChosen(new Set(e.target.checked ? rows.map(({ id }) => id) : []))}
        />
        <span>All</span>
        <span className='hidden @2xl:block'>Products</span>
        <span className='hidden @2xl:block'>Expiration</span>
      </div>
      <ul>
        {rows.map((d) => (
          <li
            key={d.id}
            className='grid grid-cols-[28px_minmax(0,1fr)_auto] items-center gap-x-3 gap-y-1 border-b border-(--line) py-4 @2xl:grid-cols-[28px_minmax(0,1.5fr)_minmax(0,1fr)_120px_100px]'
          >
            <input
              type='checkbox'
              aria-label={d.name}
              className='size-4 accent-(--teal-ink)'
              checked={chosen.has(d.id)}
              onChange={() => {
                const next = new Set(chosen);
                if (!next.delete(d.id)) next.add(d.id);
                setChosen(next);
              }}
            />
            <span className='flex min-w-0 items-center gap-2.5'>
              <BrandLogo brand='namecheap' size={16} />
              <button
                type='button'
                className={cn(focus, 'truncate text-[15px] font-bold text-(--muted) hover:text-(--orange)')}
                onClick={() => go(controlPanel(d.name))}
              >
                {d.name}
              </button>
            </span>
            <span className='col-start-2 flex gap-3 text-(--muted) @2xl:col-start-3 @2xl:row-start-1'>
              <span title='Domain' className='relative'>
                <House size={18} />
              </span>
              {d.privacy && (
                <span title='Domain privacy'>
                  <ShieldCheck size={18} className='text-(--teal)' />
                </span>
              )}
              <span className={cn('text-[13px] @2xl:hidden', d.expiresAt < now && 'text-(--red)')}>
                {shortDay(d.expiresAt)}
              </span>
            </span>
            <span
              className={cn(
                'hidden font-bold @2xl:col-start-4 @2xl:row-start-1 @2xl:block',
                d.expiresAt < now ? 'text-(--red)' : 'text-(--muted)'
              )}
            >
              {shortDay(d.expiresAt)}
            </span>
            <Button
              className='col-start-3 row-start-1 px-3! text-[11px]! @2xl:col-start-5'
              onClick={() => go(controlPanel(d.name))}
            >
              Manage
            </Button>
          </li>
        ))}
      </ul>
      {!rows.length && (
        <p className='border-b border-(--line) py-12 text-center text-(--muted)'>
          {domains.length ? 'No domain matches.' : 'No Domains Found'}
        </p>
      )}
    </>
  );
}

/** The registrar has to know that the owner's address works, or the names go off the net. */
function Unverified(): React.JSX.Element | null {
  const { contact } = names.use((s) => ({ contact: s.contact }));
  if (!contact || contact.done) return null;
  return (
    <div className='mb-6'>
      <Notice kind={contact.dueAt < clock.now() ? 'error' : 'warning'}>
        {contact.dueAt < clock.now()
          ? 'Your domains are on hold. Open the email from us and confirm your address to bring them back.'
          : `Confirm ${contact.email} by ${shortDay(contact.dueAt)}. We sent you an email with a link.`}
      </Notice>
    </div>
  );
}

/** Bought from somebody and not handed over yet. */
function OnTheirWay({ go }: { go: Go }): React.JSX.Element | null {
  const moves = names.use((s) => ({ list: Object.values(s.moves) })).list;
  if (!moves.length) return null;
  return (
    <section className='mb-8'>
      <h2 className='text-xl font-light text-(--muted)'>On their way to you</h2>
      <ul className='mt-3 border-t-2 border-(--teal)'>
        {moves.map(({ id, name, via, dueAt, talkId }) => (
          <li key={id} className='flex items-center gap-3 border-b border-(--line) py-3'>
            <span className='min-w-0 flex-1'>
              <b className='block truncate text-[15px] text-(--muted)'>{name}</b>
              <span className='text-[13px] text-(--muted)'>
                From {via}, expected by {shortDay(dueAt)}
              </span>
            </span>
            {talkId && <Button onClick={() => go(`${SHOP}/domains/offers/?id=${talkId}`)}>View</Button>}
          </li>
        ))}
      </ul>
    </section>
  );
}

export function DomainListPage({ go }: { go: Go }): React.JSX.Element {
  const domains = useMyDomains();
  return (
    <>
      <Unverified />
      <OnTheirWay go={go} />
      <DomainTable domains={domains} go={go} title='Domain List' />
      {!domains.length && (
        <div className='mt-8 max-w-xl'>
          <SearchBox go={(to) => go(`${SHOP}${to}`)} />
        </div>
      )}
    </>
  );
}

export function ExpiringPage({ go }: { go: Go }): React.JSX.Element {
  return <DomainTable domains={useExpiring()} go={go} title='Expiring / Expired' />;
}

export function Dashboard({ go }: { go: Go }): React.JSX.Element {
  const domains = useMyDomains();
  const expiring = useExpiring();
  const orders = namecheap.use((s) => s.orders);
  const box = 'rounded border border-(--line) p-5';
  return (
    <>
      <h1 className='border-b border-(--line) pb-5 text-2xl font-light text-(--muted)'>Dashboard</h1>
      <div className='mt-6 max-w-2xl'>
        <SearchBox go={(to) => go(`${SHOP}${to}`)} />
      </div>
      <div className='mt-8 grid gap-5 @2xl:grid-cols-2 @5xl:grid-cols-3'>
        <section className={box}>
          <h2 className='font-bold text-(--muted)'>Domains</h2>
          <p className='my-3 text-4xl font-light text-(--strong)'>{domains.length}</p>
          <Button onClick={() => go('/domains/list/')}>Domain list</Button>
        </section>
        <section className={box}>
          <h2 className='font-bold text-(--muted)'>Expiring in 30 days</h2>
          <p className={cn('my-3 text-4xl font-light', expiring.length ? 'text-(--red)' : 'text-(--strong)')}>
            {expiring.length}
          </p>
          <Button onClick={() => go('/ExpiringProducts')}>View</Button>
        </section>
        <section className={box}>
          <h2 className='font-bold text-(--muted)'>Last order</h2>
          <p className='my-3 text-4xl font-light text-(--strong)'>
            {orders[0] ? usd(orders[0].totalCents) : 'None'}
          </p>
          <Button onClick={() => go('/Profile/Billing/Orders')}>Orders</Button>
        </section>
      </div>
    </>
  );
}

export function OrdersPage(): React.JSX.Element {
  const orders = namecheap.use((s) => s.orders);
  return (
    <>
      <h1 className='border-b border-(--line) pb-5 text-2xl font-light text-(--muted)'>Orders</h1>
      {orders.map((order) => (
        <section key={order.id} className='border-b border-(--line) py-5'>
          <div className='flex flex-wrap items-baseline justify-between gap-2'>
            <h2 className='font-bold text-(--muted)'>Order {order.id}</h2>
            <span className='text-(--muted)'>{shortDay(order.at)}</span>
          </div>
          <ul className='mt-3 space-y-1'>
            {order.lines.map((line) => (
              <li key={line.name} className='flex justify-between gap-4'>
                <span className='min-w-0 break-all'>
                  {line.name}, {line.text}
                  {line.failed && <span className='text-(--red)'> (paid back)</span>}
                </span>
                <span className='tabular-nums'>{usd(line.cents)}</span>
              </li>
            ))}
            {order.feeCents > 0 && (
              <li className='flex justify-between'>
                ICANN fees <span className='tabular-nums'>{usd(order.feeCents)}</span>
              </li>
            )}
            <li className='flex justify-between font-bold text-(--strong)'>
              Total <span className='tabular-nums'>{usd(order.totalCents - order.refundedCents)}</span>
            </li>
          </ul>
        </section>
      ))}
      {!orders.length && <p className='py-12 text-center text-(--muted)'>No Orders Found</p>}
    </>
  );
}

export function ProfilePage(): React.JSX.Element {
  const account = useAccount(SERVICE);
  const onFile = useMethodOnFile(SERVICE);
  const [name, setName] = useState(account?.displayName ?? '');
  if (!account) return <></>;
  return (
    <>
      <h1 className='border-b border-(--line) pb-5 text-2xl font-light text-(--muted)'>Profile</h1>
      <form
        className='mt-6 grid max-w-md gap-5'
        onSubmit={(event) => {
          event.preventDefault();
          updateAccount(account.id, { displayName: name.trim() });
          toast('Profile saved');
        }}
      >
        <Field label='Username'>{(id) => <Input id={id} value={account.username ?? ''} disabled />}</Field>
        <Field label='Primary email'>{(id) => <Input id={id} value={account.email ?? ''} disabled />}</Field>
        <Field label='Name'>
          {(id) => <Input id={id} value={name} maxLength={60} onChange={(e) => setName(e.target.value)} />}
        </Field>
        <Button
          type='submit'
          look='red'
          className='justify-self-start'
          disabled={!name.trim() || name === account.displayName}
        >
          Save changes
        </Button>
      </form>
      <h2 className='mt-10 mb-4 text-xl font-light text-(--muted)'>Payment method for auto-renewals</h2>
      <div className='max-w-xl'>
        <PayWith
          value={onFile}
          onChange={(source) => source && setMethodOnFile(SERVICE, source)}
          appearance={payLook}
        />
      </div>
      <ApiAccess user={account.username ?? ''} />
    </>
  );
}
