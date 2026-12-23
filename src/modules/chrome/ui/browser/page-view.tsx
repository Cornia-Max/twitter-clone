import { createElement, useCallback, useEffect, useMemo, useRef } from 'react';
import cn from 'clsx';
import { clock } from '@/kernel/clock';
import { tryService } from '@/kernel/services';
import { openUrl, os, toast } from '@/os/api';
import { SiteSurface } from '@/os/surface';
import { useSize } from '@/ui/gestures';
import { LivePage } from '@/ui/live-page';
import { useHeld } from '@/world/levers';
import { internalPage, NEW_TAB, searchUrl } from '../../engine/address';
import { arrived, currentEntry, move, tabTitle } from '../../engine/browser';
import { RealPressArticle } from '../press/real-article';
import { open, save, saveInstead } from './actions';
import { BlockedPage, ErrorPage, ParkedPage } from './error-page';

import { PrivacyPage } from './privacy-page';
import { FrontBanner } from './front-banner';
import { findIn } from './find-in-page';
import { InternalPages } from './internal-pages';
import { offerCommands, patchPage, reload, usePage } from './page-state';
import { Reader } from './reader';
import { useDestination } from './resolution';
import { DangerPage, passed } from './danger-page';
import { AppGone, HeldLine, useHeldPage } from './held-page';
import type { LivePageHandle } from '@/ui/live-page';
import type { PageMessage } from '@/contracts/mirror';
import type { Tab } from '../../engine/browser';

/** Not the site's fault: Chrome's own words for it. */
const BROKEN: Record<string, string | undefined> = {
  offline: 'ERR_INTERNET_DISCONNECTED',
  dns: 'DNS_PROBE_FINISHED_NXDOMAIN',
  tls: 'ERR_SSL_PROTOCOL_ERROR',
  unreachable: 'ERR_EMPTY_RESPONSE'
};

/**
 * One open tab. Stays mounted while the player looks at another, so pages keep their place. In a window of another
 * width than the site expects ("Desktop site", zoom) the page is laid out in that width and scaled.
 */
export function PageView({
  tab,
  active,
  wide
}: {
  tab: Tab;
  active: boolean;
  wide: boolean;
}): React.JSX.Element {
  const box = useRef<HTMLDivElement>(null);
  const { width, height } = useSize(box);
  const { url } = currentEntry(tab);
  const zoom = (tab.zoom ?? 100) / 100;
  const layout = tab.desktop && !wide ? 1100 : tab.desktop && wide ? 412 : width / zoom;
  const scale = tab.desktop && wide ? 1 : width && layout ? width / layout : 1;
  const plain = internalPage(url) !== null || scale === 1;
  return (
    <div
      ref={box}
      inert={!active}
      data-tab={tab.id}
      className={cn('absolute inset-0 overflow-hidden bg-white dark:bg-[#1f1f1f]', !active && 'invisible')}
    >
      <div
        className={cn('@container origin-top-left', tab.desktop && wide && 'mx-auto')}
        style={
          tab.desktop && wide
            ? { width: 412, height: '100%' }
            : plain
              ? { width: '100%', height: '100%' }
              : { width: layout, height: height / scale, transform: `scale(${scale})` }
        }
      >
        {internalPage(url) ? <InternalPages tab={tab} wide={wide} /> : <WebPage tab={tab} url={url} />}
      </div>
    </div>
  );
}

