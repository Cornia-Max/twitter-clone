import { useState } from 'react';
import { ArrowLeft, Globe, Pencil, Trash2 } from 'lucide-react';
import { DAY, useNow } from '@/kernel/clock';
import { service } from '@/kernel/services';
import { openUrl, toast } from '@/os/api';
import { setMethodOnFile, useMethodOnFile } from '@/world/methods';
import { usd } from '@/world/money';
import { PayWith } from '@/ui/pay-with';
import { RelativeTime } from '@/ui/format';
import { useDomain, useDomains, useProjects } from '../../../engine';
import { recordProblem } from '../../shared/records';
import { SERVICE } from '../engine/state';
import { longDay } from '../kit/status';
import { Button, Field, IconButton, Input, Select, Switch, TextLink } from '../kit/controls';
import { Card, Empty, Modal, Note, PageTitle, Pill } from '../kit/surface';
import { useNav } from '../nav';
import { BuyDialog, DomainSearch, payLook } from './buy';
import { openRegistrar, VERCEL_NS } from './dns-help';
import type { PaySource } from '@/contracts/money';
import type { DnsRecord, DomainQuote, DomainRecord } from '@/contracts/web';

const onVercelDns = (domain: DomainRecord): boolean =>
  domain.nameservers.some((ns) => ns.toLowerCase().includes('vercel-dns.com'));

/** `/domains`: the shop. */
export function DomainShop({
  query,
  projectId
}: {
  query: string;
  projectId: string | null;
}): React.JSX.Element {
  const { go, team, project: page } = useNav();
  const project = useProjects().find(({ id }) => id === projectId);
  const [quote, setQuote] = useState<DomainQuote | null>(null);
  const extra = projectId ? `&project=${projectId}` : '';
  return (
    <div className='mx-auto max-w-[760px]'>
      <div className='py-6 text-center @3xl:py-10'>
        <h1 className='text-[32px] leading-10 font-semibold tracking-[-0.05em] @3xl:text-5xl @3xl:leading-[56px]'>
          Find a domain
        </h1>
        <p className='mt-3 text-base text-(--muted)'>
          {project ? (
            <>
              For your project <b className='font-medium text-(--ink)'>{project.name}</b>. Fast. At-cost.
              Private.
            </>
          ) : (
            'Fast. At-cost. Private.'
          )}
        </p>
      </div>
      <DomainSearch
        key={query}
        start={query}
        onSearch={(text) => go(`/domains?q=${encodeURIComponent(text)}${extra}`)}
        onBuy={setQuote}
      />
      {quote && (
        <BuyDialog
          quote={quote}
          onClose={() => setQuote(null)}
          onBought={(name) => {
            if (project) {
              const web = service('web');
              web.addDomain(project.id, name);
              web.addDomain(project.id, `www.${name}`, name);
              go(page(project, 'settings/domains'));
            } else go(team(`domains/${name}`));
          }}
        />
      )}
    </div>
  );
}

