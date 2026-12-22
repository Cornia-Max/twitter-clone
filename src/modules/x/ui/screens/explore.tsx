import { useTrends, useWhoToFollow } from '../../engine';
import { useNav } from '../core/nav';
import { useOpenLink } from '../parts/link';
import { Empty, Loading, Trouble, XTabs } from '../parts/page';
import { UserCell } from '../parts/user';
import { SearchHeader } from './search-header';
import { useNews } from './news';
import { NewsRow, TrendRow } from './trend-row';
import type { ExploreTab } from '../core/routes';
import type { NewsItem } from '@/contracts/mirror';

const TABS: { id: ExploreTab; label: string }[] = [
  { id: 'for-you', label: 'For you' },
  { id: 'trending', label: 'Trending' },
  { id: 'news', label: 'News' },
  { id: 'sports', label: 'Sports' },
  { id: 'entertainment', label: 'Entertainment' }
];

/** The day's biggest story with its picture behind the headline. */
function Hero({ item }: { item: NewsItem }): React.JSX.Element {
  const open = useOpenLink();
  return (
    <a
      href={item.url}
      className='relative block aspect-video overflow-hidden border-b border-(--x-line) bg-(--x-field)'
      onClick={(event) => {
        event.preventDefault();
        open(item.url);
      }}
    >
      <img
        src={item.imageUrl}
        alt=''
        referrerPolicy='no-referrer'
        className='absolute inset-0 size-full object-cover'
      />
      <span className='absolute inset-x-0 bottom-0 bg-gradient-to-t from-black/85 to-transparent px-4 pt-16 pb-3 text-white'>
        <span className='text-[13px]'>{item.source}</span>
        <span className='line-clamp-3 text-xl leading-6 font-extrabold'>{item.title}</span>
      </span>
    </a>
  );
}

function News({ tab }: { tab: 'news' | 'sports' | 'entertainment' }): React.JSX.Element {
  const { items, failed, retry } = useNews(tab);
  if (failed) return <Trouble text='News can’t be loaded right now.' retry={retry} />;
  if (!items) return <Loading />;
  const hero = items.find(({ imageUrl }) => imageUrl);
  return (
    <>
      {hero && <Hero item={hero} />}
      {items
        .filter((item) => item !== hero)
        .map((item) => (
          <NewsRow key={item.id} item={item} />
        ))}
    </>
  );
}

function Trends({ all }: { all: boolean }): React.JSX.Element {
  const { trends, loading } = useTrends();
  if (!trends.length)
    return loading ? (
      <Loading />
    ) : (
      <Empty title='No trends right now'>What people talk about shows up here.</Empty>
    );
  return (
    <>
      {(all ? trends : trends.slice(0, 8)).map((trend, i) => (
        <TrendRow key={trend.id} trend={trend} rank={all ? i + 1 : undefined} />
      ))}
    </>
  );
}

function ForYou(): React.JSX.Element {
  const { items, failed, retry } = useNews('for-you');
  const people = useWhoToFollow(3);
  const hero = items?.find(({ imageUrl }) => imageUrl);
  return (
    <>
      {failed && <Trouble text='News can’t be loaded right now.' retry={retry} />}
      {hero && <Hero item={hero} />}
      {!!items?.length && (
        <section className='border-b border-(--x-line) pb-1'>
          <h2 className='px-4 py-3 text-xl font-extrabold'>Today’s News</h2>
          {items
            .filter((item) => item !== hero)
            .slice(0, 4)
            .map((item) => (
              <NewsRow key={item.id} item={item} compact />
            ))}
        </section>
      )}
      <section className='border-b border-(--x-line) pb-1'>
        <h2 className='px-4 py-3 text-xl font-extrabold'>Trends for you</h2>
        <Trends all={false} />
      </section>
      {people.length > 0 && (
        <section>
          <h2 className='px-4 py-3 text-xl font-extrabold'>Who to follow</h2>
          {people.map((account) => (
            <UserCell key={account.id} account={account} />
          ))}
        </section>
      )}
      <div className='h-28' />
    </>
  );
}

export function Explore({ tab }: { tab: ExploreTab }): React.JSX.Element {
  const { navigate, scroller } = useNav();
  return (
    <>
      <SearchHeader>
        <XTabs
          label='Explore'
          tabs={TABS}
          value={tab}
          onChange={(next) => {
            navigate(`/explore/tabs/${next}`, { replace: true });
            scroller?.scrollTo({ top: 0 });
          }}
        />
      </SearchHeader>
      {tab === 'for-you' ? <ForYou /> : tab === 'trending' ? <Trends all /> : <News key={tab} tab={tab} />}
      <div className='h-20' />
    </>
  );
}
