import { useEffect } from 'react';
import { companies } from '@/world/company';
import { organisationOf } from '@/world/papers';
import { useSeats } from '@/world/seats';
import { desk } from '../engine/state';
import { Autopilot } from './autopilot';
import { Ceremony } from './ceremony';
import { Create } from './create';
import { Home } from './home';
import { Legal } from './legal';
import { useFaces } from './look';
import { Offer, Run } from './run';
import { SeatHome } from './run/seat-home';
import type { SurfaceProps } from '@/contracts/module';

export default function CompanyApp({ path, navigate, back }: SurfaceProps): React.JSX.Element {
  useFaces();
  const [where, id, page] = path.split('?')[0].split('/').filter(Boolean);
  const { items, currentId } = companies.use((s) => ({ items: s.items, currentId: s.currentId }));
  const seats = useSeats().filter(({ endedAt }) => endedAt !== 0);
  const seat =
    where === 'seat' ? seats.find(({ companyId }) => companyId === decodeURIComponent(id ?? '')) : undefined;
  const { open } = desk.use((s) => ({ open: s.open }));
  const filing = open ? items[open] : undefined;
  const all = Object.values(items);
  // A company of the same world that somebody files elsewhere is not shown here before it exists.
  const shown =
    (where === 'c' && id && items[id]) ||
    (currentId && items[currentId]?.status !== 'dissolved' && items[currentId]) ||
    all.find(({ status }) => status !== 'dissolved') ||
    undefined;

  useEffect(() => {
    if (open && !items[open]) desk.set((s) => void (s.open = null));
  }, [open, items]);

  if (filing && where !== 'new')
    return (
      <Ceremony
        company={filing}
        onDone={() => {
          desk.set((s) => void (s.open = null));
          navigate(`/c/${filing.id}`, { replace: true });
        }}
        onAgain={() => {
          desk.set((s) => void (s.open = null));
          navigate('/new', { replace: true });
        }}
      />
    );
  if (where === 'autopilot' && id) {
    const companyId = decodeURIComponent(id);
    const one = items[companyId] ?? seats.find((s) => s.companyId === companyId && s.status === 'active');
    if (one && one.status !== 'dissolved')
      return (
        <Autopilot
          key={companyId}
          companyId={companyId}
          name={one.name}
          ask={new URLSearchParams(path.split('?')[1]).get('ask')}
          back={() =>
            window.history.length > 1
              ? back()
              : navigate(items[companyId] ? `/c/${companyId}` : `/seat/${id}`)
          }
        />
      );
  }
  // The papers of a company they run without having founded it: a chair, or one they bought.
  const run = where === 'org' && page === 'legal' ? organisationOf(decodeURIComponent(id ?? '')) : undefined;
  if (run)
    return (
      <Legal
        key={run.id}
        company={run}
        wish={new URLSearchParams(path.split('?')[1]).get('need') ?? ''}
        back={() => (window.history.length > 1 ? back() : navigate(`/seat/${encodeURIComponent(run.id)}`))}
        home={() => navigate(`/seat/${encodeURIComponent(run.id)}`)}
      />
    );
  if (seat) return <SeatHome key={seat.companyId} seat={seat} go={navigate} />;
  if (where === 'run')
    return id ? (
      <Offer key={id} id={decodeURIComponent(id)} go={navigate} back={back} />
    ) : (
      <Run go={navigate} back={back} />
    );
  // Whoever has a chair and nothing of their own is at home in the chair.
  const chair = seats.find(({ status }) => status === 'active') ?? seats[0];
  if (where !== 'new' && where !== 'c' && !shown && chair)
    return <SeatHome key={chair.companyId} seat={chair} go={navigate} />;
  if (where === 'new' || !shown)
    return (
      <Create
        onRun={() => navigate('/run')}
        onFiled={(companyId) => navigate(`/c/${companyId}`, { replace: true })}
        onBack={where === 'new' && all.length ? back : undefined}
      />
    );
  if (page === 'legal' || where === 'legal')
    return (
      <Legal
        key={shown.id}
        company={shown}
        wish={new URLSearchParams(path.split('?')[1]).get('need') ?? ''}
        back={() => (window.history.length > 1 ? back() : navigate(`/c/${shown.id}`))}
        home={() => navigate(`/c/${shown.id}`)}
      />
    );
  return <Home key={shown.id} company={shown} navigate={navigate} />;
}
