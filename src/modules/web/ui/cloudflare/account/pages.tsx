import { useState } from 'react';
import cn from 'clsx';
import { ArrowRight, Check, Globe, Plus, Search, Star } from 'lucide-react';
import { DAY, useNow } from '@/kernel/clock';
import { service } from '@/kernel/services';
import { openUrl, toast } from '@/os/api';
import { useAccount } from '@/world/accounts';
import { setMethodOnFile, useMethodOnFile } from '@/world/methods';
import { money, usd } from '@/world/money';
import { compact, fullDate } from '@/ui/format';
import { PayWith } from '@/ui/pay-with';
import { Spinner } from '@/ui/spinner';
import { SupportChat } from '../../shared/chat';
import { register, SUPPORT } from '../engine';
import { useEdgeTraffic } from '../engine/analytics';
import { cloudflare, REGISTRAR, SERVICE, useAudit, useSites } from '../engine/state';
import { addSite, awaitNameservers, downgradeSite, PRO_PRICE } from '../engine/zones';
import {
  finishTransfer,
  lockedUntil,
  rejectTransfer,
  sendAuthCode,
  startTransfer,
  transferQuote,
  useTransfers
} from '../../shared/transfer';
import { TLDS, useDomains, cleanDomain, domainProblem, relatedNames } from '../../../engine';
import { blend, useFreeNames } from '../../shared/free-names';
import { Button, Card, Field, focus, Input, longDay, Modal, Note, payLook, Pill, Switch } from '../kit';
import { Page } from '../shell';
import { UpgradeDialog } from '../zone/overview';
import { RecordTable } from '../zone/records';
import type { DomainQuote, DomainRecord } from '@/contracts/web';
import type { PaySource } from '@/contracts/money';
import type { Site } from '../engine/state';
import type { Go } from '../shell';

const STATUS: Record<Site['status'], [tone: 'good' | 'wait', label: string]> = {
  setup: ['wait', 'Setup not finished'],
  pending: ['wait', 'Pending nameserver update'],
  active: ['good', 'Active'],
  moved: ['wait', 'Moved']
};

function SiteRow({ site, go }: { site: Site; go: Go }): React.JSX.Element {
  const { totals } = useEdgeTraffic(site, DAY, 24);
  const [tone, label] = STATUS[site.status];
  return (
    <button
      type='button'
      onClick={() => go(site.status === 'setup' ? `/add-site/${site.name}` : `/${site.name}`)}
      className={cn(
        focus,
        'grid w-full grid-cols-[minmax(0,1fr)_auto] items-center gap-3 border-b border-(--line) px-4 py-3 text-left last:border-0 hover:bg-(--hover) @3xl:grid-cols-[minmax(0,2fr)_220px_120px_80px]'
      )}
    >
      <span className='flex min-w-0 items-center gap-2 font-medium'>
        <span className='truncate'>{site.name}</span>
        {site.starred && <Star size={14} className='shrink-0 fill-[#f5b301] text-[#f5b301]' />}
      </span>
      <span>
        <Pill tone={tone}>{label}</Pill>
      </span>
      <span className='hidden tabular-nums @3xl:block'>
        {site.status === 'active' ? compact(totals.visitors) : '—'}
      </span>
      <span className='hidden @3xl:block'>{site.plan === 'pro' ? 'Pro' : 'Free'}</span>
    </button>
  );
}

function SiteList({ sites, go }: { sites: Site[]; go: Go }): React.JSX.Element {
  return (
    <Card className='overflow-hidden'>
      <div className='hidden grid-cols-[minmax(0,2fr)_220px_120px_80px] gap-3 border-b border-(--line) px-4 py-3 font-medium @3xl:grid'>
        <span>Domain</span>
        <span>Status</span>
        <span>Visitors (24h)</span>
        <span>Plan</span>
      </div>
      {sites.map((site) => (
        <SiteRow key={site.id} site={site} go={go} />
      ))}
    </Card>
  );
}

