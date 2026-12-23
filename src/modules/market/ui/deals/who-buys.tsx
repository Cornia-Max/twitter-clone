import cn from 'clsx';
import { useHoldings } from '@/world/holdings';
import { roleIn, roles } from '@/world/inname';
import { playerName } from '@/world/player';
import { deals, lookFor } from '../../deals/state';
import type { Role } from '@/world/inname';

/** The company the player is buying for right now. Null when it is for themselves. */
export function useBuyer(): Role | null {
  useHoldings();
  return roleIn(deals.use((s) => ({ buyer: s.buyer })).buyer ?? undefined);
}

/** Whose money and whose name: only asked of somebody who runs a company. */
export function WhoBuys({ className }: { className?: string }): React.JSX.Element | null {
  const buyer = useBuyer();
  const all = roles().filter(({ parent }) => !parent);
  if (!all.length) return null;
  const choices = [
    ...all.map(({ companyId, name }) => ({ id: companyId as string | null, name })),
    { id: null, name: `${playerName()}, privately` }
  ];
  return (
    <fieldset className={className}>
      <legend className='mb-2 text-[13px] font-medium text-(--d-muted)'>Who buys</legend>
      <div className='flex flex-wrap gap-2'>
        {choices.map(({ id, name }) => {
          const chosen = (buyer?.companyId ?? null) === id;
          return (
            <button
              key={id ?? 'me'}
              type='button'
              aria-pressed={chosen}
              onClick={() => lookFor(id)}
              style={{ borderRadius: 'var(--d-field)' }}
              className={cn(
                'min-h-11 border px-4 text-[15px]',
                chosen
                  ? 'border-(--d-accent) bg-(--d-tint) font-semibold text-(--d-ink)'
                  : 'border-(--d-line)'
              )}
            >
              {name}
            </button>
          );
        })}
      </div>
    </fieldset>
  );
}
