import { useState } from 'react';
import { ArrowRight, X } from 'lucide-react';
import { playerEmail } from '@/world/comms';
import { names } from '../../../engine/names';
import { forwardMail, forwardsOf, otherMail, stopForward } from '../../../engine/names/forwards';
import { Button, Input } from '../kit';
import type { DomainRecord } from '@/contracts/web';

/** Free forwarders: mail to a name at the domain goes on to an address the player already reads. */
export function RedirectEmail({ domain }: { domain: DomainRecord }): React.JSX.Element {
  names.use((s) => ({ forwards: s.forwards }));
  const [alias, setAlias] = useState('');
  const [to, setTo] = useState(() => playerEmail()?.email ?? '');
  const [error, setError] = useState<string | null>(null);
  const mine = forwardsOf(domain.name);
  if (!domain.nameservers.every((ns) => /registrar-servers\.com$/.test(ns)))
    return (
      <p className='leading-6 text-(--muted)'>
        Forwarding works with Namecheap BasicDNS. This domain uses other nameservers, so its mail is set up
        there.
      </p>
    );
  return (
    <>
      <ul>
        {mine.map(([address, target]) => (
          <li key={address} className='flex items-center gap-3 border-b border-(--line) py-3 text-(--muted)'>
            <span className='min-w-0 flex-1 text-sm leading-6 break-all'>
              <b className='text-(--strong)'>{address.startsWith('*') ? `Catch-all ${address}` : address}</b>{' '}
              <ArrowRight size={13} className='inline' /> {target}
            </span>
            <button
              type='button'
              aria-label={`Remove the forwarder ${address}`}
              className='grid size-9 shrink-0 place-items-center'
              onClick={() => stopForward(address)}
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
          const problem = forwardMail(domain, alias, to);
          setError(problem);
          if (!problem) setAlias('');
        }}
      >
        <Input
          aria-label='Alias'
          placeholder='Alias, or * for all'
          autoCapitalize='off'
          spellCheck={false}
          value={alias}
          onChange={(event) => {
            setAlias(event.target.value);
            setError(null);
          }}
        />
        <Input
          aria-label='Forward to'
          type='email'
          inputMode='email'
          placeholder='Forward to'
          autoCapitalize='off'
          value={to}
          onChange={(event) => {
            setTo(event.target.value);
            setError(null);
          }}
        />
        <Button type='submit' className='h-10' disabled={!alias.trim() || !to.trim()}>
          Add forwarder
        </Button>
      </form>
      {error && (
        <p role='alert' className='mt-2 text-[13px] text-(--red)'>
          {error}
        </p>
      )}
      {otherMail(domain) && (
        <p className='mt-2 text-[13px] leading-5 text-(--muted)'>
          Another mail service takes the mail of this domain now. A forwarder replaces its records.
        </p>
      )}
    </>
  );
}
