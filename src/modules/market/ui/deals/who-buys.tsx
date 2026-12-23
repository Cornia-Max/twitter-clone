import cn from 'clsx';
import { useHoldings } from '@/world/holdings';
import { useAccount } from '@/world/accounts';
import { roleIn, roleOf, roles } from '@/world/inname';
import { playerName } from '@/world/player';
import { deals, lookFor } from '../../deals/state';
import type { Role } from '@/world/inname';

/**
 * The company the player is buying for right now. Null when it is for themselves. Who has not chosen yet buys for the
 * company they name in their letter, or the one in whose Google account they are: nobody signed in as the head of a
 * company means to pay for it out of their own pocket.
 */
export function useBuyer(said = ''): Role | null {
  useHoldings();
  const { buyer, decided } = deals.use((s) => ({ buyer: s.buyer, decided: s.decided }));
  const account = useAccount('google');
  if (buyer || decided) return roleIn(buyer ?? undefined);
  const named = houses().filter(({ name }) => said.toLowerCase().includes(name.toLowerCase()));
  if (named.length === 1) return named[0];
  const seat = roleOf(account);
  return (
    houses().find(({ companyId, name }) => companyId === seat?.companyId || name === seat?.parent) ?? null
  );
}
/** A company that belongs to another one does not buy on its own. */
const houses = (): Role[] => roles().filter(({ parent }) => !parent);

/** Whose money and whose name: only asked of somebody who runs a company. */
export function WhoBuys({
  said,
  className
}: {
  /** What stands in the letter so far. */
  said?: string;
  className?: string;
}): React.JSX.Element | null {
  const buyer = useBuyer(said);
  const all = houses();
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
