import { useMemo } from 'react';
import cn from 'clsx';
import { clock } from '@/kernel/clock';
import { openUrl } from '@/os/api';
import { getActor } from '@/world/actors';
import { Avatar } from '@/ui/avatar';
import { shortDate, timeAgo } from '@/ui/format';
import { colleagues, outletOfActor, outletOnHost } from '../../press/outlets';
import { findArticle } from '../../press';
import { press } from '../../press/state';
import { StoryPicture } from '../browser/story-card';
import { Icon } from '../icon';
import { ArticleBody } from './article-body';
import type { SurfaceProps } from '@/contracts/module';
import type { ReactNode } from 'react';
import type { Article } from '../../press/state';
import type { Outlet, OutletId } from '../../press/outlets';
import type { ArticleLook } from './article-body';

const SERIF = "[font-family:'Source_Serif_4_Variable',Georgia,'Times_New_Roman',serif]";

const LOOKS: Record<OutletId, ArticleLook & { page: string; paper: string }> = {
  business: {
    page: SERIF,
    paper: '#fbf4ea',
    colour: '#1f3a34',
    ink: '#1c1b19',
    soft: '#66605a',
    line: '#d9cebf',
    title: 'text-[34px] leading-[1.12] font-semibold tracking-tight @3xl:text-[42px]',
    dek: 'mt-4 text-[20px] leading-[1.4]',
    text: 'text-[18.5px] leading-[1.62]',
    buttons: 'rounded-none'
  },
  tech: {
    page: 'font-sans',
    paper: '#ffffff',
    colour: '#ff5a1f',
    ink: '#111111',
    soft: '#666666',
    line: '#111111',
    title: 'text-[38px] leading-[1] font-black tracking-[-0.03em] @3xl:text-[56px]',
    dek: 'mt-4 text-[19px] leading-[1.4] font-medium',
    text: 'text-[17.5px] leading-[1.6]',
    buttons: 'rounded-none'
  },
  ai: {
    page: 'font-sans',
    paper: '#ffffff',
    colour: '#5b3df5',
    ink: '#242129',
    soft: '#77727f',
    line: '#e6e3ea',
    title: 'text-[32px] leading-[1.15] font-bold tracking-tight',
    dek: 'mt-3 text-[19px] leading-[1.45]',
    text: `${SERIF} text-[19px] leading-[1.6]`,
    buttons: 'rounded-lg'
  },
  local: {
    page: 'font-sans',
    paper: '#ffffff',
    colour: '#0b4f8a',
    ink: '#1d2430',
    soft: '#5c6675',
    line: '#d5dbe3',
    title: `${SERIF} text-[32px] leading-[1.18] font-bold`,
    dek: 'mt-3 text-[18px] leading-[1.45]',
    text: `${SERIF} text-[18px] leading-[1.6]`,
    buttons: 'rounded-md'
  },
  trade: {
    page: 'font-roboto',
    paper: '#f4f5f6',
    colour: '#c8102e',
    ink: '#16191d',
    soft: '#5b626b',
    line: '#cfd4da',
    title: 'text-[28px] leading-[1.15] font-bold @3xl:text-[34px]',
    dek: 'mt-3 text-[17px] leading-[1.45]',
    text: 'text-[16.5px] leading-[1.6]',
    buttons: 'rounded-sm'
  }
};

const pathOf = (url: string): string => new URL(url).pathname;
const slug = (text: string): string => text.toLowerCase().replace(/[^a-z0-9]+/g, '-');

interface PageProps {
  outlet: Outlet;
  articles: Article[];
  go: (path: string) => void;
}

const deskOf = (outlet: Outlet, article: Article): string => {
  const author = getActor(article.authorId ?? '');
  return outlet.desks.find((desk) => author?.occupation?.startsWith(desk)) ?? outlet.desks[0];
};

const Link = ({
  article,
  go,
  className,
  children
}: {
  article: Article;
  go: PageProps['go'];
  className?: string;
  children: ReactNode;
}): React.JSX.Element => (
  <a
    href={article.url}
    className={cn('hover:underline', className)}
    onClick={(event) => {
      event.preventDefault();
      go(pathOf(article.url));
    }}
  >
    {children}
  </a>
);

