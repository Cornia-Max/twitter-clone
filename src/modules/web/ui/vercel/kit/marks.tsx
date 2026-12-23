import { useEffect, useState } from 'react';
import cn from 'clsx';
import { Globe } from 'lucide-react';
import { hash } from '@/kernel/rng';
import { vfs } from '@/kernel/vfs';
import { BrandLogo } from '@/ui/brand-logo';
import { useMediaUrl } from '@/ui/media-url';
import type { Deployment, HostingProject } from '@/contracts/web';

export const Triangle = ({
  size = 20,
  className
}: {
  size?: number;
  className?: string;
}): React.JSX.Element => (
  <svg
    width={size}
    height={size * 0.867}
    viewBox='0 0 75 65'
    fill='currentColor'
    aria-hidden
    className={className}
  >
    <path d='M37.59.25l36.95 64H.64l36.95-64z' />
  </svg>
);

export const V0Mark = ({
  size = 24,
  className
}: {
  size?: number;
  className?: string;
}): React.JSX.Element => (
  <svg
    width={size}
    height={size / 2}
    viewBox='0 6 24 12'
    fill='currentColor'
    aria-hidden
    className={className}
  >
    <path d='M14.066 6.028v2.22h5.729q.075-.001.148.005l-5.853 5.752a2 2 0 0 1-.024-.309V8.247h-2.353v5.45c0 2.322 1.935 4.222 4.258 4.222h5.675v-2.22h-5.675q-.03 0-.059-.003l5.729-5.629q.006.082.006.166v5.465H24v-5.465a4.204 4.204 0 0 0-4.205-4.205zM0 8.245l8.28 9.266c.839.94 2.396.346 2.396-.914V8.245H8.19v5.44l-4.86-5.44Z' />
  </svg>
);

/** The round gradient Vercel gives to teams and people without a picture. */
export function Orb({
  seed,
  src,
  size = 20
}: {
  seed: string;
  src?: string;
  size?: number;
}): React.JSX.Element {
  // Often the photo of the Google or GitHub account behind it, which lies in the phone's storage.
  const url = useMediaUrl(src);
  if (url)
    return (
      <img
        src={url}
        alt=''
        className='shrink-0 rounded-full object-cover'
        style={{ width: size, height: size }}
      />
    );
  const hue = hash(seed) % 360;
  return (
    <span
      aria-hidden
      className='block shrink-0 rounded-full'
      style={{
        width: size,
        height: size,
        background: `linear-gradient(135deg, hsl(${hue} 85% 62%), hsl(${(hue + 65) % 360} 85% 48%))`
      }}
    />
  );
}

/** The marks of the frameworks, from simple-icons (CC0). */
const FRAMEWORK: Record<string, { path: string; scale: number; className: string }> = {
  'Next.js': {
    path: 'M18.665 21.978C16.758 23.255 14.465 24 12 24 5.377 24 0 18.623 0 12S5.377 0 12 0s12 5.377 12 12c0 3.583-1.574 6.801-4.067 9.001L9.219 7.2H7.2v9.596h1.615V9.251l9.85 12.727Zm-3.332-8.533 1.6 2.061V7.2h-1.6v6.245Z',
    scale: 1,
    className: 'text-black dark:bg-black dark:text-white'
  },
  Vite: {
    path: 'M13.056 23.238a.57.57 0 0 1-1.02-.355v-5.202c0-.63-.512-1.143-1.144-1.143H5.148a.57.57 0 0 1-.464-.903l3.777-5.29c.54-.753 0-1.804-.93-1.804H.57a.574.574 0 0 1-.543-.746.6.6 0 0 1 .08-.157L5.008.78a.57.57 0 0 1 .467-.24h14.589a.57.57 0 0 1 .466.903l-3.778 5.29c-.54.755 0 1.806.93 1.806h5.745c.238 0 .424.138.513.322a.56.56 0 0 1-.063.603z',
    scale: 0.6,
    className: 'bg-(--fill) text-[#9135ff]'
  }
};

export function FrameworkIcon({ name, size = 20 }: { name: string; size?: number }): React.JSX.Element {
  const look = FRAMEWORK[name];
  return (
    <span
      aria-hidden
      className={cn(
        'grid shrink-0 place-items-center rounded-full',
        look?.className ?? 'bg-(--fill) text-(--soft)'
      )}
      style={{ width: size, height: size }}
    >
      {look ? (
        <svg viewBox='0 0 24 24' width={size * look.scale} height={size * look.scale} fill='currentColor'>
          <path d={look.path} />
        </svg>
      ) : (
        <Triangle size={size * 0.5} />
      )}
    </span>
  );
}

const ICONS: [string, string][] = [
  ['/favicon.svg', 'image/svg+xml'],
  ['/icon.svg', 'image/svg+xml'],
  ['/favicon.ico', 'image/x-icon'],
  ['/favicon.png', 'image/png'],
  ['/icon.png', 'image/png']
];

const running = (project: HostingProject): Deployment | undefined =>
  project.deployments.find(({ id }) => id === project.productionId) ??
  project.deployments.find(({ readyAt }) => readyAt);

/** The favicon of the running site, or the framework's mark. */
export function ProjectIcon({
  project,
  size = 32
}: {
  project: HostingProject;
  size?: number;
}): React.JSX.Element {
  const volume = running(project)?.volume;
  const [icon, setIcon] = useState<{ volume: string; url: string }>();
  useEffect(() => {
    if (!volume) return;
    let url = '';
    let gone = false;
    void (async () => {
      for (const [path, type] of ICONS) {
        const data = await vfs.read(volume, path).catch(() => null);
        if (!data) continue;
        if (gone) return;
        // Inside <img> an SVG cannot run anything.
        url = URL.createObjectURL(new Blob([data.slice()], { type }));
        setIcon({ volume, url });
        return;
      }
    })();
    return () => {
      gone = true;
      if (url) URL.revokeObjectURL(url);
    };
  }, [volume]);
  if (icon && icon.volume === volume)
    return (
      <span
        className='grid shrink-0 place-items-center overflow-hidden rounded-full bg-(--card) shadow-[0_0_0_1px_var(--edge)]'
        style={{ width: size, height: size }}
      >
        <img src={icon.url} alt='' style={{ width: size * 0.62, height: size * 0.62 }} />
      </span>
    );
  return project.framework === 'auto' ? (
    <span
      className='grid shrink-0 place-items-center rounded-full bg-(--fill) text-(--muted)'
      style={{ width: size, height: size }}
    >
      <Globe size={size * 0.55} />
    </span>
  ) : (
    <FrameworkIcon name={project.framework} size={size} />
  );
}

export const GitHubMark = ({ size = 16 }: { size?: number }): React.JSX.Element => (
  <BrandLogo brand='github' size={size} mono />
);
