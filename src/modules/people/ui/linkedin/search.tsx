import { useEffect, useId, useState } from 'react';
import cn from 'clsx';
import { ArrowLeft, Clock, X } from 'lucide-react';
import { orgActor, ORGS } from '@/world/orgs';
import { mirror } from '@/mirror';
import { getActor } from '@/world/actors';
import { profilePath, searchPeople } from '../../engine/network';
import { linkedin, posts } from '../../engine/state';
import { Icon } from './icons';
import { JobRows, useRealJobs } from './jobs';
import { Avatar } from '@/ui/avatar';
import {
  Bones,
  Button,
  Card,
  Chip,
  Empty,
  Face,
  Go,
  look,
  NameLine,
  RoundButton,
  Silent,
  Small,
  Trouble,
  useNav,
  useWho
} from './kit';
import { ConnectButton } from './network';
import { PostCard } from './post';
import type { Id } from '@/contracts/common';
import type { Org } from '@/world/orgs';

const remember = (words: string): void =>
  linkedin.set(
    (s) =>
      void (s.searches = [words, ...s.searches.filter((w) => w.toLowerCase() !== words.toLowerCase())].slice(
        0,
        12
      ))
  );
const resultsOf = (words: string, kind = 'all'): string =>
  `/search/results/${kind}?keywords=${encodeURIComponent(words)}`;

/** The field in the bar, with what was searched before. */
export function SearchBox({
  className,
  start = '',
  autoFocus,
  kind
}: {
  className?: string;
  start?: string;
  autoFocus?: boolean;
  kind?: string;
}): React.JSX.Element {
  const { navigate } = useNav();
  const [words, setWords] = useState(start);
  const [open, setOpen] = useState(false);
  const recent = linkedin.use((s) => s.searches);
  const id = useId();
  const go = (what: string): void => {
    const clean = what.trim();
    if (!clean) return;
    remember(clean);
    setWords(clean);
    setOpen(false);
    navigate(resultsOf(clean, kind));
  };
  const wanted = words.trim().toLowerCase();
  const offers = recent
    .filter((w) => w.toLowerCase().includes(wanted) && w.toLowerCase() !== wanted)
    .slice(0, 6);
  return (
    <form
      role='search'
      className={cn('relative', className)}
      onSubmit={(event) => {
        event.preventDefault();
        go(words);
      }}
      onBlur={(event) => !event.currentTarget.contains(event.relatedTarget) && setOpen(false)}
    >
      <Icon
        name='search'
        size={16}
        className='pointer-events-none absolute top-1/2 left-3 -translate-y-1/2 text-(--li-soft)'
      />
      <input
        value={words}
        role='combobox'
        aria-expanded={open && offers.length > 0}
        aria-controls={id}
        aria-label='Search'
        placeholder='Search'
        autoFocus={autoFocus}
        className='h-[34px] w-full rounded-[4px] bg-(--li-field) pr-2 pl-9 text-[14px] text-(--li-text) outline-none placeholder:text-(--li-soft) focus:shadow-[inset_0_0_0_1px_var(--li-text)]'
        onFocus={() => setOpen(true)}
        onKeyDown={({ key }) => key === 'Escape' && setOpen(false)}
        onChange={({ target }) => {
          setWords(target.value);
          setOpen(true);
        }}
      />
      {open && offers.length > 0 && (
        <ul
          id={id}
          className='absolute top-full right-0 left-0 z-20 mt-1 rounded-lg border border-(--li-line) bg-(--li-card) py-2 shadow-[0_4px_16px_rgb(0_0_0/.2)]'
        >
          {offers.map((w) => (
            <li key={w}>
              <button
                type='button'
                className='flex w-full items-center gap-3 px-3 py-2 text-left text-[14px] hover:bg-(--li-hover)'
                onClick={() => go(w)}
              >
                <Clock size={16} className='text-(--li-soft)' /> <span className='truncate'>{w}</span>
              </button>
            </li>
          ))}
        </ul>
      )}
    </form>
  );
}

const KINDS = [
  { id: 'all', label: 'All' },
  { id: 'people', label: 'People' },
  { id: 'jobs', label: 'Jobs' },
  { id: 'content', label: 'Posts' },
  { id: 'companies', label: 'Companies' }
] as const;

