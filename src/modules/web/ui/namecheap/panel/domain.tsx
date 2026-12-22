import { Fragment, useState } from 'react';
import cn from 'clsx';
import { Check, HousePlus, House, Package, PlusCircle, Search, Server, Store, Trash2, X } from 'lucide-react';
import { useNow } from '@/kernel/clock';
import { service } from '@/kernel/services';
import { toast } from '@/os/api';
import { useMethodOnFile } from '@/world/methods';
import { usd } from '@/world/money';
import { duration } from '@/ui/format';
import { useDomain } from '../../../engine';
import { HOSTING_NS, isHostingNs } from '../../../engine/hosted/zone';
import { recordProblem } from '../../shared/records';
import {
  finishTransfer,
  lockedUntil,
  rejectTransfer,
  sendAuthCode,
  useTransfers
} from '../../shared/transfer';
import { REGISTRAR, SERVICE } from '../engine/state';
import { Button, focus, Input, Modal, Notice, Select, SHOP, Switch, Tag } from '../kit';
import { ConnectSite } from './connect-site';
import { RedirectEmail } from './forwards';
import { Renew, shortDay } from './pages';
import { RedirectDomain } from './tools';
import type { ReactNode } from 'react';
import type { DnsRecord, DomainRecord } from '@/contracts/web';
import type { Go } from '../shop/frame';

const HELP = 'https://www.namecheap.com/support/knowledgebase/';
const BASIC = ['dns1.registrar-servers.com', 'dns2.registrar-servers.com'];

const Section = ({
  tag,
  help,
  children
}: {
  tag: ReactNode;
  help?: string;
  children: ReactNode;
}): React.JSX.Element => (
  <section className='grid gap-4 border-b border-(--line) py-6 @3xl:grid-cols-[240px_minmax(0,1fr)]'>
    <div>{typeof tag === 'string' ? <Tag help={help}>{tag}</Tag> : tag}</div>
    <div className='min-w-0'>{children}</div>
  </section>
);

function Nameservers({ domain }: { domain: DomainRecord }): React.JSX.Element {
  const now = useNow(1000);
  const basic = domain.nameservers.every((ns) => /registrar-servers\.com$/.test(ns));
  const [mode, setMode] = useState<'basic' | 'hosting' | 'custom'>(
    basic ? 'basic' : domain.nameservers.every(isHostingNs) ? 'hosting' : 'custom'
  );
  const [list, setList] = useState(basic ? ['', ''] : domain.nameservers);
  const [error, setError] = useState<string | null>(null);
  const pending =
    domain.nameserversLiveAt && domain.nameserversLiveAt > now ? domain.nameserversLiveAt - now : 0;
  const wanted =
    mode === 'basic'
      ? BASIC
      : mode === 'hosting'
        ? HOSTING_NS
        : list.map((ns) => ns.trim().toLowerCase()).filter(Boolean);
  const changed = mode === 'basic' ? !basic : wanted.join() !== domain.nameservers.join();
  const save = (): void => {
    if (wanted.length < 2) return setError('Enter at least two nameservers.');
    const wrong = wanted.find((ns) => !/^([a-z0-9-]+\.)+[a-z]{2,}$/.test(ns));
    if (wrong) return setError(`“${wrong}” is not a valid nameserver.`);
    service('web').setNameservers(domain.id, wanted);
    setError(null);
    toast('Success: the nameservers were saved. They work in a few seconds.');
  };
  return (
    <Section tag='Nameservers' help={`${HELP}article.aspx/767/10/how-to-change-dns-for-a-domain/`}>
      <div className='flex flex-wrap items-start gap-4'>
        <div className='w-full max-w-sm'>
          <Select
            aria-label='Nameservers'
            value={mode}
            onChange={(e) => {
              setMode(e.target.value as typeof mode);
              setError(null);
            }}
            className='w-full border-0! border-b! border-dotted! border-(--muted)! rounded-none!'
          >
            <option value='basic'>Namecheap BasicDNS</option>
            <option value='hosting'>Namecheap Web Hosting DNS</option>
            <option value='custom'>Custom DNS</option>
          </Select>
          {mode === 'custom' && (
            <div className='mt-4 space-y-3'>
              {list.map((ns, i) => (
                <span key={i} className='flex items-center gap-2'>
                  <input
                    value={ns}
                    aria-label={`Nameserver ${i + 1}`}
                    placeholder={`ns${i + 1}.nameserver.com`}
                    autoCapitalize='off'
                    spellCheck={false}
                    onChange={(e) => setList(list.map((old, at) => (at === i ? e.target.value : old)))}
                    className='h-9 min-w-0 flex-1 border-b border-dotted border-(--muted) text-base outline-none placeholder:text-(--faint) focus:border-solid focus:border-(--teal) @md:text-sm'
                  />
                  {list.length > 2 && (
                    <button
                      type='button'
                      aria-label={`Remove nameserver ${i + 1}`}
                      className={cn(focus, 'text-(--faint)')}
                      onClick={() => setList(list.filter((_, at) => at !== i))}
                    >
                      <X size={16} />
                    </button>
                  )}
                </span>
              ))}
              <button
                type='button'
                disabled={list.length >= 12}
                onClick={() => setList([...list, ''])}
                className={cn(focus, 'flex items-center gap-2 text-[11px] font-bold text-(--red) uppercase')}
              >
                <PlusCircle size={16} fill='currentColor' stroke='white' /> Add nameserver
              </button>
            </div>
          )}
        </div>
        {changed && (
          <span className='flex gap-2 pt-1'>
            <button
              type='button'
              aria-label='Save nameservers'
              onClick={save}
              className={cn(focus, 'rounded p-1 text-(--teal-ink)')}
            >
              <Check size={22} strokeWidth={3} />
            </button>
            <button
              type='button'
              aria-label='Cancel'
              onClick={() => {
                setMode(basic ? 'basic' : 'custom');
                setList(basic ? ['', ''] : domain.nameservers);
                setError(null);
              }}
              className={cn(focus, 'rounded p-1 text-(--orange)')}
            >
              <X size={22} strokeWidth={3} />
            </button>
          </span>
        )}
      </div>
      {error && (
        <p className='mt-3 text-(--red)' role='alert'>
          {error}
        </p>
      )}
      {pending > 0 && (
        <p className='mt-4 text-(--muted)'>
          The new nameservers are taking effect. About {duration(pending)} left; until then the old ones
          answer.
        </p>
      )}
    </Section>
  );
}