export function TeamDomains(): React.JSX.Element {
  const { go, team } = useNav();
  const domains = useDomains();
  const projects = useProjects();
  const now = useNow(60_000);
  return (
    <>
      <PageTitle title='Domains' text='All domains you own, wherever they are registered.'>
        <Button onClick={() => go('/domains')}>Buy</Button>
      </PageTitle>
      <div className='mt-6'>
        {domains.length ? (
          <Card className='overflow-hidden'>
            <ul>
              {domains.map((domain) => {
                const used = projects.filter((p) => p.domains.some((d) => d.name.endsWith(domain.name)));
                return (
                  <li key={domain.id} className='not-first:border-t not-first:border-(--edge)'>
                    <button
                      type='button'
                      onClick={() => go(team(`domains/${domain.name}`))}
                      className='grid w-full grid-cols-[minmax(0,1fr)_auto] items-center gap-x-4 gap-y-1 px-4 py-3.5 text-left hover:bg-(--hover) @3xl:grid-cols-[minmax(0,2fr)_1fr_1fr_1fr]'
                    >
                      <span className='min-w-0'>
                        <span className='block truncate font-medium'>{domain.name}</span>
                        <span className='text-[13px] text-(--muted)'>
                          {used.map(({ name }) => name).join(', ') || 'Not used by a project'}
                        </span>
                      </span>
                      <span className='text-(--muted)'>
                        {domain.registrar === 'Vercel' ? 'Vercel' : 'Third Party'}
                      </span>
                      <span className='text-[13px] text-(--muted)'>
                        {onVercelDns(domain) ? 'Vercel nameservers' : 'Third-party nameservers'}
                      </span>
                      <span className='text-right text-[13px] text-(--muted)'>
                        {domain.expiresAt < now ? 'Expired' : `Expires ${longDay(domain.expiresAt)}`}
                      </span>
                    </button>
                  </li>
                );
              })}
            </ul>
          </Card>
        ) : (
          <Empty
            icon={<Globe size={24} />}
            title='No Domains'
            action={<Button onClick={() => go('/domains')}>Find a Domain</Button>}
          >
            Buy a domain here, or connect one you own in the settings of a project.
          </Empty>
        )}
      </div>
    </>
  );
}

const TYPES = ['A', 'AAAA', 'CNAME', 'TXT', 'MX', 'NS'] as const;
const EXAMPLE: Record<DnsRecord['type'], string> = {
  A: '76.76.21.21',
  AAAA: '2001:db8::1',
  CNAME: 'cname.vercel-dns.com.',
  TXT: '"v=spf1 -all"',
  MX: '10 mail.example.com.',
  NS: 'ns1.example.com.'
};

function Zone({ domain }: { domain: DomainRecord }): React.JSX.Element {
  const now = useNow(5000);
  const [type, setType] = useState<DnsRecord['type']>('A');
  const [name, setName] = useState('');
  const [value, setValue] = useState('');
  const [ttl, setTtl] = useState('60');
  const [editing, setEditing] = useState<string>();
  const [error, setError] = useState<string | null>(null);
  const clear = (): void => {
    setEditing(undefined);
    setName('');
    setValue('');
    setError(null);
  };
  return (
    <Card>
      <form
        className='grid gap-4 border-b border-(--edge) p-4 @2xl:grid-cols-[1fr_110px_2fr_80px_auto] @2xl:items-start @3xl:p-5'
        onSubmit={(event) => {
          event.preventDefault();
          const problem = recordProblem({ id: editing, type, name, value }, domain);
          setError(problem);
          if (problem) return;
          service('web').setDns(domain.id, {
            ...(editing && { id: editing }),
            type,
            name: name.trim() || '@',
            value: value.trim(),
            ttl: Math.max(60, Number(ttl) || 60)
          });
          toast(editing ? 'Record saved' : 'Record added');
          clear();
        }}
      >
        <Field label='Name'>
          {(props) => (
            <Input
              {...props}
              mono
              value={name}
              placeholder='subdomain'
              onChange={(e) => setName(e.target.value)}
            />
          )}
        </Field>
        <Field label='Type'>
          {() => (
            <Select
              label='Type'
              value={type}
              onChange={setType}
              options={TYPES.map((t) => ({ value: t, label: t }))}
            />
          )}
        </Field>
        <Field label='Value' error={error}>
          {(props) => (
            <Input
              {...props}
              mono
              value={value}
              placeholder={EXAMPLE[type]}
              onChange={(e) => setValue(e.target.value)}
            />
          )}
        </Field>
        <Field label='TTL'>
          {(props) => (
            <Input
              {...props}
              inputMode='numeric'
              value={ttl}
              onChange={(e) => setTtl(e.target.value.replace(/\D/g, ''))}
            />
          )}
        </Field>
        <div className='flex gap-2 @2xl:pt-[27px]'>
          <Button type='submit'>{editing ? 'Save' : 'Add'}</Button>
          {editing && (
            <Button look='secondary' onClick={clear}>
              Cancel
            </Button>
          )}
        </div>
      </form>
      <div className='overflow-x-auto'>
        <table className='w-full min-w-[560px] text-left text-[13px]'>
          <thead className='text-(--muted)'>
            <tr className='[&>th]:px-4 [&>th]:py-2.5 [&>th]:font-normal'>
              <th>Name</th>
              <th>Type</th>
              <th>Value</th>
              <th>TTL</th>
              <th>Age</th>
              <th />
            </tr>
          </thead>
          <tbody>
            {domain.dns.map((record) => (
              <tr key={record.id} className='border-t border-(--edge) [&>td]:px-4 [&>td]:py-2'>
                <td className='font-[family-name:var(--mono)]'>{record.name}</td>
                <td>{record.type}</td>
                <td className='max-w-64 truncate font-[family-name:var(--mono)]' title={record.value}>
                  {record.value}
                </td>
                <td>{record.ttl}</td>
                <td className='whitespace-nowrap text-(--muted)'>
                  {record.liveAt > now ? 'Propagating' : <RelativeTime at={record.liveAt} />}
                </td>
                <td>
                  <span className='flex justify-end'>
                    <IconButton
                      label={`Edit ${record.type} ${record.name}`}
                      onClick={() => {
                        setEditing(record.id);
                        setType(record.type);
                        setName(record.name);
                        setValue(record.value);
                        setTtl(String(record.ttl));
                      }}
                    >
                      <Pencil size={14} />
                    </IconButton>
                    <IconButton
                      label={`Delete ${record.type} ${record.name}`}
                      onClick={() => {
                        service('web').removeDns(domain.id, record.id);
                        if (editing === record.id) clear();
                        toast('Record deleted');
                      }}
                    >
                      <Trash2 size={14} />
                    </IconButton>
                  </span>
                </td>
              </tr>
            ))}
          </tbody>
        </table>
        {!domain.dns.length && (
          <p className='border-t border-(--edge) px-4 py-8 text-center text-(--muted)'>
            No records. Projects on Vercel work without any.
          </p>
        )}
      </div>
    </Card>
  );
}

