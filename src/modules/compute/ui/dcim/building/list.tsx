import { Building2, ExternalLink } from 'lucide-react';
import { MINUTE, useNow } from '@/kernel/clock';
import { openUrl } from '@/os/api';
import { usePlayer } from '@/world/player';
import { SimMark } from '@/ui/sim-mark';
import { dateOnly } from '../../shared/labels';
import { Badge, Button, Cell, Empty, LinkButton, Meter, Panel, Table } from '../kit';
import { kw } from '../logic';
import { local, PROJECT, property, PURSUIT, sizeOf, usd0, useBook } from './use';
import type { Project } from '@/contracts/property';

/** Share of the working days that lie behind a building site. */
export const progressOf = ({ tasks }: Project, at: number): number => {
  const total = tasks.reduce((sum, t) => sum + (t.endAt - t.startAt), 0);
  const done = tasks.reduce(
    (sum, t) => sum + (t.doneAt ? t.endAt - t.startAt : Math.max(0, Math.min(at, t.endAt) - t.startAt)),
    0
  );
  return total ? done / total : 0;
};

/** Buildings the player owns, rents or is after. */
export function PropertyPage({ go }: { go: (to: string) => void }): React.JSX.Element {
  const book = useBook();
  const now = useNow(MINUTE);
  const home = usePlayer()?.home;
  const portal = property()?.portalAt(home?.countryCode ?? 'US');
  const holdings = Object.values(book.holdings).sort((a, b) => b.since - a.since);
  const deals = Object.values(book.pursuits)
    .filter(({ stage }) => stage !== 'done')
    .sort((a, b) => b.startedAt - a.startedAt);
  const search = portal && (
    <Button small tone='primary' onClick={() => openUrl(`https://${portal.host}/`)}>
      <ExternalLink size={13} /> Find a building
    </Button>
  );
  if (!holdings.length && !deals.length)
    return (
      <div className='mx-auto max-w-5xl p-3 @3xl:p-4'>
        <Panel flush>
          <Empty action={search}>
            <Building2 size={28} className='text-[#6e7079]' />
            <h1 className='text-lg font-medium text-white'>No buildings yet</h1>
            <p className='max-w-md'>
              A hall of your own starts with a warehouse or a plot. Buy or rent one, get enough power from the
              utility, and build in it. Offers you write about appear here.
            </p>
          </Empty>
        </Panel>
      </div>
    );
  return (
    <div className='grid grid-cols-1 gap-2 p-2 @3xl:p-3'>
      <Panel title='Buildings' actions={search} flush>
        {holdings.length ? (
          <Table
            head={['Address', 'Held', 'Size', 'Power allowed', 'Building works', 'Costs a month']}
            right={[5]}
          >
            {holdings.map((h) => {
              const project = h.projectId ? book.projects[h.projectId] : undefined;
              return (
                <tr key={h.id} className='hover:bg-white/3'>
                  <Cell>
                    <LinkButton onClick={() => go(`/property/hall/${h.id}`)}>{h.title}</LinkButton>
                    <span className='ml-2 text-xs text-[#8e8f9a]'>{h.listing.place.city}</span>
                  </Cell>
                  <Cell>
                    {h.endedAt ? (
                      <Badge colour='#6e7079'>Until {dateOnly(h.endedAt)}</Badge>
                    ) : h.tenure === 'owned' ? (
                      'Owned'
                    ) : (
                      'Rented'
                    )}
                  </Cell>
                  <Cell>{sizeOf(h.listing)}</Cell>
                  <Cell>{kw(h.grid.contractKw)}</Cell>
                  <Cell>
                    {project ? (
                      <span className='flex min-w-44 items-center gap-2'>
                        <Badge colour={PROJECT[project.stage].colour}>{PROJECT[project.stage].label}</Badge>
                        {project.stage === 'building' && (
                          <Meter share={progressOf(project, now)} label='Progress' warnAt={2} badAt={3} />
                        )}
                      </span>
                    ) : (
                      '-'
                    )}
                  </Cell>
                  <Cell right>
                    {usd0(h.rentCents + h.taxCents + h.insuranceCents + (h.loan?.monthlyCents ?? 0))}
                  </Cell>
                </tr>
              );
            })}
          </Table>
        ) : (
          <Empty>Nothing is yours yet.</Empty>
        )}
      </Panel>
      {deals.length > 0 && (
        <Panel title='Negotiations' flush>
          <Table head={['Address', 'Stage', 'Asking', 'Last figure', 'Size', 'Since']} right={[2, 3]}>
            {deals.map((p) => {
              const one = book.listings[p.listingId];
              if (!one) return null;
              const last = p.offers.at(-1);
              const unit = one.deal === 'lease' ? '/mo' : '';
              return (
                <tr key={p.id} className='hover:bg-white/3'>
                  <Cell>
                    <LinkButton onClick={() => go(`/property/deal/${p.id}`)}>{one.address}</LinkButton>
                    <span className='ml-2 text-xs text-[#8e8f9a]'>{one.place.city}</span>
                  </Cell>
                  <Cell>
                    <Badge colour={PURSUIT[p.stage].colour}>{PURSUIT[p.stage].label}</Badge>
                  </Cell>
                  <Cell right>
                    {local(one.ask, one.currency)}
                    {unit}
                  </Cell>
                  <Cell right>
                    {p.agreed || last ? `${local(p.agreed ?? last?.amount ?? 0, one.currency)}${unit}` : '-'}
                  </Cell>
                  <Cell>{sizeOf(one)}</Cell>
                  <Cell>{dateOnly(p.startedAt)}</Cell>
                </tr>
              );
            })}
          </Table>
        </Panel>
      )}
      <p className='px-1 text-xs text-[#8e8f9a]'>
        <SimMark provenance='simulated' className='mr-1.5' /> Offers on real buildings are invented.
      </p>
    </div>
  );
}