const Desks = ({
  outlet,
  go,
  className,
  current
}: PageProps & { className: string; current?: string }): React.JSX.Element => (
  <nav aria-label='Sections' className={cn('flex shrink-0 overflow-x-auto', className)}>
    {['Latest', ...outlet.desks, 'About'].map((name) => {
      const path = name === 'Latest' ? '/' : name === 'About' ? '/about' : `/section/${slug(name)}`;
      return (
        <button
          key={name}
          aria-current={current === path ? 'page' : undefined}
          className='shrink-0 whitespace-nowrap aria-[current=page]:underline aria-[current=page]:decoration-2 aria-[current=page]:underline-offset-4'
          onClick={() => go(path)}
        >
          {name}
        </button>
      );
    })}
  </nav>
);

const today = (): string =>
  new Date(clock.now()).toLocaleDateString('en-US', {
    weekday: 'long',
    month: 'long',
    day: 'numeric',
    year: 'numeric'
  });

function Header(props: PageProps & { path: string }): React.JSX.Element {
  const { outlet, go, path } = props;
  const current = path.split('?')[0];
  const home = (): void => go('/');
  switch (outlet.id) {
    case 'business':
      return (
        <header className='mx-auto max-w-[1100px] px-5 pt-4'>
          <p className='flex justify-between border-b border-[#1c1b19] pb-2 text-[12.5px]'>
            <span>{today()}</span>
            <span className='italic'>{outlet.motto}</span>
          </p>
          <button
            className='block w-full py-4 text-center text-[36px] leading-none font-bold tracking-tight @3xl:text-[60px]'
            onClick={home}
          >
            {outlet.name}
          </button>
          <Desks
            {...props}
            current={current}
            className='justify-start gap-6 border-y border-t-[3px] border-double border-[#1c1b19] py-2 text-[15px] @2xl:justify-center'
          />
        </header>
      );
    case 'tech':
      return (
        <header className='bg-[#111] text-white'>
          <div className='mx-auto flex max-w-[900px] flex-wrap items-center gap-x-6 px-5 py-4'>
            <button
              className='text-left text-[26px] leading-none font-black tracking-[-0.04em] uppercase'
              onClick={home}
            >
              Ship it <span className='text-[#ff5a1f]'>anyway</span>
            </button>
            <Desks {...props} current={current} className='gap-5 pt-1 font-mono text-[13px] lowercase' />
          </div>
          <p className='bg-[#ff5a1f] px-[max(20px,calc(50%-430px))] py-1.5 font-mono text-[12.5px] text-[#111]'>
            {outlet.motto}
          </p>
        </header>
      );
    case 'ai':
      return (
        <header className='border-b border-[#e6e3ea] pt-3'>
          <div className='mx-auto flex max-w-[728px] items-center gap-3 px-5 pb-1'>
            <button className='flex items-center gap-3 text-lg font-bold' onClick={home}>
              <svg viewBox='0 0 40 24' width='40' height='24' aria-hidden>
                <path
                  d='M2 3c4 1 5 14 12 14s8 4 24 4'
                  fill='none'
                  stroke='#5b3df5'
                  strokeWidth='3'
                  strokeLinecap='round'
                />
              </svg>
              {outlet.name}
            </button>
            <span className='flex-1' />
            <button
              className='h-9 rounded-lg bg-[#5b3df5] px-4 text-sm font-semibold text-white'
              onClick={() => openUrl(`https://x.com/${outlet.x}`, { preferApp: true })}
            >
              Follow
            </button>
          </div>
          <Desks
            {...props}
            current={current}
            className='mx-auto max-w-[728px] gap-6 px-5 py-2.5 text-[15px] text-[#77727f]'
          />
        </header>
      );
    case 'local':
      return (
        <header>
          <div className='mx-auto flex max-w-[1080px] items-end justify-between gap-4 px-5 pt-5 pb-3'>
            <button
              className={cn(
                'text-left text-[30px] leading-none font-bold text-[#0b4f8a] @3xl:text-[44px]',
                SERIF
              )}
              onClick={home}
            >
              {outlet.name}
            </button>
            <span className='hidden text-sm text-[#5c6675] @2xl:block'>{today()}</span>
          </div>
          <Desks
            {...props}
            current={current}
            className='gap-6 bg-[#0b4f8a] px-[max(20px,calc(50%-520px))] py-3 text-[15px] font-medium text-white'
          />
        </header>
      );
    case 'trade':
      return (
        <header className='border-t-4 border-[#c8102e] bg-white'>
          <div className='mx-auto flex max-w-[1080px] flex-wrap items-center gap-x-8 gap-y-2 px-5 pt-3 pb-2'>
            <button
              className='bg-[#16191d] px-2 py-1 text-[22px] leading-tight font-bold text-white'
              onClick={home}
            >
              Rack<span className='px-1 text-[#ff4d63]'>&amp;</span>Row
            </button>
            <span className='text-[13px] text-[#5b626b]'>{outlet.motto}</span>
          </div>
          <Desks
            {...props}
            current={current}
            className='gap-6 border-y border-[#cfd4da] px-[max(20px,calc(50%-520px))] py-2 text-[14px] font-medium'
          />
        </header>
      );
  }
}