export function DomainPage({ name }: { name: string }): React.JSX.Element {
  const { go, team, project: page } = useNav();
  const domain = useDomain(name);
  const projects = useProjects().filter((p) =>
    p.domains.some((d) => d.name === name || d.name.endsWith(`.${name}`))
  );
  const onFile = useMethodOnFile(SERVICE);
  const now = useNow(60_000);
  const [paying, setPaying] = useState(false);
  const [source, setSource] = useState<PaySource | null>(onFile);
  const [error, setError] = useState<string | null>(null);
  if (!domain)
    return (
      <Empty
        icon={<Globe size={24} />}
        title='Domain Not Found'
        action={<Button onClick={() => go(team('domains'))}>View Domains</Button>}
      >
        {name} is not one of your domains.
      </Empty>
    );
  const own = domain.registrar === 'Vercel';
  const dns = onVercelDns(domain);
  const pay = (): void => {
    if (!source) return;
    const answer = service('web').renewDomain(domain.id, 1, source);
    if (!answer.ok) return setError(answer.message ?? 'The payment did not go through.');
    setMethodOnFile(SERVICE, source);
    toast(`${domain.name} is renewed for a year`);
    setPaying(false);
  };
  return (
    <>
      <TextLink
        className='mb-3 inline-flex items-center gap-1 text-(--muted)!'
        onClick={() => go(team('domains'))}
      >
        <ArrowLeft size={14} /> Domains
      </TextLink>
      <PageTitle title={domain.name}>
        {own && (
          <Button look='secondary' onClick={() => setPaying(true)}>
            Renew
          </Button>
        )}
        <Button onClick={() => openUrl(`https://${domain.name}`, { newTab: true })}>Visit</Button>
      </PageTitle>
      {domain.expiresAt - now < 30 * DAY && (
        <Note kind={domain.expiresAt < now ? 'error' : 'warning'} className='mt-5'>
          {domain.expiresAt < now
            ? 'This domain has expired. Renew it now to keep it.'
            : 'This domain expires soon.'}
        </Note>
      )}
      <Card className='mt-6 grid gap-5 p-5 @2xl:grid-cols-4'>
        {(
          [
            ['Registrar', domain.registrar],
            [domain.expiresAt < now ? 'Expired' : 'Expiration Date', longDay(domain.expiresAt)],
            ['Renewal Price', `${usd(domain.renewalCents)} per year`]
          ] as const
        ).map(([label, value]) => (
          <div key={label}>
            <p className='text-[13px] text-(--muted)'>{label}</p>
            <p className='mt-1'>{value}</p>
          </div>
        ))}
        <div>
          <p className='text-[13px] text-(--muted)'>Auto Renewal</p>
          <div className='mt-1 flex items-center gap-2'>
            {own ? (
              <Switch
                label='Auto renewal'
                on={domain.autoRenew}
                onChange={(autoRenew) => {
                  const answer = service('web').updateDomain(domain.id, { autoRenew }, onFile ?? undefined);
                  if (!answer.ok) toast(answer.message ?? 'Add a payment method first');
                }}
              />
            ) : null}
            {domain.autoRenew ? 'On' : 'Off'}
          </div>
        </div>
      </Card>
      <h2 className='mt-8 mb-3 text-xl font-semibold tracking-[-0.02em]'>Nameservers</h2>
      <Card className='p-5'>
        <div className='flex flex-wrap items-center gap-3'>
          <ul className='min-w-0 flex-1 basis-52 space-y-1 font-[family-name:var(--mono)] text-[13px]'>
            {domain.nameservers.map((ns) => (
              <li key={ns}>{ns}</li>
            ))}
          </ul>
          <Pill tone={dns ? 'blue' : 'grey'}>{dns ? 'Vercel DNS' : 'Third-party'}</Pill>
          {!dns &&
            (own ? (
              <Button
                size='small'
                look='secondary'
                onClick={() => {
                  service('web').setNameservers(domain.id, VERCEL_NS);
                  toast('Vercel’s nameservers were set');
                }}
              >
                Use Vercel Nameservers
              </Button>
            ) : (
              <Button size='small' look='secondary' onClick={() => openRegistrar(domain)}>
                Change at {domain.registrar}
              </Button>
            ))}
        </div>
      </Card>
      <h2 className='mt-8 mb-3 text-xl font-semibold tracking-[-0.02em]'>DNS Records</h2>
      {dns ? (
        <Zone domain={domain} />
      ) : (
        <Note>
          DNS records are managed where the nameservers are. To manage them here, set the nameservers of{' '}
          {domain.name} to {VERCEL_NS.join(' and ')}.
        </Note>
      )}
      <h2 className='mt-8 mb-3 text-xl font-semibold tracking-[-0.02em]'>Projects</h2>
      <Card className='overflow-hidden'>
        {projects.map((project) => (
          <button
            key={project.id}
            type='button'
            onClick={() => go(page(project, 'settings/domains'))}
            className='flex w-full items-center justify-between px-4 py-3 text-left not-first:border-t not-first:border-(--edge) hover:bg-(--hover)'
          >
            <span className='font-medium'>{project.name}</span>
            <span className='text-(--muted)'>
              {project.domains
                .filter((d) => d.name.endsWith(name))
                .map((d) => d.name)
                .join(', ')}
            </span>
          </button>
        ))}
        {!projects.length && (
          <p className='px-4 py-6 text-center text-(--muted)'>No project uses this domain.</p>
        )}
      </Card>
      <Modal
        open={paying}
        onClose={() => {
          setPaying(false);
          setError(null);
        }}
        title={`Renew ${domain.name}`}
        text={`One more year for ${usd(domain.renewalCents)}.`}
        action={`Pay ${usd(domain.renewalCents)}`}
        disabled={!source}
        onAction={pay}
      >
        <PayWith value={source} onChange={setSource} autoSelect appearance={payLook} />
        {error && (
          <Note kind='error' className='mt-4'>
            {error}
          </Note>
        )}
      </Modal>
    </>
  );
}
