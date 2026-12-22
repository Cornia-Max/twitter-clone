import { useState } from 'react';
import cn from 'clsx';
import { Check, HardDrive, X } from 'lucide-react';
import { clock, DAY } from '@/kernel/clock';
import { toast } from '@/os/api';
import { setMethodOnFile, useMethodOnFile } from '@/world/methods';
import { usd } from '@/world/money';
import { PayWith } from '@/ui/pay-with';
import { useDomains } from '../../../engine';
import {
  pointAtHosting,
  renewHosting,
  setAutoRenew,
  upgradeHosting,
  upgradePrice
} from '../../../engine/hosted/open';
import { CENTRES, planOf, PLANS, TERM } from '../../../engine/hosted/plans';
import { useHostingAccounts, useStage } from '../../../engine/hosted/state';
import { HOSTING_NS } from '../../../engine/hosted/zone';
import { SERVICE } from '../engine/state';
import { Button, Field, Modal, Notice, payLook, Select, SHOP, Switch, Tag } from '../kit';
import { shortDay } from '../panel/pages';
import { openCpanel } from './open-cpanel';
import type { HostingAccount } from '../../../engine/hosted/state';
import type { Plan, Term } from '../../../engine/hosted/plans';
import type { PaySource } from '@/contracts/money';
import type { Go } from '../shop/frame';
import type { ProductPageProps } from './registry';

function Pay({
  account,
  what,
  onClose
}: {
  account: HostingAccount;
  what: 'renew' | 'upgrade';
  onClose: () => void;
}): React.JSX.Element {
  const onFile = useMethodOnFile(SERVICE);
  const [source, setSource] = useState<PaySource | null>(onFile);
  const [term, setTerm] = useState<Term>(account.term);
  const order = PLANS.findIndex(({ id }) => id === account.plan);
  const bigger = PLANS.slice(order + 1).filter(({ centres }) => centres.includes(account.centre));
  const [to, setTo] = useState<Plan['id']>(bigger[0]?.id ?? account.plan);
  const [error, setError] = useState<string | null>(null);
  const cents = what === 'renew' ? planOf(account.plan).prices[term].renewal : upgradePrice(account, to);
  return (
    <Modal
      title={what === 'renew' ? `Renew hosting for ${account.domain}` : `Upgrade ${account.domain}`}
      onClose={onClose}
      action={`Pay ${usd(cents)}`}
      disabled={!source}
      onAction={() => {
        if (!source) return;
        const answer =
          what === 'renew' ? renewHosting(account.id, term, source) : upgradeHosting(account.id, to, source);
        if (!answer.ok) return setError(answer.message ?? 'The payment did not go through.');
        setMethodOnFile(SERVICE, source);
        toast(what === 'renew' ? 'Hosting renewed' : `Upgraded to ${planOf(to).name}`);
        onClose();
      }}
    >
      <div className='grid gap-5'>
        {what === 'renew' ? (
          <Field label='Add'>
            {(id) => (
              <Select id={id} value={term} onChange={(e) => setTerm(e.target.value as Term)}>
                {(['month', 'year'] as const).map((t) => (
                  <option key={t} value={t}>
                    {TERM[t].label}, {usd(planOf(account.plan).prices[t].renewal)}
                  </option>
                ))}
              </Select>
            )}
          </Field>
        ) : (
          <Field
            label='New plan'
            hint='You pay the difference for the days that are left. Your site stays online.'
          >
            {(id) => (
              <Select id={id} value={to} onChange={(e) => setTo(e.target.value as Plan['id'])}>
                {bigger.map((p) => (
                  <option key={p.id} value={p.id}>
                    {p.name}
                  </option>
                ))}
              </Select>
            )}
          </Field>
        )}
        <PayWith value={source} onChange={setSource} autoSelect appearance={payLook} />
        {error && <Notice kind='error'>{error}</Notice>}
      </div>
    </Modal>
  );
}

const STAGES = {
  installing: 'Setting up',
  active: 'Active',
  expired: 'Expired',
  suspended: 'Suspended',
  closed: 'Closed'
};