function DomainTab({ domain, go }: { domain: DomainRecord; go: Go }): React.JSX.Element {
  const web = service('web');
  const now = useNow(60_000);
  const onFile = useMethodOnFile(SERVICE);
  const [renewing, setRenewing] = useState(false);
  const stage = web.domainStage(domain);
  const autoRenew = (on: boolean): void => {
    const answer = web.updateDomain(domain.id, { autoRenew: on }, onFile ?? undefined);
    if (!answer.ok) toast(answer.message ?? 'Add a payment method in your profile first.');
  };
  return (
    <>
      <Section tag='Status & Validity' help={HELP}>
        <div className='flex flex-wrap items-center gap-x-8 gap-y-4'>
          <span
            className={cn(
              'flex items-center gap-1.5 rounded px-2.5 py-1 text-xs font-bold text-white uppercase',
              stage === 'active' ? 'bg-(--teal)' : 'bg-(--red)'
            )}
          >
            {stage === 'active' ? <Check size={13} strokeWidth={3} /> : <X size={13} strokeWidth={3} />}
            {stage === 'active' ? 'Active' : stage}
          </span>
          <span className='min-w-0 flex-1 basis-52 text-(--muted)'>
            {shortDay(domain.registeredAt)} - {shortDay(domain.expiresAt)}
          </span>
          <Switch label='Auto-renew' caption='Auto-Renew' on={domain.autoRenew} onChange={autoRenew} />
          <Button onClick={() => setRenewing(true)}>Add years</Button>
        </div>
        {stage !== 'active' && (
          <div className='mt-4'>
            <Notice kind='error'>
              This domain expired on {shortDay(domain.expiresAt)}. Its website and mail do not work until it
              is renewed.
              {stage === 'redemption' && ' The registry adds a redemption fee now.'}
            </Notice>
          </div>
        )}
        {stage === 'active' && domain.expiresAt - now < 30 * 86_400_000 && !domain.autoRenew && (
          <div className='mt-4'>
            <Notice kind='warning'>This domain expires soon and is not renewed automatically.</Notice>
          </div>
        )}
      </Section>
      <Section
        tag={
          <span className='text-lg font-bold text-[#1f2a5a]'>
            Withheld<span className='font-light'>for</span>Privacy
          </span>
        }
      >
        <div className='flex flex-wrap items-center gap-8'>
          <Switch
            label='Privacy protection'
            caption='Protection'
            on={domain.privacy}
            onChange={(privacy) => void web.updateDomain(domain.id, { privacy })}
          />
          <span className='min-w-0 flex-1 basis-52 leading-6 text-(--muted)'>
            {domain.privacy
              ? 'Public WHOIS shows the privacy service instead of your contact details.'
              : 'Your name and address are visible in public WHOIS data.'}
          </span>
          <span className='text-xs font-bold text-(--green)'>FREE</span>
        </div>
      </Section>
      <Nameservers key={domain.nameservers.join()} domain={domain} />
      <Section
        tag='Redirect Domain'
        help={`${HELP}article.aspx/385/2237/how-to-redirect-a-url-for-a-domain/`}
      >
        <RedirectDomain domain={domain} />
      </Section>
      <Section
        tag='Redirect Email'
        help={`${HELP}article.aspx/308/2214/how-to-set-up-free-email-forwarding/`}
      >
        <RedirectEmail domain={domain} />
      </Section>
      <Section tag='Sell Domain'>
        <Button onClick={() => go(`${SHOP}/market/sell/?domain=${domain.name}`)}>List on the market</Button>
      </Section>
      {renewing && <Renew domain={domain} onClose={() => setRenewing(false)} />}
    </>
  );
}