const NoSites = ({ go }: { go: Go }): React.JSX.Element => (
  <Card className='px-6 py-14 text-center'>
    <Globe size={32} strokeWidth={1.4} className='mx-auto text-(--faint)' />
    <h2 className='mt-4 text-base font-semibold'>Connect your domain</h2>
    <p className='mx-auto mt-1 max-w-md leading-6 text-(--muted)'>
      Add a domain you own to manage its DNS here and to speed up and protect its website.
    </p>
    <div className='mt-5 flex flex-wrap justify-center gap-2'>
      <Button look='primary' onClick={() => go('/add-site')}>
        <Plus size={15} /> Connect a domain
      </Button>
      <Button onClick={() => go('/registrar/register')}>Buy a domain</Button>
    </div>
  </Card>
);

export function HomePage({ go }: { go: Go }): React.JSX.Element {
  const account = useAccount(SERVICE);
  const sites = useSites();
  return (
    <Page title={`Welcome, ${account?.displayName.split(' ')[0] ?? ''}`} text={account?.email}>
      {sites.length ? (
        <>
          <div className='flex items-center justify-between'>
            <h2 className='text-base font-semibold'>Your domains</h2>
            <Button look='link' onClick={() => go('/domains')}>
              View all <ArrowRight size={14} />
            </Button>
          </div>
          <SiteList sites={sites.slice(0, 5)} go={go} />
        </>
      ) : (
        <NoSites go={go} />
      )}
    </Page>
  );
}

export function DomainsPage({ go }: { go: Go }): React.JSX.Element {
  const sites = useSites();
  const [query, setQuery] = useState('');
  const shown = sites.filter((s) => s.name.includes(query.trim().toLowerCase()));
  return (
    <Page
      title='Domains'
      text='Websites and applications whose DNS runs on Cloudflare.'
      side={
        <Button look='primary' onClick={() => go('/add-site')}>
          <Plus size={15} /> Onboard a domain
        </Button>
      }
    >
      {sites.length ? (
        <>
          <span className='relative block max-w-md'>
            <Search size={15} className='absolute top-2.5 left-3 text-(--muted)' />
            <Input
              type='search'
              className='pl-9'
              placeholder='Search domains'
              aria-label='Search domains'
              value={query}
              onChange={(e) => setQuery(e.target.value)}
            />
          </span>
          {shown.length ? (
            <SiteList sites={shown} go={go} />
          ) : (
            <Card className='px-5 py-10 text-center text-(--muted)'>No domains match.</Card>
          )}
        </>
      ) : (
        <NoSites go={go} />
      )}
    </Page>
  );
}

const PLANS = [
  {
    id: 'free',
    name: 'Free',
    price: '$0',
    points: ['DNS management', 'Universal SSL certificate', 'Global caching', '200 DNS records']
  },
  {
    id: 'pro',
    name: 'Pro',
    price: `${usd(PRO_PRICE).replace('.00', '')}/month`,
    points: [
      'Everything in Free',
      '3,500 DNS records',
      '12 months of analytics',
      'Support answers within hours'
    ]
  }
] as const;

