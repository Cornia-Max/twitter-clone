import { useState } from 'react';
import cn from 'clsx';
import { Check } from 'lucide-react';
import { usd } from '@/world/money';
import { cleanDomain } from '../../../engine';
import { MAIL_PLANS, mailPlan, TRIAL_DAYS, useServices } from '../../../engine/hosted/mailboxes';
import { Button, Field, focus, Input, Notice, Select } from '../kit';
import { namecheap } from '../engine/state';
import { useMyDomains } from '../panel/frame';
import { addProduct } from './cart';
import type { MailPlan } from '../../../engine/hosted/mailboxes';
import type { ProductPageProps } from './registry';

const rows = (plan: MailPlan): string[] => [
  `${plan.boxes} ${plan.boxes === 1 ? 'mailbox' : 'mailboxes'}`,
  `${plan.gb} GB for each mailbox`,
  `${plan.aliases ?? 'Unlimited'} aliases`,
  'Webmail, and the Mail app on your phone',
  'Forwarding, SPF and DKIM',
  `${usd(plan.extraBoxCents)}/yr for another mailbox`
];

function Configure({ query, go }: Pick<ProductPageProps, 'query' | 'go'>): React.JSX.Element {
  const plan = mailPlan(query.get('plan') ?? 'launch');
  const mine = useMyDomains();
  const { cart } = namecheap.use((s) => ({ cart: s.cart }));
  const taken = useServices().map(({ domain }) => domain);
  const known = [...new Set([...cart.map((c) => c.name), ...mine.map((d) => d.name)])].filter(
    (name) => !taken.includes(name)
  );
  const [trial, setTrial] = useState(true);
  const [picked, setPicked] = useState(
    known.includes(query.get('domain') ?? '') ? query.get('domain')! : (known[0] ?? '')
  );
  const [other, setOther] = useState('');
  const [error, setError] = useState<string | null>(null);
  const add = (): void => {
    const domain = picked || cleanDomain(other);
    if (!domain.includes('.')) return setError('Enter a domain name like example.com.');
    if (taken.includes(domain)) return setError(`${domain} already has Private Email.`);
    addProduct({
      kind: 'email',
      category: 'Private Email',
      title: `Private Email ${plan.name}`,
      detail: `${plan.boxes} ${plan.boxes === 1 ? 'mailbox' : 'mailboxes'}, ${plan.gb} GB each`,
      domain,
      period: trial ? `${TRIAL_DAYS}-day free trial` : '1 year',
      cents: trial ? 0 : plan.yearCents,
      renewalCents: plan.yearCents,
      autoRenew: true,
      options: { plan: plan.id, trial: trial ? 'yes' : '' }
    });
    go('/shoppingcart/');
  };
  return (
    <div className='mx-auto max-w-2xl px-4 py-8'>
      <button
        type='button'
        className={cn(focus, 'text-sm font-bold text-(--teal-ink)')}
        onClick={() => go('/hosting/email/')}
      >
        All plans
      </button>
      <h1 className='mt-2 text-3xl font-light text-(--muted)'>Private Email {plan.name}</h1>
      <div className='mt-6 grid gap-5'>
        <Field label='Term'>
          {(id) => (
            <Select
              id={id}
              className='w-full'
              value={trial ? 'trial' : 'year'}
              onChange={(e) => setTrial(e.target.value === 'trial')}
            >
              <option value='trial'>
                {TRIAL_DAYS} days free, then {usd(plan.yearCents)}/yr
              </option>
              <option value='year'>1 year, {usd(plan.yearCents)}</option>
            </Select>
          )}
        </Field>
        {known.length > 0 && (
          <Field label='Domain'>
            {(id) => (
              <Select id={id} className='w-full' value={picked} onChange={(e) => setPicked(e.target.value)}>
                {known.map((name) => (
                  <option key={name}>{name}</option>
                ))}
                <option value=''>Another domain</option>
              </Select>
            )}
          </Field>
        )}
        {!picked && (
          <Field label='Domain name' hint='You add the DNS records where that domain is managed.'>
            {(id) => (
              <Input
                id={id}
                value={other}
                autoCapitalize='off'
                spellCheck={false}
                placeholder='mycompany.com'
                onChange={(e) => setOther(e.target.value)}
              />
            )}
          </Field>
        )}
      </div>
      {!known.length && (
        <p className='mt-4 text-sm text-(--muted)'>
          No domain yet?{' '}
          <button
            type='button'
            className={cn(focus, 'font-bold text-(--teal-ink)')}
            onClick={() => go('/domains/')}
          >
            Find one first
          </button>
        </p>
      )}
      {error && (
        <div className='mt-4'>
          <Notice kind='error'>{error}</Notice>
        </div>
      )}
      <Button look='orange' className='mt-6 h-12 w-full text-sm' onClick={add}>
        Add to cart
      </Button>
    </div>
  );
}

export default function EmailShop({ segments, query, go }: ProductPageProps): React.JSX.Element {
  if (segments[1] === 'configure') return <Configure key={query.toString()} query={query} go={go} />;
  return (
    <>
      <div className='bg-[#eef8f8] px-5 py-10 text-center @3xl:py-14'>
        <h1 className='text-3xl font-light text-(--strong) @3xl:text-5xl'>Private Email</h1>
        <p className='mx-auto mt-3 max-w-xl leading-7 text-(--muted)'>
          An address on your own domain, like you@yourcompany.com. Free for {TRIAL_DAYS} days.
        </p>
      </div>
      <div className='mx-auto grid max-w-6xl gap-5 px-4 py-8 @3xl:-mt-6 @3xl:grid-cols-3'>
        {MAIL_PLANS.map((plan) => (
          <section
            key={plan.id}
            className={cn(
              'flex flex-col rounded-lg border bg-white p-6 shadow-sm',
              plan.id === 'expand' ? 'border-(--orange)' : 'border-(--line)'
            )}
          >
            <h2 className='text-xl font-bold text-(--strong)'>{plan.name}</h2>
            <p className='mt-1 text-sm text-(--muted)'>{plan.blurb}</p>
            <p className='mt-5 text-(--strong)'>
              <span className='text-4xl font-bold tabular-nums'>{usd(Math.round(plan.yearCents / 12))}</span>
              <span className='text-(--muted)'>/mo</span>
            </p>
            <p className='mt-1 text-[13px] leading-5 text-(--muted)'>
              {usd(plan.yearCents)} a year after the free trial
            </p>
            <Button
              look='orange'
              className='mt-4 h-12 w-full text-sm'
              onClick={() => go(`/hosting/email/configure/?plan=${plan.id}`)}
            >
              Try {plan.name} free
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
    </>
  );
}