const TYPES = ['A', 'AAAA', 'CNAME', 'MX', 'NS', 'TXT'] as const;
const PLACEHOLDER: Record<DnsRecord['type'], string> = {
  A: 'IP Address',
  AAAA: 'IPv6 Address',
  CNAME: 'Target',
  MX: '10 mail.example.com',
  NS: 'Nameserver',
  TXT: 'Value'
};
const TTLS = [
  [1800, 'Automatic'],
  [60, '1 min'],
  [300, '5 min'],
  [1200, '20 min'],
  [3600, '60 min']
] as const;
const ttlName = (ttl: number): string =>
  TTLS.find(([value]) => value === ttl)?.[1] ?? `${Math.round(ttl / 60)} min`;

interface Draft {
  id?: string;
  type: DnsRecord['type'];
  name: string;
  value: string;
  ttl: number;
}

function AdvancedDns({ domain, onOther }: { domain: DomainRecord; onOther: () => void }): React.JSX.Element {
  const [query, setQuery] = useState('');
  const [chosen, setChosen] = useState<ReadonlySet<string>>(new Set());
  const [draft, setDraft] = useState<Draft | null>(null);
  const [error, setError] = useState<string | null>(null);
  const own = domain.nameservers.every((ns) => /registrar-servers\.com$/.test(ns));
  if (!own)
    return (
      <Section tag='Host Records' help={HELP}>
        <Notice>
          This domain uses custom nameservers ({domain.nameservers.join(', ')}). Its records are managed
          there. To manage them here, switch back to Namecheap BasicDNS.
          <span className='mt-3 block'>
            <Button onClick={onOther}>Change DNS type</Button>
          </span>
        </Notice>
      </Section>
    );
  const rows = domain.dns.filter((r) =>
    `${r.type} ${r.name} ${r.value}`.toLowerCase().includes(query.trim().toLowerCase())
  );
  const save = (): void => {
    if (!draft) return;
    const problem = recordProblem(draft, domain);
    setError(problem);
    if (problem) return;
    service('web').setDns(domain.id, { ...draft, name: draft.name.trim() || '@' });
    setDraft(null);
    toast('Success: the record was saved. It works already.');
  };
  const remove = (ids: string[]): void => {
    for (const id of ids) service('web').removeDns(domain.id, id);
    setChosen(new Set());
    toast(ids.length > 1 ? 'The records were removed' : 'The record was removed');
  };
  const grid =
    'grid grid-cols-[24px_minmax(0,1fr)_32px] items-center gap-x-3 gap-y-1 @3xl:grid-cols-[24px_150px_minmax(0,1fr)_minmax(0,2fr)_110px_64px]';
  const editor = (
    <li className='border-b border-(--line) bg-(--teal-soft) px-2 py-4'>
      <form
        className='grid gap-3 @3xl:grid-cols-[150px_minmax(0,1fr)_minmax(0,2fr)_110px_64px]'
        onSubmit={(event) => {
          event.preventDefault();
          save();
        }}
      >
        <Select
          aria-label='Type'
          value={draft?.type}
          onChange={(e) => draft && setDraft({ ...draft, type: e.target.value as Draft['type'] })}
        >
          {TYPES.map((type) => (
            <option key={type} value={type}>
              {type} Record
            </option>
          ))}
        </Select>
        <Input
          aria-label='Host'
          placeholder='Host'
          value={draft?.name}
          autoCapitalize='off'
          spellCheck={false}
          onChange={(e) => draft && setDraft({ ...draft, name: e.target.value })}
        />
        <Input
          aria-label='Value'
          autoFocus
          autoCapitalize='off'
          spellCheck={false}
          placeholder={draft ? PLACEHOLDER[draft.type] : ''}
          value={draft?.value}
          invalid={!!error}
          onChange={(e) => {
            setError(null);
            if (draft) setDraft({ ...draft, value: e.target.value });
          }}
        />
        <Select
          aria-label='TTL'
          value={draft?.ttl}
          onChange={(e) => draft && setDraft({ ...draft, ttl: Number(e.target.value) })}
        >
          {TTLS.map(([value, label]) => (
            <option key={value} value={value}>
              {label}
            </option>
          ))}
        </Select>
        <span className='flex items-center gap-2'>
          <button type='submit' aria-label='Save record' className={cn(focus, 'rounded text-(--teal-ink)')}>
            <Check size={24} strokeWidth={3} />
          </button>
          <button
            type='button'
            aria-label='Cancel'
            className={cn(focus, 'rounded text-(--orange)')}
            onClick={() => setDraft(null)}
          >
            <X size={24} strokeWidth={3} />
          </button>
        </span>
      </form>
      {error && (
        <p role='alert' className='mt-2 text-(--red)'>
          {error}
        </p>
      )}
    </li>
  );
  return (
    <div className='py-6'>
      <Tag help={`${HELP}article.aspx/319/2237/how-can-i-set-up-an-a-address-record-for-my-domain/`}>
        Host Records
      </Tag>
      <div className='flex flex-wrap items-center gap-3 py-5'>
        <Button
          disabled={!chosen.size}
          className='font-normal! normal-case'
          onClick={() => remove([...chosen])}
        >
          <Trash2 size={14} /> Remove selected
        </Button>
        <span className='relative min-w-0 flex-1 basis-40 @xl:max-w-56'>
          <Input
            value={query}
            type='search'
            placeholder='Search'
            aria-label='Search records'
            className='h-9! pr-9'
            onChange={(e) => setQuery(e.target.value)}
          />
          <Search size={15} className='pointer-events-none absolute top-2.5 right-3 text-(--muted)' />
        </span>
      </div>
      <div className={cn(grid, 'border-y-2 border-(--teal) px-1 py-4 font-bold text-(--muted)')}>
        <input
          type='checkbox'
          aria-label='All records'
          className='size-4 accent-(--teal-ink)'
          checked={!!rows.length && chosen.size === rows.length}
          onChange={(e) => setChosen(new Set(e.target.checked ? rows.map(({ id }) => id) : []))}
        />
        <span>Type</span>
        <span className='hidden @3xl:block'>Host</span>
        <span className='hidden @3xl:block'>Value</span>
        <span className='hidden @3xl:block'>TTL</span>
      </div>
      <ul className='border-b-2 border-(--teal)'>
        {rows.map((r) =>
          draft?.id === r.id ? (
            <Fragment key={r.id}>{editor}</Fragment>
          ) : (
            <li
              key={r.id}
              className={cn(grid, 'border-b border-(--line) px-1 py-3.5 text-(--muted) last:border-0')}
            >
              <input
                type='checkbox'
                aria-label={`${r.type} ${r.name}`}
                className='size-4 accent-(--teal-ink)'
                checked={chosen.has(r.id)}
                onChange={() => {
                  const next = new Set(chosen);
                  if (!next.delete(r.id)) next.add(r.id);
                  setChosen(next);
                }}
              />
              <button
                type='button'
                title='Edit'
                onClick={() => {
                  setError(null);
                  setDraft({ id: r.id, type: r.type, name: r.name, value: r.value, ttl: r.ttl });
                }}
                className={cn(
                  focus,
                  'min-w-0 text-left @3xl:col-span-4 @3xl:grid @3xl:grid-cols-subgrid @3xl:items-center'
                )}
              >
                <span className='text-(--teal-ink) @3xl:hover:underline'>{r.type} Record</span>
                <span className='ml-2 @3xl:ml-0'>{r.name}</span>
                <span className='block truncate @3xl:inline' title={r.value}>
                  {r.value}
                </span>
                <span className='text-[13px] @3xl:text-sm'>{ttlName(r.ttl)}</span>
              </button>
              <button
                type='button'
                aria-label={`Delete ${r.type} ${r.name}`}
                className={cn(focus, 'justify-self-end rounded p-1 hover:text-(--red)')}
                onClick={() => remove([r.id])}
              >
                <Trash2 size={18} />
              </button>
            </li>
          )
        )}
        {!rows.length && !draft && <li className='py-8 text-center text-(--muted)'>No Records Found</li>}
        {draft && !draft.id && editor}
      </ul>
      {!draft && (
        <button
          type='button'
          onClick={() => {
            setError(null);
            setDraft({ type: 'A', name: '', value: '', ttl: 1800 });
          }}
          className={cn(
            focus,
            'mt-3 ml-1 flex items-center gap-2 rounded bg-[#f7f7f7] px-3 py-2 text-[11px] font-bold text-[#b5382a] uppercase'
          )}
        >
          <PlusCircle size={18} fill='var(--red)' stroke='white' /> Add new record
        </button>
      )}
    </div>
  );
}