export function AddSitePage({ name, step, go }: { name?: string; step?: string; go: Go }): React.JSX.Element {
  const account = useAccount(SERVICE);
  const { site } = cloudflare.use((s) => ({
    site: Object.values(s.sites).find((z) => z.name === name && z.owner === account?.id)
  }));
  const [text, setText] = useState('');
  const [busy, setBusy] = useState(false);
  const [error, setError] = useState<string | null>(null);
  const [paying, setPaying] = useState(false);
  const [editing, setEditing] = useState<string | null>(null);
  if (!site)
    return (
      <Page
        title='Connect a domain'
        text='Protect and speed up your website by routing it through Cloudflare.'
      >
        <Card className='p-5'>
          <form
            className='grid max-w-lg gap-4'
            onSubmit={(event) => {
              event.preventDefault();
              setError(null);
              setBusy(true);
              void addSite(text)
                .then((added) =>
                  go(added.status === 'setup' ? `/add-site/${added.name}` : `/${added.name}`, {
                    replace: true
                  })
                )
                .catch((problem: Error) => setError(problem.message))
                .finally(() => setBusy(false));
            }}
          >
            <Field
              label='Enter an existing domain'
              error={error}
              hint='We look up the DNS records it has now and copy them.'
            >
              {(id) => (
                <Input
                  id={id}
                  autoFocus
                  autoCapitalize='off'
                  spellCheck={false}
                  placeholder='example.com'
                  value={text}
                  invalid={!!error}
                  onChange={(e) => setText(e.target.value)}
                />
              )}
            </Field>
            <Button
              type='submit'
              look='primary'
              className='justify-self-start'
              busy={busy}
              disabled={!text.trim()}
            >
              Continue
            </Button>
          </form>
        </Card>
        <p className='text-(--muted)'>
          No domain yet?{' '}
          <button
            type='button'
            className={cn(focus, 'text-(--blue-ink) hover:underline')}
            onClick={() => go('/registrar/register')}
          >
            Register a new domain
          </button>
        </p>
      </Page>
    );
  if (step === 'records')
    return (
      <Page
        wide
        title='Review your DNS records'
        text={`We found ${site.records.length} ${site.records.length === 1 ? 'record' : 'records'}. Compare them with your current provider before you go on.`}
        side={
          <Button
            look='primary'
            onClick={() => {
              awaitNameservers(site.id);
              go(`/${site.name}`, { replace: true });
            }}
          >
            Continue to activation
          </Button>
        }
      >
        <RecordTable site={site} editing={editing} onEdit={setEditing} />
      </Page>
    );
  const review = (): void => go(`/add-site/${site.name}/records`);
  return (
    <Page title={`Select a plan for ${site.name}`}>
      <div className='grid gap-5 @2xl:grid-cols-2'>
        {PLANS.map((plan) => (
          <Card key={plan.id} className='flex flex-col p-5'>
            <h2 className='text-lg font-semibold'>{plan.name}</h2>
            <p className='mt-1 text-2xl font-semibold tracking-[-0.02em]'>{plan.price}</p>
            <ul className='my-5 grid flex-1 content-start gap-2 text-(--soft)'>
              {plan.points.map((point) => (
                <li key={point} className='flex gap-2'>
                  <Check size={16} className='mt-0.5 shrink-0 text-(--good)' /> {point}
                </li>
              ))}
            </ul>
            <Button
              look={plan.id === 'free' ? 'primary' : 'secondary'}
              onClick={() => (plan.id === 'free' ? review() : setPaying(true))}
              disabled={plan.id === 'pro' && site.plan === 'pro'}
            >
              {site.plan === 'pro' && plan.id === 'pro' ? 'Selected' : 'Select plan'}
            </Button>
          </Card>
        ))}
      </div>
      {site.plan === 'pro' && (
        <Button look='primary' className='justify-self-start' onClick={review}>
          Continue
        </Button>
      )}
      {paying && <UpgradeDialog site={site} onClose={() => setPaying(false)} />}
    </Page>
  );
}

/* ------------------------------------------------------ registrar -------------------------------------------------- */

const ENDINGS = ['com', 'net', 'org', 'dev', 'app', 'io', 'ai', 'xyz', 'co', 'me'];

function BuyDialog({
  quote,
  onClose,
  onDone
}: {
  quote: DomainQuote;
  onClose: () => void;
  onDone: () => void;
}): React.JSX.Element {
  const onFile = useMethodOnFile(SERVICE);
  const [source, setSource] = useState<PaySource | null>(onFile);
  const [years, setYears] = useState(quote.minYears);
  const [busy, setBusy] = useState(false);
  const [error, setError] = useState<string | null>(null);
  const total = quote.priceCents + quote.renewalCents * (years - 1);
  return (
    <Modal
      title={`Register ${quote.name}`}
      onClose={onClose}
      action={`Complete purchase, ${usd(total)}`}
      busy={busy}
      disabled={!source}
      onAction={() => {
        if (!source) return;
        setBusy(true);
        setError(null);
        void register(quote.name, { registrar: REGISTRAR, years, autoRenew: true, privacy: true, source })
          .then(() => {
            setMethodOnFile(SERVICE, source);
            onDone();
          })
          .catch((problem: Error) => {
            setError(problem.message);
            setBusy(false);
          });
      }}
    >
      <Field
        label='Payment option'
        hint={`Renews automatically at ${usd(quote.renewalCents)} per year. WHOIS redaction is included.`}
      >
        {(id) => (
          <select
            id={id}
            value={years}
            onChange={(e) => setYears(Number(e.target.value))}
            className='h-9 rounded-lg border border-(--edge) bg-(--card) px-2'
          >
            {Array.from({ length: 10 }, (_, i) => i + 1)
              .filter((n) => n % quote.minYears === 0)
              .map((n) => (
                <option key={n} value={n}>
                  {n} {n === 1 ? 'year' : 'years'}: {usd(quote.priceCents + quote.renewalCents * (n - 1))}
                </option>
              ))}
          </select>
        )}
      </Field>
      <PayWith value={source} onChange={setSource} autoSelect appearance={payLook} />
      {error && <Note kind='error'>{error}</Note>}
    </Modal>
  );
}

