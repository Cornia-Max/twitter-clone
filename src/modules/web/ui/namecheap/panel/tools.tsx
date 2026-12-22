import { useState } from 'react';
import { ArrowRight, Copy, X } from 'lucide-react';
import { toast } from '@/os/api';
import { copyToClipboard } from '@/ui/terminal/clipboard';
import { names } from '../../../engine/names';
import { allowIp, apiSettings, switchApi } from '../../../engine/names/api';
import { redirectTo, stopRedirect } from '../../../engine/names/redirects';
import { Button, Field, Input, Modal, Select, Switch } from '../kit';
import type { DomainRecord } from '@/contracts/web';

/** Profile, Tools: the key for programs and the addresses that may use it. */
export function ApiAccess({ user }: { user: string }): React.JSX.Element {
  names.use((s) => ({ api: s.api }));
  const { on, key, ips } = apiSettings();
  const [ip, setIp] = useState('');
  const [error, setError] = useState<string | null>(null);
  const [asking, setAsking] = useState(false);
  return (
    <section className='max-w-xl'>
      <h2 className='mt-10 mb-4 flex items-center justify-between gap-4 text-xl font-light text-(--muted)'>
        API access <Switch label='API access' on={on} onChange={(next) => switchApi(next)} />
      </h2>
      {on && (
        <div className='grid grid-cols-[minmax(0,1fr)] gap-5'>
          <Field label='API key'>
            {(id) => (
              <span className='flex gap-2'>
                <Input id={id} readOnly value={key} className='font-mono text-[13px]!' />
                <Button
                  aria-label='Copy key'
                  className='h-10'
                  onClick={() => void copyToClipboard(key).then(() => toast('Copied'))}
                >
                  <Copy size={15} />
                </Button>
                <Button className='h-10' onClick={() => setAsking(true)}>
                  Reset
                </Button>
              </span>
            )}
          </Field>
          <Field label='Whitelisted IPs' error={error} hint='Send one of them as ClientIp with every call.'>
            {(id) => (
              <form
                className='flex gap-2'
                onSubmit={(event) => {
                  event.preventDefault();
                  const problem = allowIp(ip, true);
                  setError(problem);
                  if (!problem) setIp('');
                }}
              >
                <Input
                  id={id}
                  value={ip}
                  inputMode='decimal'
                  placeholder='203.0.113.7'
                  onChange={(event) => {
                    setIp(event.target.value);
                    setError(null);
                  }}
                />
                <Button type='submit' className='h-10' disabled={!ip.trim()}>
                  Add IP
                </Button>
              </form>
            )}
          </Field>
          <ul>
            {ips.map((address) => (
              <li key={address} className='flex items-center justify-between border-b border-(--line) py-2'>
                <span className='font-mono text-sm'>{address}</span>
                <button
                  type='button'
                  aria-label={`Remove ${address}`}
                  className='grid size-9 place-items-center text-(--muted)'
                  onClick={() => allowIp(address, false)}
                >
                  <X size={16} />
                </button>
              </li>
            ))}
          </ul>
          <pre className='overflow-x-auto rounded bg-(--panel) p-3 text-[12px] leading-5'>
            {`curl "https://api.namecheap.com/xml.response?ApiUser=${user}&ApiKey=$KEY&UserName=${user}&ClientIp=${ips[0] ?? '203.0.113.7'}&Command=namecheap.domains.getList"`}
          </pre>
        </div>
      )}
      {asking && (
        <Modal
          title='Reset the API key?'
          action='Reset'
          onClose={() => setAsking(false)}
          onAction={() => {
            switchApi(true, true);
            setAsking(false);
          }}
        >
          Programs that use the old key stop working at once.
        </Modal>
      )}
    </section>
  );
}

/** Sends the domain, or a name in front of it, on to another address. */
export function RedirectDomain({ domain }: { domain: DomainRecord }): React.JSX.Element {
  const { redirects = {} } = names.use((s) => ({ redirects: s.redirects }));
  const [label, setLabel] = useState('@');
  const [to, setTo] = useState('');
  const [kind, setKind] = useState('301');
  const [error, setError] = useState<string | null>(null);
  const mine = Object.entries(redirects).filter(
    ([host]) => host === domain.name || host.endsWith(`.${domain.name}`)
  );
  return (
    <>
      <ul>
        {mine.map(([host, target]) => (
          <li key={host} className='flex items-center gap-3 border-b border-(--line) py-3 text-(--muted)'>
            <span className='min-w-0 flex-1 text-sm leading-6 break-all'>
              <b className='text-(--strong)'>{host}</b> <ArrowRight size={13} className='inline' />{' '}
              {target.to}
            </span>
            <button
              type='button'
              aria-label={`Stop redirecting ${host}`}
              className='grid size-9 shrink-0 place-items-center'
              onClick={() => stopRedirect(host)}
            >
              <X size={16} />
            </button>
          </li>
        ))}
      </ul>
      <form
        className='mt-3 grid gap-2 @xl:flex'
        onSubmit={(event) => {
          event.preventDefault();
          const problem = redirectTo(
            label === '@' ? domain.name : `${label}.${domain.name}`,
            to,
            kind === '301'
          );
          setError(problem);
          if (!problem) setTo('');
        }}
      >
        <Select aria-label='Source' value={label} onChange={(event) => setLabel(event.target.value)}>
          <option value='@'>{domain.name}</option>
          <option value='www'>www.{domain.name}</option>
        </Select>
        <Input
          aria-label='Destination'
          placeholder='https://example.com'
          autoCapitalize='off'
          spellCheck={false}
          value={to}
          onChange={(event) => {
            setTo(event.target.value);
            setError(null);
          }}
        />
        <span className='flex gap-2'>
          <Select aria-label='Kind' value={kind} onChange={(event) => setKind(event.target.value)}>
            <option value='301'>Permanent (301)</option>
            <option value='302'>Unmasked (302)</option>
          </Select>
          <Button type='submit' className='h-10' disabled={!to.trim()}>
            Add
          </Button>
        </span>
      </form>
      {error && (
        <p role='alert' className='mt-2 text-[13px] text-(--red)'>
          {error}
        </p>
      )}
    </>
  );
}