const By = ({ article }: { article: Article }): React.JSX.Element => (
  <>
    {article.byline || article.outlet} · {timeAgo(article.publishedAt)}
  </>
);

function BusinessHome({ articles: [first, ...rest], go }: PageProps): React.JSX.Element {
  return (
    <div
      className={cn(
        'mx-auto grid max-w-[1100px] gap-8 px-5 py-7',
        rest.length > 0 && '@3xl:grid-cols-[2fr_1fr] @3xl:divide-x @3xl:divide-[#d9cebf]'
      )}
    >
      <div className='@3xl:pr-8'>
        <StoryPicture url={first.heroUrl} className='mb-4 aspect-[16/9] w-full' />
        <h2 className='text-[32px] leading-[1.1] font-semibold tracking-tight @3xl:text-[44px]'>
          <Link article={first} go={go}>
            {first.title}
          </Link>
        </h2>
        <p className='mt-3 text-[18px] leading-[1.45]'>{first.dek}</p>
        <p className='mt-2 text-sm text-[#66605a]'>
          <By article={first} />
        </p>
      </div>
      <ul className='divide-y divide-[#d9cebf]'>
        {rest.map((article) => (
          <li key={article.id} className='py-4 first:pt-0'>
            <h3 className='text-[20px] leading-[1.2] font-semibold'>
              <Link article={article} go={go}>
                {article.title}
              </Link>
            </h3>
            {article.kind === 'article' && <p className='mt-1.5 text-[15px] leading-[1.4]'>{article.dek}</p>}
            <p className='mt-1.5 text-[13px] text-[#66605a]'>
              <By article={article} />
            </p>
          </li>
        ))}
      </ul>
    </div>
  );
}

function TechHome({ articles, go }: PageProps): React.JSX.Element {
  return (
    <ul className='mx-auto max-w-[900px] divide-y-2 divide-[#111] px-5 pb-10'>
      {articles.map((article, i) => (
        <li key={article.id} className='grid gap-x-6 gap-y-2 py-7 @2xl:grid-cols-[110px_1fr]'>
          <p className='font-mono text-[12.5px] leading-5 text-[#666]'>
            {shortDate(article.publishedAt)}
            <br className='hidden @2xl:block' />{' '}
            <span className='text-[#ff5a1f]'>{article.byline.split(' ')[0]}</span>
          </p>
          <div>
            <h2
              className={cn(
                'leading-[1] font-black tracking-[-0.03em]',
                i ? 'text-[28px]' : 'text-[40px] @3xl:text-[60px]'
              )}
            >
              <Link article={article} go={go} className='hover:text-[#ff5a1f] hover:no-underline'>
                {article.title}
              </Link>
            </h2>
            <p className='mt-3 text-[17px] leading-[1.45] text-[#333]'>{article.dek}</p>
            {!i && <StoryPicture url={article.heroUrl} className='mt-5 aspect-[2/1] w-full' />}
            <p className='mt-3 font-mono text-[12.5px]'>
              {article.comments.length} {article.comments.length === 1 ? 'comment' : 'comments'}
            </p>
          </div>
        </li>
      ))}
    </ul>
  );
}

function LetterHome({ articles, go, outlet }: PageProps): React.JSX.Element {
  return (
    <div className='mx-auto max-w-[728px] px-5 pb-12'>
      <p className='py-10 text-center text-[19px] leading-[1.45] text-[#77727f]'>{outlet.motto}</p>
      <ul>
        {articles.map((article) => (
          <li key={article.id} className='flex gap-5 border-t border-[#e6e3ea] py-5'>
            <div className='min-w-0 flex-1'>
              <h2 className='text-[19px] leading-[1.25] font-bold'>
                <Link article={article} go={go}>
                  {article.title}
                </Link>
              </h2>
              <p className='mt-1 text-[15.5px] leading-[1.4] text-[#77727f]'>{article.dek}</p>
              <p className='mt-2.5 flex items-center gap-3 text-xs tracking-wide text-[#77727f] uppercase'>
                {shortDate(article.publishedAt)} · {article.byline}
                {article.comments.length > 0 && <span>{article.comments.length} replies</span>}
              </p>
            </div>
            <StoryPicture url={article.heroUrl} className='h-24 w-32 shrink-0 rounded-lg @2xl:w-40' />
          </li>
        ))}
      </ul>
    </div>
  );
}