function namesFor(query: string): string[] {
  const clean = cleanDomain(query.replace(/[^\w.-]+/g, ''));
  const [label, ...rest] = clean.split('.');
  const tld = rest.join('.');
  const [first, ...others] = [...(TLDS[tld] ? [tld] : []), ...ENDINGS.filter((e) => e !== tld)]
    .map((e) => `${label}.${e}`)
    .filter((name) => !domainProblem(name));
  return first ? [first, ...blend(others, relatedNames(label))] : [];
}

export function RegisterPage({ go }: { go: Go }): React.JSX.Element {
  const [text, setText] = useState('');
  const [query, setQuery] = useState('');
  const [want, setWant] = useState(10);
  const [buying, setBuying] = useState<DomainQuote | null>(null);
  const [typed, ...others] = query ? namesFor(query) : [];
  const { quotes, free, more } = useFreeNames(typed, others, want, REGISTRAR);
  const names = typed ? [typed, ...free] : [];
  return (
    <Page
      title='Register domains'
      text='Domains at cost: you pay what the registry charges, without a markup.'
    >
      <form
        className='flex gap-2'
        onSubmit={(event) => {
          event.preventDefault();
          setWant(10);
          setQuery(text.trim());
        }}
      >
        <Input
          type='search'
          aria-label='Domain name'
          placeholder='Search for a domain name'
          autoCapitalize='off'
          spellCheck={false}
          value={text}
          onChange={(e) => setText(e.target.value)}
        />
        <Button type='submit' look='primary' disabled={!text.trim()}>
          Search
        </Button>
      </form>
      {query && !typed && (
        <Note kind='error'>Use letters, numbers and hyphens, for example my-idea.com.</Note>
      )}
      {names.length > 0 && (
        <Card>
          <ul>
            {names.map((name) => {
              const quote = quotes[name];
              return (
                <li
                  key={name}
                  className='flex min-h-14 flex-wrap items-center gap-x-4 gap-y-1 border-b border-(--line) px-4 py-2 last:border-0'
                >
                  <span className='min-w-0 flex-1 basis-40'>
                    <span
                      className={cn(
                        'block truncate text-[15px]',
                        quote?.available ? 'font-medium' : 'text-(--muted)'
                      )}
                    >
                      {name}
                    </span>
                    {quote && !quote.available && (
                      <span className='text-xs text-(--muted)'>{quote.reason}</span>
                    )}
                  </span>
                  {!quote ? (
                    <Spinner size={16} />
                  ) : quote.available ? (
                    <>
                      {quote.premium && <Pill tone='wait'>Premium</Pill>}
                      <span className='tabular-nums'>
                        {usd(quote.priceCents)}
                        <span className='text-(--muted)'>/yr</span>
                      </span>
                      <Button onClick={() => setBuying(quote)}>Purchase</Button>
                    </>
                  ) : (
                    <>
                      <Pill>{quote.unknown ? 'No answer' : 'Unavailable'}</Pill>
                      {quote.taken && (
                        // Cloudflare sells no names of others, so it leads to who does.
                        <Button
                          onClick={() => openUrl(`https://www.namecheap.com/domains/offers/?domain=${name}`)}
                        >
                          Ask the owner
                        </Button>
                      )}
                    </>
                  )}
                </li>
              );
            })}
          </ul>
        </Card>
      )}
      {typed && more && (
        <div className='mt-4 text-center'>
          <Button onClick={() => setWant(want + 10)}>Show more</Button>
        </div>
      )}
      {buying && (
        <BuyDialog
          quote={buying}
          onClose={() => setBuying(null)}
          onDone={() => {
            toast(`${buying.name} is yours`);
            go(`/${buying.name}/dns/records`);
          }}
        />
      )}
    </Page>
  );
}

