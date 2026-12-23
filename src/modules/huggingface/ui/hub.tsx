import { useEffect, useMemo, useRef } from 'react';
import { tryService } from '@/kernel/services';
import { openUrl } from '@/os/api';
import { orgNamed, useMe } from '../engine/me';
import { NavContext } from './kit';
import { Footer, Header, NotFound, SmallFooter } from './frame';
import { Browse } from './browse';
import { Collections, CollectionPage } from './collections';
import { Home, Landing } from './home';
import { Live } from './live';
import { ArticlePage, hasArticle } from './org';
import { PaperPage, Papers } from './papers';
import { Profile } from './profile';
import { Spaces } from './spaces';
import { Confirmed, Join, Login } from './account/auth';
import { OrgMembers } from './account/members';
import { RealMembers } from './org';
import { NewOrg, NewRepo } from './account/new';
import { Inbox, Pro, Settings } from './account/settings';
import { Endpoints } from './endpoints/index';
import { RepoPage } from './repo/page';
import type { ReactNode } from 'react';
import type { SurfaceProps } from '@/contracts/module';
import type { RepoType } from '@/contracts/hub';

/** First words of addresses that are not somebody's name. All of these are read from the real site. */
const PAGES = new Set(
  'docs blog pricing tasks learn enterprise storage chat containers kernels hardware changelog brand terms-of-service privacy support inference posts organizations code-of-conduct content-guidelines security search playground gradio discord contact terms-of-use content-policy front api buckets reports autotrain languages metrics compare'.split(
    ' '
  )
);

interface Screen {
  node: ReactNode;
  /** Fills the window instead of scrolling with the page. */
  full?: boolean;
  /** Nothing but the content, as when a browser opens a text file. */
  bare?: boolean;
  small?: boolean;
}

function route(pathname: string, query: URLSearchParams, signedIn: boolean): Screen {
  const parts = pathname.split('/').filter(Boolean).map(decodeURIComponent);
  const [first, second, third] = parts;
  const live: Screen = {
    full: true,
    node: <Live url={`https://huggingface.co${pathname}${String(query) ? `?${query}` : ''}`} />
  };
  const repo = (type: RepoType, id: string, rest: string[]): Screen => ({
    node: <RepoPage key={`${type}:${id}`} type={type} id={id} rest={rest} />,
    small: true,
    bare: rest[0] === 'raw'
  });
  switch (first) {
    case undefined:
      return { node: signedIn ? <Home /> : <Landing /> };
    case 'models':
      return { node: <Browse key='models' kind='models' />, small: true };
    case 'datasets':
      if (!second) return { node: <Browse key='datasets' kind='datasets' />, small: true };
      return third ? repo('dataset', `${second}/${third}`, parts.slice(3)) : repo('dataset', second, []);
    case 'spaces':
      if (!second) return { node: <Spaces />, small: true };
      if (second === 'launch') return live;
      return third ? repo('space', `${second}/${third}`, parts.slice(3)) : { node: <NotFound /> };
    case 'papers':
      if (second === 'date') return { node: <Papers date={third} />, small: true };
      if (second === 'trending') return live;
      return { node: second ? <PaperPage id={second} /> : <Papers />, small: true };
    case 'collections':
      return {
        node: second && third ? <CollectionPage slug={`${second}/${third}`} /> : <Collections />,
        small: true
      };
    case 'customer': {
      const area = tryService('customerArea');
      const url = `https://huggingface.co${pathname}`;
      if (area?.at(url))
        return {
          full: true,
          bare: true,
          node: <area.view url={url} onTitle={() => undefined} onNavigate={openUrl} />
        };
      break;
    }
    case 'join':
      return second ? live : { node: <Join /> };
    case 'login':
      return { node: <Login /> };
    case 'email_confirmation':
      return { node: <Confirmed token={second ?? ''} /> };
    case 'new':
      return { node: <NewRepo key='model' type='model' /> };
    case 'new-dataset':
      return { node: <NewRepo key='dataset' type='dataset' /> };
    case 'new-space':
      return { node: <NewRepo key='space' type='space' /> };
    case 'settings':
      return { node: <Settings tab={second ?? 'profile'} rest={parts.slice(2)} /> };
    case 'notifications':
      return { node: <Inbox /> };
    case 'pro':
    case 'subscribe':
      return { node: <Pro /> };
    case 'organizations':
      if (second === 'new') return { node: <NewOrg /> };
      if (second && third === 'members')
        return {
          node: orgNamed(second) ? (
            <OrgMembers key={second} name={second} />
          ) : (
            <RealMembers key={second} name={second} />
          )
        };
      return second && third !== 'activity' ? { node: <Profile key={second} name={second} /> } : live;
  }
  if (first === 'blog' && second && third && hasArticle(second, third))
    return { node: <ArticlePage key={third} owner={second} slug={third} />, small: true };
  if (PAGES.has(first)) return live;
  if (
    !second ||
    ['models', 'datasets', 'spaces', 'collections', 'papers', 'activity', 'followers'].includes(second)
  )
    return { node: <Profile key={first} name={first} section={second} /> };
  return repo('model', `${first}/${second}`, parts.slice(2));
}

export default function Hub({ path, host, surface, navigate, back }: SurfaceProps): React.JSX.Element {
  const account = useMe();
  const scroller = useRef<HTMLDivElement>(null);
  const [address, hash = ''] = path.split('#');
  const at = address.indexOf('?');
  const pathname = (at < 0 ? address : address.slice(0, at)).replace(/(.)\/+$/, '$1') || '/';
  const search = at < 0 ? '' : address.slice(at + 1);
  const nav = useMemo(
    () => ({ pathname, query: new URLSearchParams(search), navigate, back, host, surface }),
    [pathname, search, navigate, back, host, surface]
  );
  const endpoints = host === 'endpoints.huggingface.co';
  const screen: Screen = endpoints
    ? { node: <Endpoints />, bare: true }
    : route(pathname, nav.query, !!account);

  useEffect(() => {
    if (hash) return;
    scroller.current?.scrollTo(0, 0);
  }, [pathname, search, hash]);

  return (
    <NavContext value={nav}>
      <div
        ref={scroller}
        className='@container flex h-full flex-col overflow-x-hidden overflow-y-auto bg-white font-source text-base leading-normal text-black dark:bg-[#0b0f19] dark:text-gray-300 dark:[color-scheme:dark]'
      >
        {!screen.bare && <Header />}
        {screen.full ? (
          <div className='min-h-0 flex-1'>{screen.node}</div>
        ) : (
          <div className='flex flex-1 shrink-0 flex-col'>{screen.node}</div>
        )}
        {!screen.full && !screen.bare && (screen.small ? <SmallFooter /> : <Footer />)}
      </div>
    </NavContext>
  );
}
