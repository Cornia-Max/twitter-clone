import { Component, createContext, Suspense, useContext, useState } from 'react';
import { createPortal } from 'react-dom';
import cn from 'clsx';
import { BrandLogo } from '@/ui/brand-logo';
import { backApp, getApp, navigateApp, os } from './api';
import type { ErrorInfo, ReactNode } from 'react';
import type { SiteManifest, SurfaceComponent, SurfaceProps } from '@/contracts/module';

const OverlayRoot = createContext<HTMLElement | null>(null);

/**
 * Renders above everything inside the current app window (menus, dialogs, sheets, full-screen media). Always use this
 * instead of `position: fixed` or a portal to <body>: both would escape the phone.
 */
export function Overlay({ children }: { children: ReactNode }): React.JSX.Element | null {
  const root = useContext(OverlayRoot);
  return root ? (createPortal(children, root) as unknown as React.JSX.Element) : null;
}

/** Gives <Overlay> somewhere to render: menus and dialogs opened inside `children` land above them. */
export function OverlayHost({ children }: { children: ReactNode }): React.JSX.Element {
  const [root, setRoot] = useState<HTMLElement | null>(null);
  return (
    <>
      <OverlayRoot.Provider value={root}>{children}</OverlayRoot.Provider>
      <div
        ref={setRoot}
        data-overlay-root
        className='pointer-events-none absolute inset-0 z-50 *:pointer-events-auto'
      />
    </>
  );
}

class Boundary extends Component<{ name: string; children: ReactNode }, { error: Error | null }> {
  state = { error: null as Error | null };
  static getDerivedStateFromError(error: Error): { error: Error } {
    return { error };
  }
  componentDidCatch(error: Error, info: ErrorInfo): void {
    console.error(`[app] ${this.props.name} crashed`, error, info.componentStack);
  }
  render(): ReactNode {
    if (!this.state.error) return this.props.children;
    return (
      <div className='flex h-full flex-col items-center justify-center gap-3 bg-white p-8 text-center font-google text-neutral-800 dark:bg-neutral-950 dark:text-neutral-200'>
        <p className='text-lg font-medium'>{this.props.name} keeps stopping</p>
        <p className='max-w-xs text-sm opacity-60'>{this.state.error.message}</p>
        <button
          className='rounded-full bg-blue-600 px-5 py-2 text-sm font-medium text-white'
          onClick={() => this.setState({ error: null })}
        >
          Open app again
        </button>
      </div>
    );
  }
}

interface FrameProps {
  name: string;
  brand?: string;
  component: SurfaceComponent;
  surface: SurfaceProps['surface'];
  path: string;
  host: string;
  navigate: SurfaceProps['navigate'];
  back: SurfaceProps['back'];
}

/**
 * An app window: size container, theme, <Overlay> root, crash guard and splash. Also hosts system screens that are not
 * apps, such as the first-run setup.
 */
export function HostedSurface({
  name,
  brand,
  children
}: {
  name: string;
  brand?: string;
  children: ReactNode;
}): React.JSX.Element {
  const theme = os.use((s) => s.theme);
  return (
    <div
      className={cn('@container relative isolate h-full w-full overflow-hidden', theme)}
      data-surface={name}
    >
      <OverlayHost>
        <Boundary name={name}>
          <Suspense
            fallback={
              <div className='grid h-full place-items-center bg-white dark:bg-neutral-950'>
                {brand && <BrandLogo brand={brand} size={72} variant='tile' className='rounded-full!' />}
              </div>
            }
          >
            {children}
          </Suspense>
        </Boundary>
      </OverlayHost>
    </div>
  );
}

const SurfaceFrame = ({ name, brand, component: Content, ...props }: FrameProps): React.JSX.Element => (
  <HostedSurface name={name} brand={brand}>
    <Content {...props} />
  </HostedSurface>
);

/** An installed app, driven by its back stack in the `os` slice. */
export function AppSurface({ appId }: { appId: string }): React.JSX.Element | null {
  const app = getApp(appId);
  const path = os.use((s) => s.tasks.find((t) => t.appId === appId)?.stack.at(-1)) ?? app?.home ?? '/';
  if (!app) return null;
  return (
    <SurfaceFrame
      key={appId}
      name={app.name}
      brand={app.brand}
      component={app.component}
      surface='app'
      path={path}
      host=''
      navigate={(to, options) => navigateApp(appId, to, options)}
      back={() => backApp(appId)}
    />
  );
}

/** The same kind of screen as a web page. The browser owns the address, so navigation is passed in. */
export function SiteSurface({
  site,
  ...props
}: {
  site: SiteManifest;
  host: string;
  path: string;
  navigate: SurfaceProps['navigate'];
  back: SurfaceProps['back'];
}): React.JSX.Element {
  return (
    <SurfaceFrame
      key={site.hosts[0]}
      name={site.title}
      brand={site.brand}
      component={site.component}
      surface='web'
      {...props}
    />
  );
}
