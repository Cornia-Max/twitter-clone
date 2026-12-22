import { useState } from 'react';
import cn from 'clsx';
import { AlertTriangle, CircleCheck, LoaderCircle } from 'lucide-react';
import { useNow } from '@/kernel/clock';
import { openUrl, toast } from '@/os/api';
import { pointHere, useDomain } from '../../../engine';
import { registrableDomain } from '../../../engine/tlds';
import { Button, ring, TextLink } from '../kit/controls';
import { CopyIcon, Pill } from '../kit/surface';
import type { DomainConfig, DomainRecord } from '@/contracts/web';

export const VERCEL_NS = ['ns1.vercel-dns.com', 'ns2.vercel-dns.com'];

export const DomainState = ({ config }: { config: DomainConfig }): React.JSX.Element =>
  config.status === 'valid' ? (
    <Pill tone='blue' icon={<CircleCheck size={12} />}>
      Valid Configuration
    </Pill>
  ) : config.status === 'issuing_certificate' ? (
    <Pill tone='amber' icon={<LoaderCircle size={12} className='animate-spin' />}>
      Generating SSL Certificate
    </Pill>
  ) : (
    <Pill tone='red' icon={<AlertTriangle size={12} />}>
      Invalid Configuration
    </Pill>
  );

/** Where the records of a domain are edited. */
export function openRegistrar(domain: DomainRecord): void {
  if (/namecheap/i.test(domain.registrar))
    openUrl(`https://ap.www.namecheap.com/Domains/DomainControlPanel/${domain.name}/advancedns`, {
      preferApp: true
    });
  else if (/cloudflare/i.test(domain.registrar)) openUrl('https://dash.cloudflare.com/', { preferApp: true });
}

export function RecordTable({
  rows
}: {
  rows: { type: string; name: string; value: string }[];
}): React.JSX.Element {
  return (
    <div className='overflow-x-auto rounded-lg bg-(--hover) font-[family-name:var(--mono)] text-[13px]'>
      <table className='w-full text-left'>
        <thead className='text-(--muted)'>
          <tr className='[&>th]:px-4 [&>th]:pt-3 [&>th]:pb-1 [&>th]:font-normal'>
            <th>Type</th>
            <th>Name</th>
            <th>Value</th>
          </tr>
        </thead>
        <tbody>
          {rows.map((row) => (
            <tr key={`${row.type}${row.name}${row.value}`} className='[&>td]:px-4 [&>td]:py-2'>
              <td>{row.type}</td>
              {[row.name, row.value].map((text, i) => (
                <td key={i}>
                  <span className='flex items-center gap-1.5'>
                    <span className='break-all'>{text}</span>
                    <CopyIcon text={text} label={`Copy ${text}`} />
                  </span>
                </td>
              ))}
            </tr>
          ))}
        </tbody>
      </table>
    </div>
  );
}

/** What has to change at the domain's provider, and what the world's DNS answers now. */
export function DnsHelp({ config }: { config: DomainConfig }): React.JSX.Element {
  const [tab, setTab] = useState<'records' | 'nameservers'>('records');
  const now = useNow(1000);
  const apex = registrableDomain(config.name);
  const owned = useDomain(apex) ?? undefined;
  const onTheWay = !!config.liveAt && config.liveAt > now;
  if (config.status !== 'invalid') return <></>;
  return (
    <div className='mt-4 border-t border-(--edge) pt-4'>
      {owned && (
        <div className='mb-4 flex flex-wrap items-center gap-3 rounded-lg border border-(--edge) p-3.5'>
          <p className='min-w-0 flex-1 basis-56 leading-6'>
            {apex} is yours. Vercel can set the right records for you, also when others are in the way.
          </p>
          <Button
            onClick={() => {
              const { ok, text } = pointHere(config.name);
              toast(ok ? `${config.name} is connected` : (text ?? 'The records could not be set.'));
            }}
          >
            Connect automatically
          </Button>
        </div>
      )}
      <div role='tablist' aria-label='How to connect' className='flex gap-5 border-b border-(--edge)'>
        {(
          [
            ['records', 'DNS Records'],
            ['nameservers', 'Vercel DNS']
          ] as const
        ).map(([id, label]) => (
          <button
            key={id}
            type='button'
            role='tab'
            aria-selected={tab === id}
            onClick={() => setTab(id)}
            className={cn(
              ring,
              '-mb-px border-b-2 pb-2.5',
              tab === id ? 'border-(--ink)' : 'border-transparent text-(--muted) hover:text-(--ink)'
            )}
          >
            {label}
          </button>
        ))}
      </div>
      <p className='my-4 leading-6'>
        {tab === 'records'
          ? 'The DNS records at your provider must match the following records to verify and connect your domain to Vercel.'
          : 'Update the nameservers of your domain at your provider to manage its DNS records on Vercel.'}
      </p>
      <RecordTable
        rows={
          tab === 'records'
            ? config.expected
            : VERCEL_NS.map((value, i) => ({ type: `NS ${i + 1}`, name: apex, value }))
        }
      />
      {tab === 'records' && config.found.length > 0 && (
        <p className='mt-3 text-[13px] leading-5 text-(--muted)'>
          Right now it answers with{' '}
          {config.found.map(({ type, value }) => (
            <code key={value} className='font-[family-name:var(--mono)] text-(--ink)'>
              {type} {value}{' '}
            </code>
          ))}
        </p>
      )}
      <div className='mt-4 flex flex-wrap items-center gap-3 text-[13px] leading-5 text-(--muted)'>
        <p className='min-w-0 flex-1 basis-60'>
          {onTheWay
            ? 'We found the change. It works in a few seconds.'
            : 'We notice a change at your provider within seconds.'}{' '}
          <TextLink
            onClick={() => openUrl('https://vercel.com/docs/domains/working-with-domains/add-a-domain')}
          >
            Learn More
          </TextLink>
        </p>
        {owned && /namecheap|cloudflare/i.test(owned.registrar) && (
          <Button size='small' look='secondary' onClick={() => openRegistrar(owned)}>
            Open {owned.registrar}
          </Button>
        )}
      </div>
    </div>
  );
}
