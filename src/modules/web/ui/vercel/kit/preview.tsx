import { useEffect, useRef, useState } from 'react';
import cn from 'clsx';
import { DeploymentView } from '../../../engine';
import { ring } from './controls';

const WIDTH = 1280;
const HEIGHT = 800;

/** The site as a visitor sees it, small. It cannot be clicked; the frame around it can. */
export function SitePreview({
  projectId,
  host,
  onOpen,
  className
}: {
  projectId: string;
  host: string;
  onOpen: () => void;
  className?: string;
}): React.JSX.Element {
  const box = useRef<HTMLDivElement>(null);
  const [width, setWidth] = useState(0);
  const [shown, setShown] = useState({ host, url: `https://${host}/` });
  if (shown.host !== host) setShown({ host, url: `https://${host}/` });

  useEffect(() => {
    const watch = new ResizeObserver(([entry]) => setWidth(entry.contentRect.width));
    if (box.current) watch.observe(box.current);
    return () => watch.disconnect();
  }, []);

  return (
    <button
      type='button'
      aria-label={`Open ${host}`}
      onClick={onOpen}
      className={cn(
        ring,
        'block w-full overflow-hidden rounded-lg bg-white shadow-[0_0_0_1px_var(--edge)]',
        className
      )}
    >
      <div
        ref={box}
        className='relative w-full overflow-hidden'
        style={{ aspectRatio: `${WIDTH} / ${HEIGHT}` }}
      >
        {width > 0 && (
          <div
            inert
            className='pointer-events-none absolute top-0 left-0 origin-top-left'
            style={{ width: WIDTH, height: HEIGHT, transform: `scale(${width / WIDTH})` }}
          >
            <DeploymentView
              projectId={projectId}
              url={shown.url}
              onNavigate={(url) => url !== shown.url && setShown({ host, url })}
            />
          </div>
        )}
      </div>
    </button>
  );
}