function LocalHome({ articles, go }: PageProps): React.JSX.Element {
  return (
    <div className='mx-auto grid max-w-[1080px] gap-x-7 gap-y-8 px-5 py-6 @2xl:grid-cols-2 @3xl:grid-cols-3'>
      {articles.map((article, i) => (
        <section key={article.id} className={cn(!i && '@2xl:col-span-2')}>
          <StoryPicture
            url={article.heroUrl}
            className={cn('mb-3 w-full rounded-md', i ? 'aspect-[3/2]' : 'aspect-[2/1]')}
          />
          <h2
            className={cn('leading-[1.2] font-bold text-[#0b4f8a]', SERIF, i ? 'text-[20px]' : 'text-[30px]')}
          >
            <Link article={article} go={go}>
              {article.title}
            </Link>
          </h2>
          <p className='mt-2 text-[15.5px] leading-[1.45]'>{article.dek}</p>
          <p className='mt-2 text-[13px] text-[#5c6675]'>
            <By article={article} />
          </p>
        </section>
      ))}
    </div>
  );
}

function TradeHome({ outlet, articles, go }: PageProps): React.JSX.Element {
  return (
    <div className='mx-auto max-w-[1080px] px-5 py-5'>
      <h2 className='border-b-2 border-[#16191d] pb-1.5 text-sm font-bold'>Latest reports</h2>
      <ul className='divide-y divide-[#cfd4da] bg-white'>
        {articles.map((article) => (
          <li
            key={article.id}
            className='grid items-start gap-x-6 gap-y-1 px-4 py-4 @2xl:grid-cols-[96px_104px_1fr_auto]'
          >
            <span className='text-[13px] text-[#5b626b] tabular-nums'>{shortDate(article.publishedAt)}</span>
            <span className='text-[13px] font-bold text-[#c8102e]'>{deskOf(outlet, article)}</span>
            <span>
              <Link article={article} go={go} className='text-[18px] leading-[1.25] font-bold'>
                {article.title}
              </Link>
              <span className='mt-1 block text-[14.5px] leading-[1.45] text-[#3d444c]'>{article.dek}</span>
            </span>
            <StoryPicture url={article.heroUrl} className='h-16 w-24 @max-2xl:hidden' />
          </li>
        ))}
      </ul>
    </div>
  );
}

const HOMES: Record<OutletId, (props: PageProps) => React.JSX.Element> = {
  business: BusinessHome,
  tech: TechHome,
  ai: LetterHome,
  local: LocalHome,
  trade: TradeHome
};

function About({ outlet, go }: PageProps): React.JSX.Element {
  const people = useMemo(() => colleagues(outlet), [outlet]);
  const look = LOOKS[outlet.id];
  return (
    <div className='mx-auto max-w-[680px] px-5 pt-8 pb-16' data-page-title={`About ${outlet.name}`}>
      <h1 className={look.title}>About us</h1>
      <p className={cn('mt-5', look.text)}>{outlet.about}</p>
      <h2 className='mt-9 text-xl font-bold'>Who works here</h2>
      <ul className='mt-3'>
        {people.map((person) => (
          <li
            key={person.id}
            className='flex items-center gap-4 border-t py-4'
            style={{ borderColor: look.line }}
          >
            <Avatar src={person.avatarUrl} name={person.name} size={52} />
            <span className='min-w-0 flex-1'>
              <button
                className='block font-semibold hover:underline'
                onClick={() => go(`/author/${slug(person.name)}`)}
              >
                {person.name}
              </button>
              <span className='block text-sm' style={{ color: look.soft }}>
                {person.occupation?.replace(/ at .*/, '')}
              </span>
            </span>
            {person.handles.email && (
              <button
                className={cn('h-10 border px-4 text-sm font-medium', look.buttons)}
                style={{ borderColor: look.line }}
                onClick={() => openUrl(`mailto:${person.handles.email}`)}
              >
                Send a tip
              </button>
            )}
          </li>
        ))}
      </ul>
      <p className='mt-8 text-sm' style={{ color: look.soft }}>
        {outlet.name} exists only in this world. Its articles are written by AI about what happens here, and
        its reporters are invented people.
      </p>
    </div>
  );
}

