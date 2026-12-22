import { useEffect, useState } from 'react';
import { service } from '@/kernel/services';
import { cleanDomain, domainProblem, useDomains } from '../../../engine';
import { registrations } from '../../../engine/state';
import { REGISTRAR } from '../engine/state';
import { offerPath } from '../market/offers';
import { Button, Input, Notice } from '../kit';
import type { DomainQuote } from '@/contracts/web';
import type { Go } from './frame';

const day = (at?: number): string => (at ? new Date(at).toISOString().slice(0, 10) : 'not published');

/** What the registry publishes about a name. Who holds it is not part of it: registrars keep that private. */
export function Whois({ query, go }: { query: string; go: Go }): React.JSX.Element {
  const [text, setText] = useState(query);
  const name = cleanDomain(query);
  const problem = name ? domainProblem(name) : null;
  const [quote, setQuote] = useState<DomainQuote | null>();
  const facts = registrations.use((s) => s.names[name]);
  const own = useDomains().find((domain) => domain.name === name && !domain.releasedAt);
  useEffect(() => {
    if (!name || problem) return;
    let open = true;
    void service('web')
      .checkDomain(name, REGISTRAR)
      .then(
        (answer) => open && setQuote(answer),
        () => open && setQuote(null)
      );
    return () => void (open = false);
  }, [name, problem]);
  const rows = own
    ? [
        ['Registrar', own.registrar],
        ['Created', day(own.registeredAt)],
        ['Expires', day(own.expiresAt)],
        ['Name servers', own.nameservers.join(', ')],
        ['Registrant', own.privacy ? 'Withheld for Privacy ehf' : 'You']
      ]
    : [
        ['Created', day(facts?.createdAt)],
        ['Expires', day(facts?.expiresAt)],
        ['Name servers', facts?.nameservers?.join(', ') || 'not published'],
        ['Registrant', 'Redacted for privacy']
      ];
  return (
    <div className='mx-auto max-w-2xl px-4 py-8'>
      <h1 className='text-3xl font-light text-(--muted)'>WHOIS lookup</h1>
      <form
        className='mt-5 flex gap-2'
        onSubmit={(event) => {
          event.preventDefault();
          go(`/domains/whois/?name=${encodeURIComponent(cleanDomain(text))}`);
        }}
      >
        <Input
          type='search'
          aria-label='Domain'
          placeholder='example.com'
          autoCapitalize='off'
          spellCheck={false}
          className='h-11!'
          value={text}
          onChange={(event) => setText(event.target.value)}
        />
        <Button type='submit' look='orange' className='h-11!' disabled={!text.trim()}>
          Search
        </Button>
      </form>
      {!name ? null : problem ? (
        <div className='mt-6'>
          <Notice kind='error'>{problem}</Notice>
        </div>
      ) : quote === undefined && !own ? (
        <div className='mt-6 h-48 animate-pulse rounded bg-(--panel)' />
      ) : own || quote?.taken ? (
        <>
          <h2 className='mt-7 text-xl font-bold break-all text-(--strong)'>{name}</h2>
          <dl className='mt-3 border-t-2 border-(--teal)'>
            {rows.map(([label, value]) => (
              <div key={label} className='flex gap-4 border-b border-(--hair) py-3'>
                <dt className='w-32 shrink-0 text-(--muted)'>{label}</dt>
                <dd className='min-w-0 break-words text-(--strong)'>{value}</dd>
              </div>
            ))}
          </dl>
          {!own && (
            <Button look='orange' className='mt-6 h-11!' onClick={() => go(offerPath(name))}>
              Make offer
            </Button>
          )}
        </>
      ) : (
        <div className='mt-6 grid justify-items-start gap-5'>
          <Notice kind={quote?.available ? 'good' : 'warning'}>
            {quote?.available
              ? `${name} is not registered. You can have it.`
              : (quote?.reason ?? 'The registry did not answer. Try again in a moment.')}
          </Notice>
          {quote?.available && (
            <Button
              look='orange'
              className='h-11!'
              onClick={() => go(`/domains/registration/results/?domain=${encodeURIComponent(name)}`)}
            >
              Register {name}
            </Button>
          )}
        </div>
      )}
    </div>
  );
}