function OwnDomain({ domain, go }: { domain: DomainRecord; go: Go }): React.JSX.Element {
  const now = useNow(60_000);
  const web = service('web');
  const onFile = useMethodOnFile(SERVICE);
  const running = useTransfers()[domain.id];
  const [open, setOpen] = useState(false);
  const [renewing, setRenewing] = useState(false);
  const [source, setSource] = useState<PaySource | null>(onFile);
  const [error, setError] = useState<string | null>(null);
  const until = lockedUntil(domain);
  const expired = domain.expiresAt < now;
  return (
    <li className='border-b border-(--line) p-4 last:border-0'>
      <div className='flex flex-wrap items-center gap-x-5 gap-y-2'>
        <button
          type='button'
          onClick={() => go(`/${domain.name}`)}
          className={cn(
            focus,
            'min-w-0 flex-1 basis-44 truncate text-left text-[15px] font-medium hover:text-(--blue-ink)'
          )}
        >
          {domain.name}
        </button>
        <Pill tone={expired ? 'bad' : 'good'}>{expired ? 'Expired' : 'Active'}</Pill>
        <span className='text-(--muted)'>{longDay(domain.expiresAt)}</span>
        <label className='flex items-center gap-2'>
          <Switch
            label={`Auto-renew ${domain.name}`}
            on={domain.autoRenew}
            onChange={(autoRenew) => {
              const answer = web.updateDomain(domain.id, { autoRenew }, onFile ?? undefined);
              if (!answer.ok) toast(answer.message ?? 'Add a payment method first.');
            }}
          />
          Auto-renew
        </label>
        <Button onClick={() => setOpen(!open)} aria-expanded={open}>
          Manage
        </Button>
      </div>
      {running && (
        <div className='mt-4'>
          <Note kind='warning'>
            {running.to} has asked for this domain. It moves on {longDay(running.dueAt)} if you do nothing.
            <span className='mt-2 flex gap-2'>
              <Button onClick={() => finishTransfer(domain.id)}>Approve</Button>
              <Button onClick={() => rejectTransfer(domain.id)}>Reject</Button>
            </span>
          </Note>
        </div>
      )}
      {open && (
        <div className='mt-4 grid gap-4 border-t border-(--line) pt-4'>
          <div className='flex flex-wrap items-center justify-between gap-3'>
            <span className='text-(--muted)'>Renews at {usd(domain.renewalCents)} per year.</span>
            <Button onClick={() => setRenewing(true)}>Renew now</Button>
          </div>
          <div className='flex flex-wrap items-center justify-between gap-3'>
            <span className='min-w-0 flex-1 basis-64 text-(--muted)'>
              {until
                ? `ICANN rules lock this domain until ${longDay(until)}.`
                : 'Unlock the domain to move it to another registrar.'}
            </span>
            <span className='flex items-center gap-3'>
              <Switch
                label='Transfer lock'
                on={domain.locked !== false}
                onChange={(locked) => void web.updateDomain(domain.id, { locked })}
              />{' '}
              Locked
              {!until && domain.locked === false && (
                <Button
                  onClick={() => {
                    sendAuthCode(domain);
                    toast('The auth code is on its way to your inbox');
                  }}
                >
                  Send auth code
                </Button>
              )}
            </span>
          </div>
        </div>
      )}
      {renewing && (
        <Modal
          title={`Renew ${domain.name}`}
          onClose={() => setRenewing(false)}
          action={`Pay ${usd(domain.renewalCents)}`}
          disabled={!source}
          onAction={() => {
            if (!source) return;
            const answer = web.renewDomain(domain.id, 1, source);
            if (!answer.ok) return setError(answer.message ?? 'The payment did not go through.');
            toast(`${domain.name} was renewed for one year`);
            setRenewing(false);
          }}
        >
          <PayWith value={source} onChange={setSource} autoSelect appearance={payLook} />
          {error && <Note kind='error'>{error}</Note>}
        </Modal>
      )}
    </li>
  );
}

