import { useState } from 'react';
import cn from 'clsx';
import { Check, Search } from 'lucide-react';
import { service } from '@/kernel/services';
import { usd } from '@/world/money';
import { cleanDomain } from '../../../engine';
import { amount, CENTRES, PLANS, planOf, REFUND_DAYS, TERM } from '../../../engine/hosted/plans';
import { useHostingAccounts } from '../../../engine/hosted/state';
import { addToCart, namecheap, REGISTRAR } from '../engine/state';
import { Button, Field, focus, Input, Notice, Select } from '../kit';
import { useMyDomains } from '../panel/frame';
import { addProduct } from './cart';
import type { CentreId, Plan, Term } from '../../../engine/hosted/plans';
import type { DomainQuote } from '@/contracts/web';
import type { ProductPageProps } from './registry';

const monthly = (plan: Plan, term: Term): string =>
  usd(term === 'year' ? Math.round(plan.prices.year.first / 12) : plan.prices.month.first);

const rows = (plan: Plan): string[] => [
  `${amount(plan.websites)} websites`,
  `${amount(plan.diskGb, ' GB', 'Unmetered')} SSD storage`,
  'Unmetered bandwidth',
  'Free SSL certificates, installed for you',
  'cPanel with PHP 8.4, SQLite and .htaccess',
  ...(plan.backups ? ['AutoBackup'] : []),
  ...(plan.id === 'business' ? ['Twice the processor and memory'] : [])
];

function Plans({ go }: Pick<ProductPageProps, 'go'>): React.JSX.Element {
  const [term, setTerm] = useState<Term>('year');
  return (
    <>
      <div className='bg-[#fff4ee] px-5 py-10 text-center @3xl:py-14'>
        <h1 className='text-3xl font-light text-(--strong) @3xl:text-5xl'>Shared Hosting</h1>
        <p className='mx-auto mt-3 max-w-xl leading-7 text-(--muted)'>
          Put your website online on a fast server with cPanel. {REFUND_DAYS}-day money-back guarantee.
        </p>
        <div
          role='group'
          aria-label='Billing'
          className='mx-auto mt-6 inline-flex rounded-full border border-(--line) bg-white p-1 text-sm font-bold'
        >
          {(['month', 'year'] as const).map((t) => (
            <button
              key={t}
              type='button'
              aria-pressed={term === t}
              onClick={() => setTerm(t)}
              className={cn(
                focus,
                'h-10 rounded-full px-5',
                term === t ? 'bg-(--strong) text-white' : 'text-(--muted)'
              )}
            >
              {t === 'month' ? 'Monthly' : 'Yearly'}
            </button>
          ))}
        </div>
      </div>
      <div className='mx-auto grid max-w-6xl gap-5 px-4 py-8 @3xl:-mt-6 @3xl:grid-cols-3'>
        {PLANS.map((plan) => (
          <section
            key={plan.id}
            className={cn(
              'flex flex-col rounded-lg border bg-white p-6 shadow-sm',
              plan.id === 'plus' ? 'border-(--orange)' : 'border-(--line)'
            )}
          >
            <h2 className='flex items-center justify-between text-xl font-bold text-(--strong)'>
              {plan.name}
              {plan.id === 'plus' && (
                <span className='rounded bg-(--orange) px-2 py-0.5 text-[11px] text-white uppercase'>
                  Best value
                </span>
              )}
            </h2>
            <p className='mt-1 text-sm text-(--muted)'>{plan.blurb}</p>
            <p className='mt-5 text-(--strong)'>
              <span className='text-4xl font-bold tabular-nums'>{monthly(plan, term)}</span>
              <span className='text-(--muted)'>/mo</span>
            </p>
            <p className='mt-1 min-h-10 text-[13px] leading-5 text-(--muted)'>
              {term === 'year'
                ? `${usd(plan.prices.year.first)} for the first year. Renews at ${usd(plan.prices.year.renewal)}/yr.`
                : plan.prices.month.first
                  ? `Billed every month.`
                  : `Free for the first 30 days, then ${usd(plan.prices.month.renewal)}/mo.`}
            </p>
            <Button
              look='orange'
              className='mt-4 h-12 w-full text-sm'
              onClick={() => go(`/hosting/shared/configure/?plan=${plan.id}&term=${term}`)}
            >
              Get {plan.name}
            </Button>
            <ul className='mt-5 space-y-2.5 text-sm leading-5'>
              {rows(plan).map((row) => (
                <li key={row} className='flex gap-2.5'>
                  <Check size={17} strokeWidth={3} className='mt-px shrink-0 text-(--green)' /> {row}
                </li>
              ))}
            </ul>
          </section>
        ))}
      </div>
      <div className='mx-auto max-w-6xl overflow-x-auto px-4 pb-4'>
        <h2 className='mb-3 text-2xl font-light text-(--muted)'>Compare the limits</h2>
        <table className='w-full min-w-[520px] border-y-2 border-(--teal) text-left text-sm'>
          <thead>
            <tr className='border-b border-(--line) text-(--muted)'>
              <th className='py-3 font-bold'>Per account</th>
              {PLANS.map((p) => (
                <th key={p.id} className='py-3 font-bold'>
                  {p.name}
                </th>
              ))}
            </tr>
          </thead>
          <tbody>
            {(
              [
                ['Processor', (p) => `${p.cpu} core${p.cpu > 1 ? 's' : ''}`],
                ['Memory', (p) => `${p.ramMb / 1024} GB`],
                ['Processes', (p) => String(p.processes)],
                ['Pages loading at once', (p) => String(p.entry)],
                ['Files (inodes)', (p) => p.inodes.toLocaleString('en-US')],
                ['Databases', (p) => amount(p.databases)],
                ['Data centers', (p) => p.centres.map((c) => CENTRES[c].name).join(', ')]
              ] as [string, (p: Plan) => string][]
            ).map(([label, value]) => (
              <tr key={label} className='border-b border-(--hair)'>
                <td className='py-3 pr-4 text-(--muted)'>{label}</td>
                {PLANS.map((p) => (
                  <td key={p.id} className='py-3 pr-4'>
                    {value(p)}
                  </td>
                ))}
              </tr>
            ))}
          </tbody>
        </table>
      </div>
    </>
  );
}