export function Search({ kind, words }: { kind: string; words: string }): React.JSX.Element {
  const { navigate, back } = useNav();
  return (
    <div className='flex h-full flex-col'>
      <header className='flex h-14 shrink-0 items-center gap-1 bg-(--li-bar) pr-3 pl-1 @3xl:hidden'>
        <RoundButton aria-label='Back' onClick={back}>
          <ArrowLeft size={24} />
        </RoundButton>
        <SearchBox key={words} start={words} kind={kind} autoFocus={!words} className='flex-1' />
      </header>
      {words ? (
        <>
          <div className='shrink-0 border-b border-(--li-line) bg-(--li-bar)'>
            <div
              className={cn(
                'mx-auto flex max-w-[1128px] gap-2 overflow-x-auto px-3 py-2.5 @3xl:px-4 @7xl:px-0',
                look.hideBar
              )}
            >
              {KINDS.map(({ id, label }) => (
                <Chip
                  key={id}
                  on={id === kind}
                  onClick={() => navigate(resultsOf(words, id), { replace: true })}
                >
                  {label}
                </Chip>
              ))}
            </div>
          </div>
          <div className='min-h-0 flex-1 overflow-y-auto bg-(--li-page-app) @3xl:bg-(--li-page)'>
            <div className='mx-auto max-w-[780px] space-y-2 @3xl:py-6'>
              {(kind === 'all' || kind === 'people') && (
                <People key={words} words={words} few={kind === 'all'} />
              )}
              {(kind === 'all' || kind === 'companies') && <Companies words={words} few={kind === 'all'} />}
              {(kind === 'all' || kind === 'jobs') && <Jobs words={words} few={kind === 'all'} />}
              {(kind === 'all' || kind === 'content') && <Posts words={words} few={kind === 'all'} />}
            </div>
          </div>
        </>
      ) : (
        <Recent />
      )}
    </div>
  );
}
function Recent(): React.JSX.Element {
  const { navigate } = useNav();
  const recent = linkedin.use((s) => s.searches);
  const topics = [
    'Machine learning engineer',
    'Seed investors AI',
    'Data annotator',
    'Founding engineer',
    'Technical recruiter',
    'GPU infrastructure'
  ];
  return (
    <div className='min-h-0 flex-1 overflow-y-auto bg-(--li-card) p-4'>
      {recent.length > 0 && (
        <>
          <div className='flex items-center justify-between'>
            <h2 className='text-[16px] font-semibold'>Recent</h2>
            <Button look='link' onClick={() => linkedin.set((s) => void (s.searches = []))}>
              Clear
            </Button>
          </div>
          <ul className='mb-5'>
            {recent.map((w) => (
              <li key={w} className='flex items-center'>
                <button
                  type='button'
                  className='flex min-w-0 flex-1 items-center gap-3 py-2.5 text-left text-[16px]'
                  onClick={() => navigate(resultsOf(w))}
                >
                  <Clock size={18} className='shrink-0 text-(--li-soft)' />{' '}
                  <span className='truncate'>{w}</span>
                </button>
                <RoundButton
                  aria-label={`Forget ${w}`}
                  className='size-8'
                  onClick={() => linkedin.set((s) => void (s.searches = s.searches.filter((x) => x !== w)))}
                >
                  <X size={16} />
                </RoundButton>
              </li>
            ))}
          </ul>
        </>
      )}
      <h2 className='mb-2 text-[16px] font-semibold'>Try searching for</h2>
      <div className='flex flex-wrap gap-2'>
        {topics.map((t) => (
          <Chip
            key={t}
            onClick={() => {
              remember(t);
              navigate(resultsOf(t));
            }}
          >
            {t}
          </Chip>
        ))}
      </div>
    </div>
  );
}

const Section = ({
  title,
  children,
  more
}: {
  title: string;
  children: React.ReactNode;
  more?: string;
}): React.JSX.Element => (
  <Card className='pt-4'>
    <h2 className='px-4 pb-1 text-[20px] leading-7 font-semibold'>{title}</h2>
    {children}
    {more && (
      <Go
        to={more}
        className='block border-t border-(--li-line) py-3 text-center text-[16px] font-semibold text-(--li-soft) hover:bg-(--li-hover)'
      >
        See all results
      </Go>
    )}
  </Card>
);