function SharingTab({ domain }: { domain: DomainRecord }): React.JSX.Element {
  const web = service('web');
  const running = useTransfers()[domain.id];
  const until = lockedUntil(domain);
  const [sent, setSent] = useState(false);
  const [asking, setAsking] = useState(false);
  return (
    <>
      {running && (
        <Section tag='Transfer request'>
          <Notice kind='warning'>
            {running.to} has asked for this domain. Without an answer it moves on {shortDay(running.dueAt)}.
            <span className='mt-3 flex gap-3'>
              <Button
                look='red'
                onClick={() => {
                  finishTransfer(domain.id);
                  toast(`${domain.name} was moved to ${running.to}`);
                }}
              >
                Approve
              </Button>
              <Button onClick={() => rejectTransfer(domain.id)}>Reject</Button>
            </span>
          </Notice>
        </Section>
      )}
      <Section tag='Domain Lock' help={HELP}>
        <div className='flex items-center gap-5'>
          <Switch
            label='Domain lock'
            caption='Lock'
            on={domain.locked !== false}
            onChange={(locked) => {
              web.updateDomain(domain.id, { locked });
              toast(locked ? 'The domain is locked' : 'The domain is unlocked');
            }}
          />
          <p className='min-w-0 leading-6 text-(--muted)'>
            {domain.locked !== false
              ? 'Nobody can transfer this domain to another registrar while it is locked.'
              : 'This domain can be transferred away. Lock it again when you do not need this.'}
          </p>
        </div>
      </Section>
      <Section tag='Transfer out' help={HELP}>
        {until ? (
          <p className='leading-6 text-(--muted)'>
            ICANN does not allow a transfer in the first 60 days. It is possible from {shortDay(until)}.
          </p>
        ) : (
          <div className='grid justify-items-start gap-3'>
            <p className='leading-6 text-(--muted)'>
              The other registrar asks for an auth code (EPP code). We send it to the email address of your
              account.
            </p>
            <Button disabled={domain.locked !== false || !!running} onClick={() => setAsking(true)}>
              Auth code
            </Button>
            {domain.locked !== false && (
              <p className='text-[13px] text-(--muted)'>Unlock the domain first.</p>
            )}
            {sent && <Notice kind='good'>The code is on its way to your inbox.</Notice>}
          </div>
        )}
      </Section>
      {asking && (
        <Modal
          title='Send auth code'
          onClose={() => setAsking(false)}
          action='Send'
          onAction={() => {
            sendAuthCode(domain);
            setAsking(false);
            setSent(true);
          }}
        >
          Whoever has this code can take over {domain.name}. We send it only to your own address.
        </Modal>
      )}
    </>
  );
}

