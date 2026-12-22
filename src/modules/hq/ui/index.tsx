import { useMemo } from 'react';
import { MINUTE, useNow } from '@/kernel/clock';
import { companies } from '@/world/company';
import { holdings } from '@/world/holdings';
import { Shell } from './shell';
import { ChooseFirm, Closed, NoAccess, SignIn } from './sign-in';
import { firmByKey, hq, runs } from '../engine/state';
import type { SurfaceProps } from '@/contracts/module';

/** Consoles of all companies the player runs: as an app with a list of them, on the web one host for each. */
export default function Admin({ path, host, surface, navigate, back }: SurfaceProps): React.JSX.Element {
  const firms = hq.use((s) => s.firms);
  // Control can end while a console is open.
  holdings.use((s) => s.items);
  companies.use((s) => s.items);
  const now = useNow(MINUTE);
  const parts = useMemo(() => path.split('?')[0].split('/').filter(Boolean).map(decodeURIComponent), [path]);
  const inApp = surface === 'app';
  const key = inApp ? parts[0] : host.replace(/^admin\./, '');
  const firm = key ? firmByKey(key) : undefined;
  const base = inApp ? `/${key ?? ''}` : '';

  if (inApp && !firm)
    return <ChooseFirm firms={Object.values(firms)} onOpen={(k) => navigate(`/${encodeURIComponent(k)}`)} />;
  if (!firm) return <NoAccess host={host} />;
  if (!runs(firm.id)) return <Closed firm={firm} onLeave={inApp ? () => navigate('/') : undefined} />;
  if (firm.domain && (firm.signedInUntil ?? 0) < now) return <SignIn key={firm.id} firm={firm} />;
  return (
    <Shell
      firm={firm}
      parts={inApp ? parts.slice(1) : parts}
      go={(to, options) => navigate(`${base}${to === '/' && base ? '' : to}` || '/', options)}
      back={back}
      onSwitch={inApp ? (id) => navigate(id ? `/${encodeURIComponent(id)}` : '/') : undefined}
    />
  );
}