export function RegistrationsPage({ go }: { go: Go }): React.JSX.Element {
  const domains = useDomains().filter((d) => d.registrar === REGISTRAR);
  return (
    <Page
      title='Manage domains'
      text='Domains registered with Cloudflare Registrar.'
      side={
        <Button look='primary' onClick={() => go('/registrar/register')}>
          Register domains
        </Button>
      }
    >
      <Card>
        {domains.length ? (
          <ul>
            {domains.map((d) => (
              <OwnDomain key={d.id} domain={d} go={go} />
            ))}
          </ul>
        ) : (
          <p className='px-5 py-12 text-center text-(--muted)'>
            You have no domains registered with Cloudflare.
          </p>
        )}
      </Card>
    </Page>
  );
}

export function TransferPage(): React.JSX.Element {
  const sites = useSites();
  const domains = useDomains().filter((d) => d.registrar !== REGISTRAR);
  const running = useTransfers();
  const onFile = useMethodOnFile(SERVICE);
  const [chosen, setChosen] = useState<DomainRecord | null>(null);
  const [code, setCode] = useState('');
  const [source, setSource] = useState<PaySource | null>(onFile);
  const [error, setError] = useState<string | null>(null);
  const quote = chosen ? transferQuote(chosen.name, REGISTRAR) : null;
  return (
    <Page
      title='Transfer domains'
      text='Move the registration of a domain here. It must already use Cloudflare for DNS. One more year is included.'
    >
      <Card>
        <ul>
          {domains.map((d) => {
            const active = sites.some((s) => s.name === d.name && s.status === 'active');
            const answer = transferQuote(d.name, REGISTRAR);
            const reason = running[d.id]
              ? `On its way here until ${longDay(running[d.id].dueAt)}. Approve it at ${d.registrar} to finish now.`
              : !active
                ? 'Add this domain to Cloudflare and change its nameservers first.'
                : typeof answer === 'string'
                  ? answer
                  : null;
            return (
              <li
                key={d.id}
                className='flex flex-wrap items-center gap-3 border-b border-(--line) p-4 last:border-0'
              >
                <span className='min-w-0 flex-1 basis-60'>
                  <b className='block font-medium'>{d.name}</b>
                  <span className='text-(--muted)'>
                    {reason ?? `At ${d.registrar} until ${longDay(d.expiresAt)}`}
                  </span>
                </span>
                {!reason && typeof answer !== 'string' && (
                  <Button onClick={() => setChosen(d)}>Transfer for {usd(answer.cents)}</Button>
                )}
              </li>
            );
          })}
          {!domains.length && (
            <li className='px-5 py-12 text-center text-(--muted)'>No domain to transfer.</li>
          )}
        </ul>
      </Card>
      {chosen && quote && typeof quote !== 'string' && (
        <Modal
          title={`Transfer ${chosen.name}`}
          onClose={() => setChosen(null)}
          action={`Pay ${usd(quote.cents)}`}
          disabled={!code.trim() || !source}
          onAction={() => {
            if (!source) return;
            const problem = startTransfer(chosen.name, code, REGISTRAR, source);
            setError(problem);
            if (problem) return;
            toast(`The transfer of ${chosen.name} has started`);
            setChosen(null);
            setCode('');
          }}
        >
          <Field label='Auth code' hint={`You get it from ${chosen.registrar}, by email.`}>
            {(id) => (
              <Input
                id={id}
                autoComplete='off'
                spellCheck={false}
                value={code}
                onChange={(e) => setCode(e.target.value)}
              />
            )}
          </Field>
          <PayWith value={source} onChange={setSource} autoSelect appearance={payLook} />
          {error && <Note kind='error'>{error}</Note>}
        </Modal>
      )}
    </Page>
  );
}

/* ------------------------------------------------------- account --------------------------------------------------- */

