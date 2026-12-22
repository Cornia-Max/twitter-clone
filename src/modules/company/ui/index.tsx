import { useEffect } from 'react';
import { companies } from '@/world/company';
import { desk } from '../engine/state';
import { Ceremony } from './ceremony';
import { Create } from './create';
import { Home } from './home';
import { useFaces } from './look';
import type { SurfaceProps } from '@/contracts/module';

export default function CompanyApp({ path, navigate, back }: SurfaceProps): React.JSX.Element {
  useFaces();
  const [where, id] = path.split('?')[0].split('/').filter(Boolean);
  const { items, currentId } = companies.use((s) => ({ items: s.items, currentId: s.currentId }));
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
  if (where === 'new' || !shown)
    return (
      <Create
        onFiled={() => navigate('/', { replace: true })}
        onBack={where === 'new' && all.length ? back : undefined}
      />
    );
  return <Home key={shown.id} company={shown} navigate={navigate} />;
}