const TABS = [
  ['domain', 'Domain', House],
  ['products', 'Products', Package],
  ['sharing', 'Sharing & Transfer', HousePlus],
  ['advancedns', 'Advanced DNS', Server]
] as const;

export function ControlPanel({ name, tab, go }: { name: string; tab: string; go: Go }): React.JSX.Element {
  const domain = useDomain(name);
  if (!domain || domain.registrar !== REGISTRAR)
    return (
      <Notice kind='error'>
        {name} is not registered with this account.
        <span className='mt-3 block'>
          <Button onClick={() => go('/domains/list/')}>Domain list</Button>
        </span>
      </Notice>
    );
  const active = TABS.some(([id]) => id === tab) ? tab : 'domain';
  const open = (to: string): void => go(`/Domains/DomainControlPanel/${name}/${to}`);
  return (
    <>
      <div className='mb-6 flex items-center gap-4'>
        <span className='grid size-11 shrink-0 place-items-center rounded-full bg-[#ffc423] text-white'>
          <Store size={22} />
        </span>
        <h1 className='min-w-0 text-[22px] font-bold break-all text-(--muted)'>{domain.name}</h1>
      </div>
      <div
        role='tablist'
        aria-label={domain.name}
        className='grid grid-cols-4 border-y-2 border-(--teal) bg-[#f1f1f1] @3xl:flex @3xl:pl-[240px]'
      >
        {TABS.map(([id, label, Icon]) => (
          <button
            key={id}
            type='button'
            role='tab'
            aria-selected={active === id}
            onClick={() => open(id)}
            className={cn(
              'relative grid min-h-[70px] justify-items-center gap-1.5 border-r border-(--line) px-1 pt-3 pb-2.5 text-[11px] font-bold outline-none focus-visible:underline @3xl:min-w-[130px] @3xl:px-5 @3xl:text-sm',
              active === id ? 'bg-(--teal) text-white' : 'text-(--muted) hover:bg-[#e6e6e6]'
            )}
          >
            <Icon size={20} />
            <span className='leading-tight'>{label}</span>
            {active === id && (
              <span className='absolute bottom-0 left-1/2 -translate-x-1/2 border-x-8 border-b-8 border-x-transparent border-b-white' />
            )}
          </button>
        ))}
      </div>
      {(active === 'domain' || active === 'advancedns') && (
        <div className='pt-5 empty:hidden'>
          <ConnectSite domain={domain} />
        </div>
      )}
      {active === 'domain' && <DomainTab domain={domain} go={go} />}
      {active === 'products' && (
        <Section tag='Products'>
          <ul className='divide-y divide-(--hair)'>
            <li className='flex flex-wrap items-center justify-between gap-3 pb-3'>
              <span>
                <b className='text-(--muted)'>Domain registration</b>
                <span className='block text-(--muted)'>
                  Until {shortDay(domain.expiresAt)}, then {usd(domain.renewalCents)} a year
                </span>
              </span>
              <Button onClick={() => open('domain')}>Manage</Button>
            </li>
            <li className='flex flex-wrap items-center justify-between gap-3 py-3'>
              <span>
                <b className='text-(--muted)'>Domain Privacy</b>
                <span className='block text-(--muted)'>{domain.privacy ? 'On, free' : 'Off'}</span>
              </span>
              <Button
                onClick={() => void service('web').updateDomain(domain.id, { privacy: !domain.privacy })}
              >
                {domain.privacy ? 'Turn off' : 'Turn on'}
              </Button>
            </li>
          </ul>
        </Section>
      )}
      {active === 'sharing' && <SharingTab domain={domain} />}
      {active === 'advancedns' && <AdvancedDns domain={domain} onOther={() => open('domain')} />}
      <Button
        look='plain'
        className='mt-8 px-0! tracking-normal! normal-case!'
        onClick={() => go(`${SHOP}/support/live-chat/`)}
      >
        Questions? Ask our support
      </Button>
    </>
  );
}
