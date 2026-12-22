import { timeAgo } from '@/ui/format';
import { arena, ownTable } from '../../engine/arena';
import { modelById } from '../../engine/race/state';
import { Button, ModelName } from './kit';

/** What the player has voted, and how the models do in it. */
export function VotesPage({ go }: { go: (to: string) => void }): React.JSX.Element {
  const { matches } = arena.use((s) => ({ matches: s.matches }));
  const voted = Object.values(matches)
    .filter((match) => match.vote)
    .sort((a, b) => (b.votedAt ?? 0) - (a.votedAt ?? 0));
  const table = ownTable(voted);
  return (
    <div className='thin-scrollbar min-h-0 flex-1 overflow-y-auto px-4'>
      <div className='mx-auto max-w-[860px] py-8'>
        <h1 className='mb-6 text-2xl font-semibold tracking-[-0.01em]'>My Votes</h1>
        {!voted.length ? (
          <div className='grid justify-items-center gap-4 rounded-2xl border border-(--line) p-10 text-center'>
            <p className='text-(--soft)'>
              You have not voted yet. Ask two anonymous models the same thing and choose the better answer.
            </p>
            <Button look='full' onClick={() => go('/')}>
              Start a battle
            </Button>
          </div>
        ) : (
          <>
            {table.length > 0 && (
              <table className='mb-8 w-full text-left'>
                <thead className='text-[13px] text-(--soft)'>
                  <tr className='border-b border-(--line)'>
                    <th className='py-2 font-medium'>Model</th>
                    <th className='w-16 text-right font-medium'>Won</th>
                    <th className='w-16 text-right font-medium'>Tied</th>
                    <th className='w-16 text-right font-medium'>Lost</th>
                  </tr>
                </thead>
                <tbody>
                  {table.slice(0, 20).map(({ model, wins, ties, losses }) => (
                    <tr key={model.id} className='border-b border-(--line) tabular-nums'>
                      <td className='max-w-0 py-2.5 pr-2'>
                        <ModelName model={model} />
                      </td>
                      <td className='text-right'>{wins}</td>
                      <td className='text-right'>{ties}</td>
                      <td className='text-right'>{losses}</td>
                    </tr>
                  ))}
                </tbody>
              </table>
            )}
            <ul className='divide-y divide-(--line)'>
              {voted.map((match) => (
                <li key={match.id}>
                  <button
                    type='button'
                    onClick={() => go(`/c/${match.id}`)}
                    className='w-full cursor-pointer py-3 text-left hover:opacity-75'
                  >
                    <span className='flex gap-4'>
                      <span className='min-w-0 flex-1 truncate font-medium'>{match.rounds[0].prompt}</span>
                      <span className='shrink-0 text-[13px] text-(--soft)'>
                        {timeAgo(match.votedAt ?? match.at, { style: 'long' })}
                      </span>
                    </span>
                    <span className='mt-0.5 block truncate text-[13px] text-(--soft)'>
                      {match.models.map((entry) => modelById(entry)?.name ?? 'Retired model').join(' vs ')} ·{' '}
                      {
                        { left: 'left won', right: 'right won', tie: 'tie', bad: 'both bad' }[
                          match.vote ?? 'tie'
                        ]
                      }
                    </span>
                  </button>
                </li>
              ))}
            </ul>
          </>
        )}
      </div>
    </div>
  );
}