function WebPage({ tab, url }: { tab: Tab; url: string }): React.JSX.Element {
  const { theme } = os.use((s) => ({ theme: s.theme }));
  const page = usePage(tab.id);
  const { turn, reader, translateTo, blocked } = page;
  const found = useDestination(url, turn);
  const root = useRef<HTMLDivElement>(null);
  const frame = useRef<LivePageHandle>(null);
  const { kind } = found;
  const { id } = tab;

  const title = useCallback(
    (text: string, icon?: string) => arrived(id, { url, title: text.trim() || new URL(url).hostname, icon }),
    [id, url]
  );

  // A new address starts from nothing, whatever the page before had going on.
  useEffect(() => {
    patchPage(id, {
      kind,
      blocked: undefined,
      find: undefined,
      loading: kind === 'external' || kind === 'deployment' || kind === 'site'
    });
  }, [id, url, kind, turn]);

  // Built-in sites are here at once; their bar only runs until they have painted and said what they are called.
  const siteTitle = found.kind === 'site' ? found.site.title : undefined;
  useEffect(() => {
    if (kind !== 'site' && kind !== 'customer' && kind !== 'press' && kind !== 'parked') return;
    const read = (): void => {
      const own = root.current?.querySelector('[data-page-title]')?.getAttribute('data-page-title');
      const heading = own ? '' : root.current?.querySelector('h1')?.textContent?.trim();
      const name = siteTitle ?? new URL(url).hostname;
      title(own ?? (heading && heading.length < 90 && heading !== name ? `${heading} - ${name}` : name));
    };
    const done = setTimeout(() => patchPage(id, { loading: false }), 350);
    const reads = [500, 1500, 4000].map((ms) => setTimeout(read, ms));
    // A screenshot does not wait for the clock (world/hands/eyes).
    window.addEventListener('pagesettled', read);
    return () => {
      [done, ...reads].forEach(clearTimeout);
      window.removeEventListener('pagesettled', read);
    };
  }, [id, kind, url, turn, siteTitle, title]);

  useEffect(
    () =>
      offerCommands(id, {
        find: (text, backwards) => {
          if (kind === 'external' && !reader)
            return frame.current?.send({ type: 'mirror:find', text, backwards });
          if (root.current) patchPage(id, { find: findIn(root.current, text, backwards) });
        }
      }),
    [id, kind, reader]
  );

  const receive = (message: PageMessage): void => {
    switch (message.type) {
      case 'mirror:loaded':
        if (message.error === 'download') {
          patchPage(id, { loading: false });
          return saveInstead(id, url);
        }
        patchPage(id, { loading: false, blocked: message.error });
        title(message.title || new URL(url).hostname, message.icon);
        break;
      case 'mirror:blocked':
        if (message.reason === 'download' && message.url) return void save(message.url);
        // The page itself is fine: only what was typed goes nowhere.
        if (message.reason === 'sign-in' || message.reason === 'post-form')
          return toast(
            message.reason === 'sign-in'
              ? 'This is a read-only copy of a real site. Nobody can sign in here, so never type a real password.'
              : 'This is a read-only copy of a real site. Nothing was sent.'
          );
        patchPage(id, { loading: false, blocked: message.reason });
        break;
      case 'mirror:navigate':
        open(id, message.url, { newTab: message.newTab });
        break;
      case 'mirror:found':
        patchPage(id, { find: { text: message.text, count: message.count, at: 0 } });
    }
  };

  const held = useHeldPage(url);
  const danger = useHeld('safe_browsing', URL.parse(url)?.hostname ?? '');
  const content = useMemo(() => {
    const { host, pathname, search, hash } = new URL(url);
    const navigate = (to: string, options?: { replace?: boolean }): void => {
      const target = new URL(to, url).href;
      if (new URL(target).host !== host && !options?.replace) open(id, target);
      else open(id, target, options);
    };
    if (found.kind === 'site')
      return (
        <FrontBanner url={url} onNavigate={(to) => open(id, to)}>
          <SiteSurface
            key={turn}
            site={found.site}
            host={host}
            path={pathname + search + hash}
            navigate={navigate}
            back={() => void (move(id, -1) || navigate('/', { replace: true }))}
          />
        </FrontBanner>
      );
    if (found.kind === 'customer') {
      const area = tryService('customerArea');
      if (!area) return null;
      return createElement(area.view, {
        key: turn,
        url,
        onTitle: (text) => {
          patchPage(id, { loading: false });
          title(text);
        },
        onNavigate: (to) => open(id, to)
      });
    }
    if (found.kind === 'deployment') {
      const Deployment = tryService('deploymentView');
      if (!Deployment) return null;
      return createElement(Deployment, {
        key: turn,
        projectId: found.projectId,
        url,
        onNavigate: (to, options) => open(id, new URL(to, url).href, options),
        onTitle: (text) => {
          patchPage(id, { loading: false });
          title(text);
        },
        onGo: (delta) => void move(id, delta)
      });
    }
    return null;
  }, [found, id, url, turn, title]);

  if (held.code && kind !== 'offline')
    return <ErrorPage code={held.code} host={new URL(url).hostname} onReload={() => reload(id)} />;
  if (held.app && kind !== 'offline') return <AppGone hold={held.app} />;
  if (danger && kind !== 'nxdomain' && !passed(danger.id))
    return (
      <DangerPage
        hold={danger}
        host={new URL(url).hostname}
        onGoOn={() => reload(id)}
        onBack={() => void (move(id, -1) || open(id, NEW_TAB, { replace: true }))}
      />
    );
  if (kind === 'offline' && found.reason.startsWith('NET::ERR_CERT'))
    return (
      <PrivacyPage
        code={found.reason}
        host={found.host}
        onReload={() => reload(id)}
        onBack={() => void (move(id, -1) || open(id, NEW_TAB, { replace: true }))}
      />
    );
  if (kind === 'offline')
    return <ErrorPage code={found.reason} host={found.host} onReload={() => reload(id)} />;
  if (kind === 'nxdomain')
    return <ErrorPage code='DNS_PROBE_FINISHED_NXDOMAIN' host={found.host} onReload={() => reload(id)} />;
  const parked =
    kind === 'parked'
      ? tryService('web')
          ?.domains()
          .find(({ name }) => name === found.domain)
      : undefined;
  const shown = (
    <div ref={root} className='relative h-full'>
      {content}
      {kind === 'press' && <RealPressArticle url={url} onOpen={(to) => open(id, to)} />}
      {kind === 'parked' && (
        <ParkedPage
          domain={found.domain}
          registrar={parked?.registrar ?? 'Namecheap'}
          expired={!!parked && parked.expiresAt < clock.now()}
          onOpen={() =>
            openUrl(
              /vercel/i.test(parked?.registrar ?? '')
                ? 'https://vercel.com/'
                : `https://ap.www.namecheap.com/Domains/DomainControlPanel/${found.domain}/domain`
            )
          }
        />
      )}
      {kind === 'external' &&
        (reader ? (
          <Reader
            tabId={id}
            url={url}
            dark={theme === 'dark'}
            translateTo={translateTo}
            onTitle={(text) => {
              patchPage(id, { loading: false });
              title(text);
            }}
            onOriginal={() => patchPage(id, { translateTo: undefined })}
            onClose={() => patchPage(id, { reader: false, translateTo: undefined })}
          />
        ) : blocked && BROKEN[blocked] ? (
          <ErrorPage code={BROKEN[blocked]} host={new URL(url).hostname} onReload={() => reload(id)} />
        ) : blocked ? (
          <BlockedPage
            host={new URL(url).hostname}
            reason={blocked}
            onRetry={() => reload(id)}
            onReader={() => patchPage(id, { reader: true })}
            onSearch={() => open(id, searchUrl(tabTitle(tab)))}
          />
        ) : (
          <LivePage key={turn} ref={frame} url={url} theme={theme} onMessage={receive} className='h-full' />
        ))}
    </div>
  );
  return (
    <div className='flex h-full flex-col'>
      {held.line && <HeldLine key={held.line.id} hold={held.line} />}
      <div className='min-h-0 flex-1'>{shown}</div>
    </div>
  );
}