export function BillingPage(): React.JSX.Element {
  const sites = useSites().filter((s) => s.plan === 'pro');
  const onFile = useMethodOnFile(SERVICE);
  const subscriptions = money.use((s) => s.subscriptions);
  const invoices = money.use((s) => s.txns.filter((t) => t.merchant === REGISTRAR));
  const [ending, setEnding] = useState<Site | null>(null);
  return (
    <Page title='Billing'>
      <Card>
        <h2 className='border-b border-(--line) px-5 py-4 text-base font-semibold'>Subscriptions</h2>
        {sites.map((site) => {
          const paid = site.subscriptionId ? subscriptions[site.subscriptionId] : undefined;
          return (
            <div
              key={site.id}
              className='flex flex-wrap items-center gap-3 border-b border-(--line) px-5 py-4 last:border-0'
            >
              <span className='min-w-0 flex-1 basis-52'>
                <b className='block font-medium'>{site.name}, Pro plan</b>
                <span className='text-(--muted)'>
                  {paid?.status === 'canceled'
                    ? `Ends on ${longDay(paid.nextAt)}`
                    : paid
                      ? `${usd(paid.amountCents)} per month, next on ${longDay(paid.nextAt)}`
                      : 'Sponsored by Cloudflare, no payment'}
                </span>
              </span>
              {paid?.status !== 'canceled' && <Button onClick={() => setEnding(site)}>Cancel plan</Button>}
            </div>
          );
        })}
        {!sites.length && <p className='px-5 py-8 text-center text-(--muted)'>No paid subscriptions.</p>}
      </Card>
      <Card className='p-5'>
        <h2 className='mb-4 text-base font-semibold'>Payment method</h2>
        <PayWith
          value={onFile}
          onChange={(source) => source && setMethodOnFile(SERVICE, source)}
          appearance={payLook}
        />
      </Card>
      <Card>
        <h2 className='border-b border-(--line) px-5 py-4 text-base font-semibold'>Invoices</h2>
        <ul>
          {invoices.map((t) => (
            <li
              key={t.id}
              className='flex flex-wrap items-center justify-between gap-x-4 gap-y-1 border-b border-(--line) px-5 py-3 last:border-0'
            >
              <span className='min-w-0'>
                {t.memo}
                <span className='block text-xs text-(--muted)'>{longDay(t.at)}</span>
              </span>
              <span className='flex items-center gap-3 tabular-nums'>
                {t.status !== 'posted' && (
                  <Pill tone={t.status === 'declined' ? 'bad' : 'plain'}>{t.status}</Pill>
                )}
                {usd(Math.abs(t.amountCents))}
              </span>
            </li>
          ))}
          {!invoices.length && <li className='px-5 py-8 text-center text-(--muted)'>No invoices yet.</li>}
        </ul>
      </Card>
      {ending && (
        <Modal
          title='Cancel Pro plan'
          danger
          action='Cancel plan'
          onClose={() => setEnding(null)}
          onAction={() => {
            downgradeSite(ending);
            setEnding(null);
          }}
        >
          {ending.name} keeps the Pro plan until the end of the month you have paid for, and goes to Free
          then.
        </Modal>
      )}
    </Page>
  );
}

export function AuditPage(): React.JSX.Element {
  const entries = useAudit();
  return (
    <Page title='Audit logs' text='Every change in this account.'>
      <Card>
        <ul>
          {entries.map((e) => (
            <li
              key={e.id}
              className='grid gap-x-4 border-b border-(--line) px-5 py-3 last:border-0 @2xl:grid-cols-[210px_minmax(0,1fr)_minmax(0,1.3fr)]'
            >
              <span className='text-(--muted)'>{fullDate(e.at)}</span>
              <span className='font-medium'>{e.action}</span>
              <span className='min-w-0 truncate'>{e.target}</span>
            </li>
          ))}
          {!entries.length && (
            <li className='px-5 py-12 text-center text-(--muted)'>Nothing has been changed yet.</li>
          )}
        </ul>
      </Card>
    </Page>
  );
}

export function SupportPage(): React.JSX.Element {
  return (
    <Page
      title='Support'
      text='Describe your problem. On the Free plan an answer can take a few days; on Pro it takes hours.'
    >
      <SupportChat
        desk={SUPPORT}
        className='h-[520px] rounded-xl border border-(--line) bg-(--card)'
        empty='Which domain is it about, and what happens?'
        placeholder='Describe your issue'
        look={{
          mine: 'bg-(--blue) text-white',
          theirs: 'bg-(--hover)',
          field: 'rounded-lg border border-(--edge) bg-(--card) focus:border-(--blue)',
          send: 'rounded-lg bg-(--blue) text-white',
          note: 'text-(--muted)'
        }}
      />
    </Page>
  );
}