function Configure({ query, go }: Pick<ProductPageProps, 'query' | 'go'>): React.JSX.Element {
  const plan = PLANS.find(({ id }) => id === query.get('plan')) ?? planOf('stellar');
  const [term, setTerm] = useState<Term>(query.get('term') === 'month' ? 'month' : 'year');
  const [centre, setCentre] = useState<CentreId>('us');
  const mine = useMyDomains();
  const { cart } = namecheap.use((s) => ({ cart: s.cart }));
  const used = useHostingAccounts().flatMap((a) => a.domains.map((d) => d.name));
  const known = [...new Set([...cart.map((c) => c.name), ...mine.map((d) => d.name)])].filter(
    (name) => !used.includes(name)
  );
  const [way, setWay] = useState<'known' | 'new' | 'other'>(known.length ? 'known' : 'new');
  const [picked, setPicked] = useState(query.get('domain') ?? known[0] ?? '');
  const [text, setText] = useState('');
  const [quote, setQuote] = useState<DomainQuote | null>(null);
  const [busy, setBusy] = useState(false);
  const [error, setError] = useState<string | null>(null);

  const look = async (): Promise<void> => {
    setBusy(true);
    setError(null);
    setQuote(null);
    try {
      const typed = text.trim().includes('.') ? text : `${text}.com`;
      const found = await service('web').checkDomain(typed, REGISTRAR);
      if (found.available) setQuote(found);
      else setError(`${found.name}: ${found.reason ?? 'not available.'}`);
    } finally {
      setBusy(false);
    }
  };
  const domain = way === 'known' ? picked : way === 'new' ? (quote?.name ?? '') : cleanDomain(text);
  const add = (): void => {
    if (!domain.includes('.')) return setError('Enter a domain name like example.com.');
    if (used.includes(domain)) return setError(`${domain} already has hosting.`);
    if (way === 'new' && quote) addToCart(quote);
    const price = plan.prices[term];
    addProduct({
      kind: 'hosting',
      category: 'Shared Hosting',
      title: plan.name,
      detail: `${CENTRES[centre].name} data center`,
      domain,
      period: TERM[term].label,
      cents: price.first,
      renewalCents: price.renewal,
      autoRenew: true,
      options: { plan: plan.id, term, centre }
    });
    go('/shoppingcart/');
  };
  const option = (id: typeof way, label: string): React.JSX.Element => (
    <label className='flex min-h-11 cursor-pointer items-center gap-3 text-(--ink)'>
      <input
        type='radio'
        name='way'
        checked={way === id}
        onChange={() => {
          setWay(id);
          setError(null);
        }}
        className='size-4 accent-(--teal-ink)'
      />
      {label}
    </label>
  );
  return (
    <div className='mx-auto max-w-2xl px-4 py-8'>
      <button
        type='button'
        className={cn(focus, 'text-sm font-bold text-(--teal-ink)')}
        onClick={() => go('/hosting/shared/')}
      >
        All plans
      </button>
      <h1 className='mt-2 text-3xl font-light text-(--muted)'>{plan.name}</h1>
      <div className='mt-6 grid gap-5 @lg:grid-cols-2'>
        <Field label='Billing'>
          {(id) => (
            <Select id={id} className='w-full' value={term} onChange={(e) => setTerm(e.target.value as Term)}>
              <option value='year'>1 year, {usd(plan.prices.year.first)}</option>
              <option value='month'>
                1 month, {plan.prices.month.first ? usd(plan.prices.month.first) : 'free trial'}
              </option>
            </Select>
          )}
        </Field>
        <Field label='Data center'>
          {(id) => (
            <Select
              id={id}
              className='w-full'
              value={centre}
              onChange={(e) => setCentre(e.target.value as CentreId)}
            >
              {plan.centres.map((c) => (
                <option key={c} value={c}>
                  {CENTRES[c].name}, {CENTRES[c].place}
                </option>
              ))}
            </Select>
          )}
        </Field>
      </div>
      <fieldset className='mt-7 border-t-2 border-(--teal) pt-5'>
        <legend className='sr-only'>Domain</legend>
        <h2 className='mb-2 text-lg font-bold text-(--strong)'>Connect your hosting to a domain</h2>
        {known.length > 0 && option('known', 'Use a domain I have or have in my cart')}
        {way === 'known' && known.length > 0 && (
          <Select
            aria-label='My domains'
            className='mb-3 ml-7 w-[calc(100%-1.75rem)]'
            value={picked}
            onChange={(e) => setPicked(e.target.value)}
          >
            {known.map((name) => (
              <option key={name}>{name}</option>
            ))}
          </Select>
        )}
        {option('new', 'Buy a new domain')}
        {way === 'new' && (
          <form
            className='mb-3 ml-7 grid gap-3'
            onSubmit={(e) => {
              e.preventDefault();
              if (text.trim()) void look();
            }}
          >
            <span className='flex gap-2'>
              <Input
                aria-label='New domain'
                value={text}
                autoCapitalize='off'
                spellCheck={false}
                placeholder='mycompany.com'
                onChange={(e) => {
                  setText(e.target.value);
                  setQuote(null);
                }}
              />
              <Button type='submit' look='orange' className='h-10' busy={busy} aria-label='Search domain'>
                <Search size={17} />
              </Button>
            </span>
            {quote && (
              <Notice kind='good'>
                <b>{quote.name}</b> is available for {usd(quote.priceCents)} in the first year.
              </Notice>
            )}
          </form>
        )}
        {option('other', 'Use a domain from another registrar')}
        {way === 'other' && (
          <div className='ml-7'>
            <Input
              aria-label='Domain from another registrar'
              value={text}
              autoCapitalize='off'
              spellCheck={false}
              placeholder='mycompany.com'
              onChange={(e) => setText(e.target.value)}
            />
            <p className='mt-2 text-[13px] leading-5 text-(--muted)'>
              You point it at our nameservers there after the order.
            </p>
          </div>
        )}
      </fieldset>
      {error && (
        <div className='mt-4'>
          <Notice kind='error'>{error}</Notice>
        </div>
      )}
      <Button look='orange' className='mt-6 h-12 w-full text-sm' disabled={!domain} onClick={add}>
        Add to cart
      </Button>
    </div>
  );
}

export default function HostingShop({ segments, query, go }: ProductPageProps): React.JSX.Element {
  return segments[1] === 'configure' ? (
    <Configure key={query.toString()} query={query} go={go} />
  ) : (
    <Plans go={go} />
  );
}
