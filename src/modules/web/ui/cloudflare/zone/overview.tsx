import { useState } from 'react';
import { ExternalLink } from 'lucide-react';
import { clock, DAY, useNow } from '@/kernel/clock';
import { openUrl, toast } from '@/os/api';
import { useMethodOnFile } from '@/world/methods';
import { usd } from '@/world/money';
import { bytes, compact, duration } from '@/ui/format';
import { PayWith } from '@/ui/pay-with';
import { SERVICE } from '../engine/state';
import { useEdgeTraffic } from '../engine/analytics';
import {
  checkNameservers,
  isExpired,
  ownDomain,
  PRO_PRICE,
  purgeCache,
  removeSite,
  upgradeSite
} from '../engine/zones';
import { Button, Card, CopyLine, longDay, Modal, Note, payLook, Pill, Setting } from '../kit';
import { Page } from '../shell';
import type { PaySource } from '@/contracts/money';
import type { Site } from '../engine/state';
import type { Go } from '../shell';

/** Where the nameservers of a domain are changed. */
function registrarPage(site: Site): string | null {
  const domain = ownDomain(site.name);
  if (!domain) return null;
  if (/vercel/i.test(domain.registrar)) return `https://vercel.com/dashboard/domains/${site.name}`;
  return `https://ap.www.namecheap.com/Domains/DomainControlPanel/${site.name}/domain`;
}

export function Activation({ site, go }: { site: Site; go: Go }): React.JSX.Element {
  const now = useNow(1000);
  const domain = ownDomain(site.name);
  const page = registrarPage(site);
  const changed = domain && site.nameservers.every((ns) => domain.nameservers.includes(ns));
  const expired = !!domain && isExpired(domain, now);
  const left = domain?.nameserversLiveAt ? domain.nameserversLiveAt - now : 0;
  return (
    <Card className='p-5'>
      <div className='flex flex-wrap items-center gap-3'>
        <h2 className='text-base font-semibold'>
          {site.status === 'moved'
            ? `${site.name} left Cloudflare`
            : `${site.name} is not yet active on Cloudflare`}
        </h2>
        <Pill tone='wait'>{site.status === 'moved' ? 'Moved' : 'Pending nameserver update'}</Pill>
      </div>
      {expired ? (
        <p className='mt-3 leading-6 text-(--muted)'>
          The domain expired on {longDay(domain.expiresAt)}, and its registrar shows a page of its own. Renew
          it there and the site comes back with all its records.
        </p>
      ) : changed ? (
        <p className='mt-3 leading-6 text-(--muted)'>
          Your registrar has the new nameservers. They take effect{' '}
          {left > 0 ? `in about ${duration(left)}` : 'any moment'}. We send you an email then.
        </p>
      ) : (
        <ol className='mt-4 list-decimal space-y-4 pl-5 leading-6'>
          <li>
            Log in to the administrator account for your domain registrar
            {domain && <b className='font-medium'> ({domain.registrar})</b>}
            {!domain && '. Only the owner of the domain can do that.'}
          </li>
          {(domain?.nameservers.length ?? 0) > 0 && (
            <li>
              Remove these nameservers:
              <span className='mt-1 block font-(family-name:--mono) text-[13px] text-(--muted)'>
                {domain?.nameservers.join(', ')}
              </span>
            </li>
          )}
          <li>
            Replace them with Cloudflare&rsquo;s nameservers:
            <span className='mt-2 grid max-w-md gap-2'>
              {site.nameservers.map((ns, i) => (
                <CopyLine key={ns} value={ns} label={`Copy nameserver ${i + 1}`} />
              ))}
            </span>
          </li>
          <li>Save your changes. We notice them within a few seconds.</li>
        </ol>
      )}
      <div className='mt-5 flex flex-wrap gap-2'>
        {page && (expired || !changed) && (
          <Button look='primary' onClick={() => openUrl(page)}>
            Open {domain?.registrar} <ExternalLink size={14} />
          </Button>
        )}
        <Button
          disabled={expired}
          onClick={() =>
            toast(
              checkNameservers(site.id)
                ? `${site.name} is active`
                : 'The registry still answers with the old nameservers.'
            )
          }
        >
          Check nameservers now
        </Button>
        {!domain && (
          <Button look='link' onClick={() => go('/registrar/register')}>
            Register another domain
          </Button>
        )}
      </div>
    </Card>
  );
}

