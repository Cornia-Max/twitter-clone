import { useState } from 'react';
import cn from 'clsx';
import { ExternalLink, Home, Plus } from 'lucide-react';
import { useNow } from '@/kernel/clock';
import { openUrl, toast } from '@/os/api';
import { useDomains } from '../../../../engine';
import { pointAtHosting } from '../../../../engine/hosted/open';
import { addSite, changeSite, removeSite } from '../../../../engine/hosted/sites';
import { certificateOf, pointedSince } from '../../../../engine/hosted/state';
import { HOSTING_NS } from '../../../../engine/hosted/zone';
import { Alert, Button, Card, Field, Input, link, Modal, Page } from './kit';
import type { HostedDomain } from '../../../../engine/hosted/state';
import type { PageProps } from './kit';

const KINDS = { main: 'Main Domain', addon: 'Addon Domain', sub: 'Subdomain', alias: 'Alias' };

function Create({
  account,
  onClose
}: Pick<PageProps, 'account'> & { onClose: () => void }): React.JSX.Element {
  const [name, setName] = useState('');
  const [share, setShare] = useState(false);
  const [folder, setFolder] = useState<string | null>(null);
  const [error, setError] = useState<string | null>(null);
  const [busy, setBusy] = useState(false);
  const root = share ? 'public_html' : (folder ?? name.trim().toLowerCase());
  return (
    <Modal
      title='Create a New Domain'
      onClose={onClose}
      action='Submit'
      busy={busy}
      disabled={!name.trim()}
      onAction={() => {
        setBusy(true);
        void addSite(account, name, root).then((problem) => {
          setBusy(false);
          if (problem) return setError(problem);
          toast(`You have successfully created the domain “${name.trim().toLowerCase()}”`);
          onClose();
        });
      }}
    >
      <div className='grid gap-5'>
        <Field
          label='Domain'
          error={error}
          hint={`Enter the domain or a subdomain like blog.${account.domain}`}
        >
          {(id) => (
            <Input
              id={id}
              value={name}
              autoCapitalize='off'
              spellCheck={false}
              placeholder='example.com'
              onChange={(e) => setName(e.target.value)}
            />
          )}
        </Field>
        <label className='flex min-h-11 items-start gap-2.5 text-sm leading-5'>
          <input
            type='checkbox'
            className='mt-0.5 size-4.5 shrink-0 accent-[#2c56a3]'
            checked={share}
            onChange={(e) => setShare(e.target.checked)}
          />
          Share document root (/home/{account.username}/public_html) with “{account.domain}”.
        </label>
        {!share && (
          <Field
            label='Document Root (File System Location)'
            hint='The folder where the files of this domain are.'
          >
            {(id) => (
              <Input
                id={id}
                value={root}
                autoCapitalize='off'
                spellCheck={false}
                onChange={(e) => setFolder(e.target.value)}
              />
            )}
          </Field>
        )}
      </div>
    </Modal>
  );
}

function Manage({
  account,
  site,
  onClose,
  open
}: Pick<PageProps, 'account' | 'open'> & { site: HostedDomain; onClose: () => void }): React.JSX.Element {
  const [root, setRoot] = useState(site.root.slice(1));
  const [to, setTo] = useState(site.redirect?.to ?? '');
  const [sure, setSure] = useState(false);
  const [error, setError] = useState<string | null>(null);
  return (
    <Modal
      title={`Manage the Domain: ${site.name}`}
      onClose={onClose}
      action='Update'
      onAction={() => {
        const target = to.trim() && !/^https?:/i.test(to.trim()) ? `https://${to.trim()}` : to.trim();
        if (target && !URL.canParse(target)) return setError('Enter a full address like https://example.com');
        changeSite(account.id, site.name, {
          root: `/${root.trim().replace(/^\/+|\/+$/g, '') || 'public_html'}`,
          redirect: target ? { to: target, code: 301 } : undefined
        });
        toast('Domain updated');
        onClose();
      }}
    >
      <div className='grid gap-5'>
        <Field label='Document Root' hint={`/home/${account.username}/${root}`}>
          {(id) => (
            <Input
              id={id}
              value={root}
              autoCapitalize='off'
              spellCheck={false}
              onChange={(e) => setRoot(e.target.value)}
            />
          )}
        </Field>
        <Field
          label='Redirects To'
          error={error}
          hint='Leave it empty to show the files of the folder above.'
        >
          {(id) => (
            <Input
              id={id}
              value={to}
              autoCapitalize='off'
              spellCheck={false}
              placeholder='Not redirected'
              onChange={(e) => setTo(e.target.value)}
            />
          )}
        </Field>
        <button
          type='button'
          className={cn(link, 'justify-self-start')}
          onClick={() => open(`zone_editor/index.html?domain=${site.name}`)}
        >
          Modify the zone of this domain
        </button>
        {site.kind !== 'main' && (
          <div className='border-t border-[#e3e7ef] pt-4'>
            {sure ? (
              <span className='flex flex-wrap items-center gap-3'>
                Remove {site.name}? The files stay.
                <Button
                  look='danger'
                  onClick={() => {
                    removeSite(account.id, site.name);
                    onClose();
                  }}
                >
                  Yes, Remove
                </Button>
              </span>
            ) : (
              <Button look='quiet' onClick={() => setSure(true)}>
                Remove Domain
              </Button>
            )}
          </div>
        )}
      </div>
    </Modal>
  );
}

