import { useState } from 'react';
import { useSpelledRight, useXSearch } from '../../engine';
import { useNav } from '../core/nav';
import { to } from '../core/routes';
import { Empty, Loading, Trouble, XTabs } from '../parts/page';
import { UserCell } from '../parts/user';
import { PostList } from '../post/post-list';
import { SearchHeader } from './search-header';
import type { XSearchTab } from '../../engine';
import type { SearchTabParam } from '../core/routes';

const TABS: { id: XSearchTab; label: string }[] = [
  { id: 'top', label: 'Top' },
  { id: 'latest', label: 'Latest' },
  { id: 'people', label: 'People' },
  { id: 'media', label: 'Media' },
  { id: 'lists', label: 'Lists' }
];
const PARAMS: Record<XSearchTab, SearchTabParam | undefined> = {
  top: undefined,
  latest: 'live',
  people: 'user',
  media: 'media',
  lists: 'list'
};

/** Posts and people for one query, or for the name somebody meant when they slipped on a letter. */
export function SearchResults({ query, tab }: { query: string; tab: XSearchTab }): React.JSX.Element {
  const meant = useSpelledRight(query);
  const [literal, setLiteral] = useState('');
  if (!meant || literal === query) return <Results query={query} tab={tab} />;
  return (
    <>
      <p className='border-b border-(--x-line) px-4 py-3'>
        Showing results for <b>{meant}</b>
        <br />
        <button
          type='button'
          className='text-[14px] text-(--x-accent) hover:underline'
          onClick={() => setLiteral(query)}
        >
          Search instead for {query}
        </button>
      </p>
      <Results query={meant} tab={tab} />
    </>
  );
}

function Results({ query, tab }: { query: string; tab: XSearchTab }): React.JSX.Element {
  const { ids, people, loading, trouble, retry } = useXSearch(query, tab);
  const { navigate } = useNav();
  const nothing = trouble ? (
    <Trouble text={trouble} retry={retry} />
  ) : (
    <Empty title={`No results for “${query}”`}>
      Try searching for something else, or check your spelling.
    </Empty>
  );
  if (tab === 'lists')
    return (
      <Empty title={`No Lists for “${query}”`}>Lists of other people are only shown to members on X.</Empty>
    );
  if (tab === 'people') {
    if (people.length)
      return (
        <>
          {people.map((account) => (
            <UserCell key={account.id} account={account} />
          ))}
        </>
      );
    return loading ? <Loading /> : nothing;
  }
  if (!ids.length && !(tab === 'top' && people.length)) return loading ? <Loading /> : nothing;
  return (
    <>
      {tab === 'top' && people.length > 0 && !/^[#$]/.test(query) && !query.startsWith('from:') && (
        <section className='border-b border-(--x-line)'>
          <h2 className='px-4 py-3 text-xl font-extrabold'>People</h2>
          {people.slice(0, 3).map((account) => (
            <UserCell key={account.id} account={account} />
          ))}
          <button
            type='button'
            className='w-full px-4 py-4 text-left text-(--x-accent) transition-colors hover:bg-(--x-hover)'
            onClick={() => navigate(to.search(query, 'user'), { replace: true })}
          >
            View all
          </button>
        </section>
      )}
      {trouble && !loading && <Trouble text={trouble} retry={retry} />}
      <PostList key={tab} ids={ids} footer={loading ? <Loading /> : <div className='h-40' />} />
    </>
  );
}

export function Search({ query, tab: param }: { query: string; tab?: SearchTabParam }): React.JSX.Element {
  const { navigate, scroller } = useNav();
  const tab = TABS.find(({ id }) => PARAMS[id] === param)?.id ?? 'top';
  return (
    <>
      <SearchHeader query={query}>
        <XTabs
          label='Search timelines'
          tabs={TABS}
          value={tab}
          onChange={(next) => {
            navigate(to.search(query, PARAMS[next]), { replace: true });
            scroller?.scrollTo({ top: 0 });
          }}
        />
      </SearchHeader>
      <SearchResults query={query} tab={tab} />
    </>
  );
}