/** The website of one of the invented newsrooms. */
export default function OutletSite({ host, path, navigate }: SurfaceProps): React.JSX.Element {
  const outlet = outletOnHost(host);
  const { all } = press.use((s) => ({ all: s.articles }));
  const page = path.split(/[?#]/)[0].replace(/\/$/, '') || '/';
  const articles = useMemo(
    () => (outlet ? all.filter(({ outletDomain }) => outletDomain === outlet.domain) : []),
    [all, outlet]
  );
  if (!outlet) return <div />;
  const look = LOOKS[outlet.id];
  const article = findArticle(`https://${outlet.domain}${page}`, articles);
  const desk = outlet.desks.find((name) => page === `/section/${slug(name)}`);
  const author = page.startsWith('/author/')
    ? colleagues(outlet).find(({ name }) => page.endsWith(`/${slug(name)}`))
    : undefined;
  const shown = desk
    ? articles.filter((one) => deskOf(outlet, one) === desk)
    : author
      ? articles.filter(({ authorId }) => authorId === author.id)
      : articles;
  const props: PageProps = { outlet, articles: shown, go: (to) => navigate(to) };
  const Home = HOMES[outlet.id];
  const known = page === '/' || desk || author;

  return (
    <div
      className={cn('@container h-full overflow-y-auto', look.page)}
      style={{ background: look.paper, color: look.ink, colorScheme: 'light' }}
    >
      <Header {...props} path={page} />
      <main>
        {article ? (
          <div className={outlet.id === 'trade' ? 'bg-white' : undefined}>
            <ArticleBody
              article={article}
              look={look}
              kicker={
                <button
                  className='mb-3 text-sm font-bold'
                  style={{ color: look.colour }}
                  onClick={() => navigate(`/section/${slug(deskOf(outlet, article))}`)}
                >
                  {deskOf(outlet, article)}
                </button>
              }
              onAuthor={(id) => {
                const person = colleagues(outlet).find((one) => one.id === id);
                if (person && outletOfActor(id)) navigate(`/author/${slug(person.name)}`);
              }}
            />
            {articles.length > 1 && (
              <aside className='mx-auto max-w-[680px] px-5 pb-16'>
                <h2 className='border-b-2 pb-2 text-lg font-bold' style={{ borderColor: look.ink }}>
                  More from {outlet.name}
                </h2>
                <ul className='divide-y' style={{ borderColor: look.line }}>
                  {articles
                    .filter(({ id }) => id !== article.id)
                    .slice(0, 4)
                    .map((one) => (
                      <li key={one.id} className='py-3 text-[17px] leading-[1.3] font-semibold'>
                        <Link article={one} go={props.go}>
                          {one.title}
                        </Link>
                      </li>
                    ))}
                </ul>
              </aside>
            )}
          </div>
        ) : page === '/about' ? (
          <About {...props} />
        ) : known ? (
          <>
            {author && (
              <div className='mx-auto flex max-w-[900px] items-center gap-4 px-5 pt-8'>
                <Avatar src={author.avatarUrl} name={author.name} size={64} />
                <div>
                  <h1 className='text-2xl font-bold'>{author.name}</h1>
                  <p className='text-sm' style={{ color: look.soft }}>
                    {author.occupation}
                  </p>
                </div>
              </div>
            )}
            {shown.length ? (
              <Home {...props} />
            ) : (
              <div className='mx-auto max-w-[560px] px-5 py-16'>
                <p className={look.dek}>
                  {articles.length
                    ? 'Nothing here yet.'
                    : `${outlet.name} has not published anything yet. It writes when something happens that its readers would care about.`}
                </p>
                <button
                  className='mt-5 flex h-11 items-center gap-2 text-[15px] font-semibold'
                  style={{ color: look.colour }}
                  onClick={() => navigate('/about')}
                >
                  Who works here, and how to send a tip <Icon name='arrow_forward' size={18} />
                </button>
              </div>
            )}
          </>
        ) : (
          <div
            className='mx-auto max-w-[560px] px-5 py-20'
            data-page-title={`Page not found | ${outlet.name}`}
          >
            <h1 className={look.title}>We never ran that</h1>
            <p className={look.dek} style={{ color: look.soft }}>
              There is no page at this address.
            </p>
            <button className='mt-6 text-[15px] font-semibold underline' onClick={() => navigate('/')}>
              Back to the front page
            </button>
          </div>
        )}
      </main>
      <footer
        className='border-t px-5 py-7 text-center text-[13px]'
        style={{ borderColor: look.line, color: look.soft }}
      >
        <p>
          {outlet.name}. {outlet.motto}. An invented publication of this world.
        </p>
      </footer>
    </div>
  );
}