export default function Domains({ account, open }: PageProps): React.JSX.Element {
  const [creating, setCreating] = useState(false);
  const [managing, setManaging] = useState<string | null>(null);
  const now = useNow(4000);
  const owned = useDomains();
  const site = account.domains.find((d) => d.name === managing);
  return (
    <Page
      title='Domains'
      open={open}
      text='Manage the websites of your account: where their files are, redirects and secure connections.'
    >
      <Card
        title='List Domains'
        flush
        action={
          <Button onClick={() => setCreating(true)}>
            <Plus size={16} /> Create A New Domain
          </Button>
        }
      >
        <ul className='divide-y divide-[#e3e7ef]'>
          {account.domains.map((d) => {
            const here = pointedSince(d.name, account.ip, now) !== null;
            const certificate = certificateOf(account, d.name, now);
            const mine = owned.find((o) => o.name === d.name || d.name.endsWith(`.${o.name}`));
            const on = mine?.nameservers.join() === HOSTING_NS.join();
            return (
              <li key={d.name} className='grid gap-3 px-4 py-4 @3xl:px-6'>
                <div className='flex flex-wrap items-center gap-x-4 gap-y-2'>
                  <button
                    type='button'
                    className={cn(
                      link,
                      'flex min-w-0 items-center gap-1.5 text-base font-semibold break-all'
                    )}
                    onClick={() => openUrl(`${certificate.kind === 'valid' ? 'https' : 'http'}://${d.name}/`)}
                  >
                    {d.name} <ExternalLink size={14} className='shrink-0' />
                  </button>
                  <span className='rounded bg-[#e7eefb] px-2 py-0.5 text-xs text-[#2c56a3]'>
                    {KINDS[d.kind]}
                  </span>
                  <Button look='plain' className='ml-auto min-h-9' onClick={() => setManaging(d.name)}>
                    Manage
                  </Button>
                </div>
                <div className='grid gap-x-8 gap-y-2 text-sm @xl:grid-cols-3'>
                  <span>
                    <span className='block text-xs text-[#667085]'>Document Root</span>
                    <button
                      type='button'
                      className={cn(link, 'flex items-center gap-1 break-all')}
                      onClick={() => open(`filemanager/index.html?dir=${encodeURIComponent(d.root)}`)}
                    >
                      <Home size={14} className='shrink-0' /> {d.root}
                    </button>
                  </span>
                  <span>
                    <span className='block text-xs text-[#667085]'>Redirects To</span>
                    <span className='break-all'>{d.redirect?.to ?? 'Not Redirected'}</span>
                  </span>
                  <label className='flex items-center gap-2.5'>
                    <input
                      type='checkbox'
                      role='switch'
                      aria-label={`Force HTTPS Redirect for ${d.name}`}
                      className='size-5 accent-[#138a50] disabled:opacity-50'
                      checked={!!d.forceHttps}
                      disabled={certificate.kind !== 'valid'}
                      onChange={(e) => changeSite(account.id, d.name, { forceHttps: e.target.checked })}
                    />
                    Force HTTPS Redirect
                  </label>
                </div>
                {!here && (
                  <Alert kind='warning'>
                    {mine && !on ? (
                      <span className='flex flex-wrap items-center gap-3'>
                        <span className='min-w-0 flex-1 basis-52'>
                          {d.name} does not lead to this server yet. It needs the nameservers{' '}
                          {HOSTING_NS.join(' and ')}, or an A record with {account.ip}.
                        </span>
                        <Button
                          look='plain'
                          className='min-h-9'
                          onClick={() => {
                            pointAtHosting(mine.name);
                            toast('Nameservers changed. This can take up to an hour.');
                          }}
                        >
                          Use these nameservers
                        </Button>
                      </span>
                    ) : mine ? (
                      <>The new nameservers of {d.name} are not visible everywhere yet.</>
                    ) : (
                      <>
                        {d.name} is not registered to you here. Point it at {HOSTING_NS.join(' and ')} where
                        it is registered.
                      </>
                    )}
                  </Alert>
                )}
              </li>
            );
          })}
        </ul>
      </Card>
      {creating && <Create account={account} onClose={() => setCreating(false)} />}
      {site && <Manage account={account} site={site} open={open} onClose={() => setManaging(null)} />}
    </Page>
  );
}
