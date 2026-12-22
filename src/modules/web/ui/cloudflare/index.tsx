import { useEffect } from 'react';
import { restrictionOf, signOut, useAccount } from '@/world/accounts';
import { RealPage } from '../shared/real-page';
import { readRoute, safeNext } from '../shared/route';
import {
  AddSitePage,
  AuditPage,
  BillingPage,
  DomainsPage,
  HomePage,
  RegisterPage,
  RegistrationsPage,
  SupportPage,
  TransferPage
} from './account/pages';
import { Auth } from './auth';
import { SERVICE, useSites } from './engine/state';
import { Button, Note } from './kit';
import { Page, Shell } from './shell';
import { OverviewPage } from './zone/overview';
import { AnalyticsPage, CachingPage, CertificatesPage, DnsSettingsPage, SslPage } from './zone/pages';
import { RecordsPage } from './zone/records';
import { SecurityPage } from './zone/security';
import type { SurfaceProps } from '@/contracts/module';
import type { Site } from './engine/state';
import type { Go } from './shell';

function Leave({ to, go }: { to: string; go: Go }): null {
  useEffect(() => go(to, { replace: true }));
  return null;
}

function zonePage(
  site: Site,
  [section = '', page = '']: string[],
  go: Go
): [title: string, content: React.JSX.Element] {
  if (section === 'dns')
    return page === 'settings'
      ? ['DNS settings', <DnsSettingsPage key='s' site={site} />]
      : ['DNS records', <RecordsPage key='r' site={site} go={go} />];
  if (section === 'analytics') return ['Traffic', <AnalyticsPage key='a' site={site} go={go} />];
  if (section === 'ssl-tls')
    return page === 'edge-certificates'
      ? ['Edge Certificates', <CertificatesPage key='c' site={site} go={go} />]
      : ['SSL/TLS', <SslPage key='t' site={site} />];
  if (section === 'security') return ['Security', <SecurityPage key='w' site={site} go={go} />];
  if (section === 'caching') return ['Caching', <CachingPage key='p' site={site} />];
  return ['Overview', <OverviewPage key='o' site={site} go={go} />];
}

function accountPage(
  [first = '', second = '', third = '']: string[],
  go: Go
): [title: string, content: React.JSX.Element] {
  switch (first) {
    case 'domains':
      return ['Domains', <DomainsPage key='d' go={go} />];
    case 'add-site':
      return [
        'Connect a domain',
        <AddSitePage key={`${second}${third}`} name={second || undefined} step={third} go={go} />
      ];
    case 'registrar':
      if (second === 'register') return ['Register domains', <RegisterPage key='g' go={go} />];
      if (second === 'transfer') return ['Transfer domains', <TransferPage key='t' />];
      return ['Domain registration', <RegistrationsPage key='m' go={go} />];
    case 'billing':
      return ['Billing', <BillingPage key='b' />];
    case 'audit-log':
      return ['Audit logs', <AuditPage key='l' />];
    case 'support':
      return ['Support', <SupportPage key='s' />];
    default:
      return ['Account home', <HomePage key='h' go={go} />];
  }
}

const ACCOUNT_PAGES = new Set([
  'home',
  'domains',
  'add-site',
  'registrar',
  'billing',
  'audit-log',
  'support'
]);

export default function Cloudflare({ path, host, navigate }: SurfaceProps): React.JSX.Element {
  const account = useAccount(SERVICE);
  const sites = useSites();
  const { segments, query } = readRoute(path);
  const [first = ''] = segments;
  const go: Go = (to, options) => navigate(to, options);

  if (!host.startsWith('dash.'))
    return (
      <RealPage
        url={`https://www.cloudflare.com${path}`}
        navigate={navigate}
        inside={(target) =>
          target.host === 'dash.cloudflare.com'
            ? target.href
            : target.host.endsWith('cloudflare.com') && !/^(developers|blog|community)\./.test(target.host)
              ? target.pathname
              : null
        }
        otherwise={<Leave to='https://dash.cloudflare.com/' go={go} />}
      />
    );

  const next = safeNext(query.get('next'), '/home');
  if (!account) {
    if (first === 'login' || first === 'sign-up')
      return (
        <Auth
          key={first}
          mode={first}
          go={go}
          next={query.get('next') ?? ''}
          onDone={() => go(next, { replace: true })}
        />
      );
    return <Leave to={`/login${first ? `?next=${encodeURIComponent(path)}` : ''}`} go={go} />;
  }
  if (first === 'login' || first === 'sign-up') return <Leave to={next} go={go} />;

  const restriction = restrictionOf(SERVICE);
  if (restriction && restriction.kind !== 'limited' && first !== 'support')
    return (
      <Shell path={path} go={go} title='Account'>
        <Page title='Your account is not available'>
          <Note kind='error'>{restriction.reason}</Note>
          <div className='flex gap-2'>
            <Button look='primary' onClick={() => go('/support')}>
              Contact support
            </Button>
            <Button onClick={() => signOut(SERVICE)}>Log out</Button>
          </div>
        </Page>
      </Shell>
    );

  const site = sites.find((s) => s.name === first.toLowerCase());
  if (site?.status === 'setup') return <Leave to={`/add-site/${site.name}`} go={go} />;
  if (!site && first.includes('.') && !ACCOUNT_PAGES.has(first))
    return (
      <Shell path={path} go={go} title='Domains'>
        <Page title={`${first} is not in this account`}>
          <Button look='primary' className='justify-self-start' onClick={() => go('/add-site')}>
            Connect a domain
          </Button>
        </Page>
      </Shell>
    );
  const [title, content] = site ? zonePage(site, segments.slice(1), go) : accountPage(segments, go);
  return (
    <Shell path={path} go={go} site={site} title={site ? `${title} | ${site.name}` : title}>
      {content}
    </Shell>
  );
}
