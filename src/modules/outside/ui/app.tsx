import { useEffect, useRef } from 'react';
import { os, setMode } from '@/os/api';
import { useSize } from '@/ui/gestures';
import { outside } from '../engine/state';
import { Explore } from './explore';
import { Travel } from './journey/travel';
import { Plans } from './plans';
import { SceneView } from './scene';
import { Travelling } from './travelling';
import type { SurfaceProps } from '@/contracts/module';

/** The world outside the phone. On a computer it opens over the whole window: one steps out, one does not look at it. */
export default function OutsideApp({ path, surface, navigate, back }: SurfaceProps): React.JSX.Element {
  const root = useRef<HTMLDivElement>(null);
  const { width } = useSize(root);
  const wide = width >= 768;
  const scene = outside.use((s) => s.scene);
  const trip = outside.use((s) => s.trip);
  useEffect(() => {
    if (
      surface === 'app' &&
      os.get().mode === 'phone' &&
      window.innerWidth >= 1000 &&
      !location.pathname.startsWith('/bench')
    )
      setMode('full');
  }, [surface]);
  const url = new URL(path, 'http://outside');
  const tab = url.searchParams.get('tab');

  return (
    <div ref={root} className='relative size-full overflow-hidden font-google'>
      {width > 0 &&
        // A meeting that is over does not stand in the way of the ticket home.
        (scene && (scene.status !== 'over' || !url.pathname.startsWith('/travel')) ? (
          <SceneView key={scene.id} scene={scene} wide={wide} />
        ) : url.pathname === '/plans' ? (
          <Plans
            tab={tab === 'past' || tab === 'trips' ? tab : 'upcoming'}
            onTab={(next) => navigate(`/plans?tab=${next}`, { replace: true })}
            onOpen={(id) => navigate(`/visit/${id}`)}
            onBack={back}
          />
        ) : url.pathname.startsWith('/travel') ? (
          <Travel url={url} navigate={navigate} back={back} />
        ) : trip && url.pathname === '/' ? (
          <Travelling key={trip.id} trip={trip} wide={wide} />
        ) : (
          <Explore path={path} wide={wide} navigate={navigate} back={back} />
        ))}
    </div>
  );
}