function Account({ account, go }: { account: HostingAccount; go: Go }): React.JSX.Element {
  const stage = useStage(account);
  const onFile = useMethodOnFile(SERVICE);
  const [paying, setPaying] = useState<'renew' | 'upgrade' | null>(null);
  const plan = planOf(account.plan);
  const domain = useDomains().find((d) => d.name === account.domain);
  const away = domain && domain.nameservers.join() !== HOSTING_NS.join();
  const canUpgrade = PLANS.slice(PLANS.indexOf(plan) + 1).some((p) => p.centres.includes(account.centre));
  const good = stage === 'active' || stage === 'installing';
  const facts: [string, string][] = [
    ['cPanel username', account.username],
    ['Server', account.server],
    ['IP address', account.ip],
    ['Data center', `${CENTRES[account.centre].name}, ${CENTRES[account.centre].place}`],
    ['Nameservers', HOSTING_NS.join(' ')]
  ];
  return (
    <section className='border-b border-(--line) py-6'>
      <div className='flex flex-wrap items-center gap-x-6 gap-y-3'>
        <span className='grid size-11 place-items-center rounded-full bg-(--teal) text-white'>
          <HardDrive size={22} />
        </span>
        <div className='min-w-0 flex-1 basis-44'>
          <h2 className='text-lg font-bold break-all text-(--muted)'>{account.domain}</h2>
          <p className='text-(--muted)'>{plan.name}</p>
        </div>
        <Button
          look='red'
          disabled={stage !== 'active'}
          busy={stage === 'installing'}
          onClick={() => openCpanel(account, go)}
        >
          Go to cPanel
        </Button>
      </div>
      <div className='mt-5 flex flex-wrap items-center gap-x-8 gap-y-4'>
        <span
          className={cn(
            'flex items-center gap-1.5 rounded px-2.5 py-1 text-xs font-bold text-white uppercase',
            good ? 'bg-(--teal)' : 'bg-(--red)'
          )}
        >
          {good ? <Check size={13} strokeWidth={3} /> : <X size={13} strokeWidth={3} />}
          {STAGES[stage]}
        </span>
        <span className='min-w-0 flex-1 basis-52 text-(--muted)'>
          {shortDay(account.createdAt)} - {shortDay(account.expiresAt)}
        </span>
        <Switch
          label={`Auto-renew hosting for ${account.domain}`}
          caption='Auto-Renew'
          on={account.autoRenew}
          onChange={(on) => {
            const answer = setAutoRenew(account.id, on, onFile ?? undefined);
            if (!answer.ok) toast(answer.message ?? 'Add a payment method first.');
          }}
        />
        <Button onClick={() => setPaying('renew')}>Renew</Button>
        {canUpgrade && <Button onClick={() => setPaying('upgrade')}>Upgrade</Button>}
      </div>
      {account.suspended && (
        <div className='mt-4'>
          <Notice kind='error'>This account is suspended. {account.suspended.reason}</Notice>
        </div>
      )}
      {stage === 'expired' && (
        <div className='mt-4'>
          <Notice kind='error'>The site is offline until the hosting is renewed.</Notice>
        </div>
      )}
      {good && account.expiresAt - clock.now() < 14 * DAY && !account.autoRenew && (
        <div className='mt-4'>
          <Notice kind='warning'>This hosting ends soon and is not renewed automatically.</Notice>
        </div>
      )}
      {away && (
        <div className='mt-4'>
          <Notice kind='warning'>
            <span className='flex flex-wrap items-center gap-3'>
              <span className='min-w-0 flex-1 basis-56'>
                {account.domain} does not use the hosting nameservers yet.
              </span>
              <Button
                onClick={() => {
                  pointAtHosting(account.domain);
                  toast('Nameservers changed. This can take up to an hour.');
                }}
              >
                Point it here
              </Button>
            </span>
          </Notice>
        </div>
      )}
      <dl className='mt-5 grid gap-x-8 gap-y-3 @xl:grid-cols-2'>
        {facts.map(([label, value]) => (
          <div key={label}>
            <dt className='text-xs text-(--faint) uppercase'>{label}</dt>
            <dd className='break-words text-(--ink) select-text'>{value}</dd>
          </div>
        ))}
      </dl>
      {paying && <Pay account={account} what={paying} onClose={() => setPaying(null)} />}
    </section>
  );
}

export default function HostingPanel({ go }: ProductPageProps): React.JSX.Element {
  const accounts = useHostingAccounts();
  return (
    <>
      <div className='flex flex-wrap items-center gap-4 border-b border-(--line) pb-5'>
        <h1 className='text-2xl font-light text-(--muted)'>Hosting List</h1>
        <Button className='ml-auto' onClick={() => go(`${SHOP}/hosting/shared/`)}>
          Add hosting
        </Button>
      </div>
      {accounts.length ? (
        <>
          <div className='pt-5'>
            <Tag>Shared hosting</Tag>
          </div>
          {accounts.map((account) => (
            <Account key={account.id} account={account} go={go} />
          ))}
        </>
      ) : (
        <div className='py-16 text-center'>
          <HardDrive size={44} strokeWidth={1.2} className='mx-auto text-(--faint)' />
          <p className='mt-4 text-(--muted)'>You have no hosting yet.</p>
          <Button look='orange' className='mt-5' onClick={() => go(`${SHOP}/hosting/shared/`)}>
            See hosting plans
          </Button>
        </div>
      )}
    </>
  );
}
