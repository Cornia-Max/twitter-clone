import { ArrowUpRight, Check, Globe, X } from 'lucide-react';
import { openUrl } from '@/os/api';
import { Button } from '../vercel/kit/controls';
import type { Offer, Outcome } from '../../engine/v0/state';

/** The end of a piece of work: the address, and what was tried there with a real request. */
export function OutcomeCard({ outcome: { host, items } }: { outcome: Outcome }): React.JSX.Element {
  const online = items.find(({ what }) => what === 'site')?.ok;
  return (
    <section
      aria-label='What is online'
      className='overflow-hidden rounded-xl shadow-[0_0_0_1px_var(--edge)]'
    >
      <header className='flex items-center gap-3 px-3.5 py-3'>
        <Globe size={18} className='shrink-0 text-(--muted)' />
        <span className='min-w-0 flex-1 truncate font-medium'>{host}</span>
        <Button
          size='small'
          className='h-10! shrink-0'
          look={online ? 'primary' : 'secondary'}
          icon={<ArrowUpRight size={15} />}
          onClick={() => openUrl(`https://${host}`, { newTab: true })}
        >
          Open site
        </Button>
      </header>
      <ul className='grid gap-2 border-t border-(--line) px-3.5 py-3 text-sm'>
        {items.map(({ what, name, ok, text }) => (
          <li key={what + name} className='flex items-start gap-2 leading-5'>
            {ok ? (
              <Check size={15} aria-label='Works' className='mt-0.5 shrink-0 text-(--good)' />
            ) : (
              <X size={15} aria-label='Does not work' className='mt-0.5 shrink-0 text-(--red-ink)' />
            )}
            <span className='min-w-0 wrap-break-word'>
              <b className='font-medium'>{name}</b> <span className='text-(--muted)'>{text}</span>
            </span>
          </li>
        ))}
      </ul>
    </section>
  );
}

/** What v0 would do next, one tap each. */
export const Offers = ({
  offers,
  disabled,
  onTake
}: {
  offers: Offer[];
  disabled: boolean;
  onTake: (offer: Offer) => void;
}): React.JSX.Element => (
  <ul className='grid gap-2'>
    {offers.map((offer) => (
      <li key={offer.id} className='grid gap-1'>
        <Button
          className='h-auto! min-h-11 w-full whitespace-normal'
          look={offer.state === 'open' ? 'primary' : 'secondary'}
          disabled={disabled || offer.state !== 'open'}
          icon={offer.state === 'done' ? <Check size={15} /> : undefined}
          onClick={() => onTake(offer)}
        >
          {offer.label}
        </Button>
        {offer.note && offer.state === 'open' && (
          <span className='px-1 text-center text-[13px] text-(--muted)'>{offer.note}</span>
        )}
      </li>
    ))}
  </ul>
);