export function UpgradeDialog({ site, onClose }: { site: Site; onClose: () => void }): React.JSX.Element {
  const onFile = useMethodOnFile(SERVICE);
  const [source, setSource] = useState<PaySource | null>(onFile);
  const [error, setError] = useState<string | null>(null);
  return (
    <Modal
      title={`Upgrade ${site.name} to Pro`}
      onClose={onClose}
      action={`Pay ${usd(PRO_PRICE)}`}
      disabled={!source}
      onAction={() => {
        if (!source) return;
        const problem = upgradeSite(site.id, source);
        setError(problem);
        if (problem) return;
        toast(`${site.name} is on the Pro plan`);
        onClose();
      }}
    >
      <p className='text-(--muted)'>
        {usd(PRO_PRICE)} per month, for this domain. 3,500 DNS records instead of 200, a year of analytics,
        and answers from support within hours.
      </p>
      <PayWith value={source} onChange={setSource} autoSelect appearance={payLook} />
      {error && <Note kind='error'>{error}</Note>}
    </Modal>
  );
}

export const Fact = ({
  label,
  value,
  note
}: {
  label: string;
  value: string;
  note?: string;
}): React.JSX.Element => (
  <div className='min-w-0'>
    <p className='text-(--muted)'>{label}</p>
    <p className='mt-1 text-2xl font-semibold tracking-[-0.02em] tabular-nums'>{value}</p>
    {note && <p className='mt-0.5 text-xs text-(--muted)'>{note}</p>}
  </div>
);

export function OverviewPage({ site, go }: { site: Site; go: Go }): React.JSX.Element {
  const { totals } = useEdgeTraffic(site, DAY, 24);
  const [upgrading, setUpgrading] = useState(false);
  const [removing, setRemoving] = useState(false);
  const [error, setError] = useState<string | null>(null);
  return (
    <Page
      title={site.name}
      text={
        site.activatedAt && site.status === 'active'
          ? `Active since ${longDay(site.activatedAt)}`
          : `Added ${longDay(site.addedAt)}`
      }
      side={site.status === 'active' ? <Pill tone='good'>Active</Pill> : undefined}
    >
      {site.status !== 'active' && <Activation site={site} go={go} />}
      <Card className='p-5'>
        <div className='mb-5 flex items-center justify-between gap-3'>
          <h2 className='text-base font-semibold'>Last 24 hours</h2>
          <Button look='link' onClick={() => go(`/${site.name}/analytics/traffic`)}>
            View analytics
          </Button>
        </div>
        <div className='grid grid-cols-2 gap-6 @3xl:grid-cols-4'>
          <Fact label='Unique visitors' value={compact(totals.visitors)} />
          <Fact label='Total requests' value={compact(totals.requests)} />
          <Fact
            label='Percent cached'
            value={totals.requests ? `${((totals.cached / totals.requests) * 100).toFixed(1)}%` : '0%'}
          />
          <Fact label='Total data served' value={bytes(totals.bytes)} />
        </div>
      </Card>
      <Setting
        title='Quick actions'
        text={
          site.purgedAt
            ? `Cache last purged ${duration(clock.now() - site.purgedAt)} ago.`
            : 'Files changed on your server? Make every edge fetch them again.'
        }
        side={
          <Button
            disabled={site.status !== 'active'}
            onClick={() => {
              purgeCache(site.id);
              toast('Purge request sent. It takes up to 30 seconds.');
            }}
          >
            Purge cache
          </Button>
        }
      />
      <Setting
        title={site.plan === 'pro' ? 'Pro plan' : 'Free plan'}
        text={
          site.plan === 'pro'
            ? `${usd(PRO_PRICE)} per month.`
            : 'DNS, a certificate and caching for one domain, without charge.'
        }
        side={
          site.plan === 'pro' ? (
            <Button onClick={() => go('/billing')}>Billing</Button>
          ) : (
            <Button onClick={() => setUpgrading(true)}>Upgrade</Button>
          )
        }
      />
      <Setting
        title='Remove from Cloudflare'
        text='Deletes the DNS records and settings of this domain. Change its nameservers at your registrar first, or it stops working.'
        side={
          <Button className='text-(--red)!' onClick={() => setRemoving(true)}>
            Remove site
          </Button>
        }
      />
      {upgrading && <UpgradeDialog site={site} onClose={() => setUpgrading(false)} />}
      {removing && (
        <Modal
          title={`Remove ${site.name}`}
          danger
          action='Remove'
          onClose={() => setRemoving(false)}
          onAction={() => {
            const problem = removeSite(site.id);
            setError(problem);
            if (problem) return;
            toast(`${site.name} was removed`);
            go('/domains', { replace: true });
          }}
        >
          <p>
            All {site.records.length} DNS records are deleted.{' '}
            {site.status === 'active' &&
              'The domain still points to our nameservers, so its website and mail stop at once.'}
          </p>
          {error && <Note kind='error'>{error}</Note>}
        </Modal>
      )}
    </Page>
  );
}