function People({ words, few }: { words: string; few: boolean }): React.JSX.Element {
  const [found, setFound] = useState<Id[]>();
  const [failed, setFailed] = useState(false);
  const [turn, setTurn] = useState(0);
  useEffect(() => {
    let alive = true;
    searchPeople(words).then(
      (ids) => alive && setFound(ids),
      () => alive && setFailed(true)
    );
    return () => void (alive = false);
  }, [words, turn]);
  const ids = (found ?? []).filter((id) => getActor(id)?.kind !== 'org');
  return (
    <Section title='People' more={few && ids.length > 3 ? resultsOf(words, 'people') : undefined}>
      {!found && !failed && <Bones rows={3} />}
      {failed && (
        <Trouble
          text='People could not be searched.'
          onRetry={() => {
            setFailed(false);
            setTurn(turn + 1);
          }}
        />
      )}
      <ul>
        {ids.slice(0, few ? 3 : 40).map((id) => (
          <PersonRow key={id} id={id} />
        ))}
      </ul>
      {found && !ids.length && (
        <Empty art='people' title='No people found' text='Try other words, a trade or a city.' />
      )}
      <Silent what='Only people you know already can be found' />
    </Section>
  );
}
function PersonRow({ id }: { id: Id }): React.JSX.Element {
  const who = useWho(id);
  const actor = getActor(id);
  return (
    <li className='flex items-start gap-3 border-t border-(--li-line) px-4 py-3 first:border-0'>
      <Go to={who.path} label={who.name}>
        <Face id={id} size={56} />
      </Go>
      <div className='min-w-0 flex-1'>
        <NameLine id={id} className='text-[16px]' />
        <p className='line-clamp-2 text-[14px] leading-5'>{who.headline}</p>
        <Small className='mt-0.5'>{actor?.location}</Small>
      </div>
      <ConnectButton id={id} className='self-center' />
    </li>
  );
}

const FIELD: Record<Org['sector'], string> = {
  ai: 'Artificial intelligence',
  evaluator: 'Research services',
  chips: 'Semiconductor manufacturing',
  cloud: 'Cloud infrastructure',
  platform: 'Technology, Information and Internet',
  software: 'Software development',
  finance: 'Financial services',
  investor: 'Venture capital and private equity',
  retail: 'Retail',
  government: 'Government administration',
  regulator: 'Government administration',
  media: 'Online media'
};
export const fieldOf = (org: Org): string => FIELD[org.sector];
const matches = (org: Org, words: string): boolean => {
  const all = `${org.name} ${org.x ?? ''} ${org.sector} ${FIELD[org.sector]}`.toLowerCase();
  return words
    .toLowerCase()
    .split(/\s+/)
    .every((w) => all.includes(w));
};
function Companies({ words, few }: { words: string; few: boolean }): React.JSX.Element | null {
  const list = ORGS.filter((org) => matches(org, words));
  if (few && !list.length) return null;
  return (
    <Section title='Companies' more={few && list.length > 3 ? resultsOf(words, 'companies') : undefined}>
      <ul>
        {list.slice(0, few ? 3 : 60).map((org) => (
          <OrgRow key={org.domain} org={org} />
        ))}
      </ul>
      {!list.length && <Empty title='No companies found' text='Search for a name or a sector.' />}
    </Section>
  );
}
function OrgRow({ org }: { org: Org }): React.JSX.Element {
  const { navigate } = useNav();
  return (
    <li className='flex items-center gap-3 border-t border-(--li-line) px-4 py-3 first:border-0'>
      <Avatar
        name={org.name}
        src={mirror.faviconUrl(org.domain, 128)}
        size={48}
        square
        className='rounded-[2px]! bg-white'
      />
      <div className='min-w-0 flex-1'>
        <b className='block truncate text-[16px]'>{org.name}</b>
        <Small>{FIELD[org.sector]}</Small>
      </div>
      <Button look='line' onClick={() => navigate(profilePath(orgActor(org).id))}>
        View
      </Button>
    </li>
  );
}
function Jobs({ words, few }: { words: string; few: boolean }): React.JSX.Element | null {
  const { jobs, state, retry } = useRealJobs(words);
  if (few && state === 'ready' && !jobs.length) return null;
  return (
    <Section title='Jobs' more={few && jobs.length > 3 ? resultsOf(words, 'jobs') : undefined}>
      <JobRows jobs={jobs.slice(0, few ? 3 : 60)} />
      {state === 'loading' && !jobs.length && <Bones rows={2} />}
      {state === 'failed' && !jobs.length && (
        <Trouble text='Job boards cannot be reached right now.' onRetry={retry} />
      )}
      {state === 'ready' && !jobs.length && <Empty title='No matching jobs' />}
    </Section>
  );
}
function Posts({ words, few }: { words: string; few: boolean }): React.JSX.Element | null {
  const wanted = words.toLowerCase();
  const list = posts.use((s) => s.items.filter((p) => !p.deleted && p.text.toLowerCase().includes(wanted)));
  if (few && !list.length) return null;
  return (
    <div className='space-y-2'>
      <h2 className='px-4 pt-3 text-[20px] font-semibold'>Posts</h2>
      {list.slice(0, few ? 3 : 40).map((p) => (
        <PostCard key={p.id} post={p} />
      ))}
      {!list.length && (
        <Card>
          <Empty title='No posts found' />
        </Card>
      )}
    </div>
  );
}
