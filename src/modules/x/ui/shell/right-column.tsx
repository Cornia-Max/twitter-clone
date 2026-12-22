import { useNow, MINUTE } from '@/kernel/clock';
import { isSubscriber, useTrends, useMe, useWhoToFollow } from '../../engine';
import { useNav } from '../core/nav';
import { to } from '../core/routes';
import { XButton } from '../parts/button';
import { XLink } from '../parts/link';
import { Loading } from '../parts/page';
import { UserCell } from '../parts/user';
import { useNews } from '../screens/news';
import { NewsRow, TrendRow } from '../screens/trend-row';
import { SearchBox } from './search-box';
import type { ReactNode } from 'react';

const Card = ({
  title,
  children,
  more
}: {
  title: string;
  children: ReactNode;
  more?: string;
}): React.JSX.Element => (
  <section className='overflow-hidden rounded-2xl border border-(--x-line)'>
    <h2 className='px-4 py-3 text-xl leading-6 font-extrabold'>{title}</h2>
    {children}
    {more && (
      <XLink path={more} className='block px-4 py-4 text-(--x-accent) transition-colors hover:bg-(--x-hover)'>
        Show more
      </XLink>
    )}
  </section>
);

const FOOTER: [string, string][] = [
  ['Terms of Service', 'https://x.com/en/tos'],
  ['Privacy Policy', 'https://x.com/en/privacy'],
  ['Cookie Policy', 'https://help.x.com/en/rules-and-policies/x-cookies'],
  ['Accessibility', 'https://help.x.com/en/resources/accessibility'],
  ['Ads info', 'https://business.x.com/en/help/troubleshooting/how-x-ads-work']
];

/** Search, Premium, news, trends and people, next to every screen on a desktop. */
export function RightColumn({
  screen,
  open
}: {
  screen: string;
  open: (url: string) => void;
}): React.JSX.Element {
  const me = useMe();
  const { navigate } = useNav();
  const { trends, loading } = useTrends();
  const people = useWhoToFollow(3);
  const news = useNews('for-you');
  const year = new Date(useNow(60 * MINUTE)).getFullYear();
  const exploring = screen === 'explore' || screen === 'search';
  return (
    <div className='flex w-[350px] flex-col gap-4 pt-1.5 pb-16'>
      {!exploring && (
        <div className='sticky top-0 z-10 -mt-1.5 bg-(--x-bg) pt-1.5 pb-1'>
          <SearchBox />
        </div>
      )}
      {!me ? (
        <Card title='New to X?'>
          <div className='flex flex-col gap-3 px-4 pb-4'>
            <p className='text-[13px] text-(--x-dim)'>Sign up now to get your own personalized timeline!</p>
            <XButton look='outline' size='lg' onClick={() => navigate('/i/flow/signup?via=google')}>
              Sign up with Google
            </XButton>
            <XButton look='solid' size='lg' onClick={() => navigate(to.signup)}>
              Create account
            </XButton>
          </div>
        </Card>
      ) : (
        !isSubscriber(me.id) && (
          <Card title='Subscribe to Premium'>
            <div className='px-4 pb-3'>
              <p>Get rid of ads, see your analytics, boost your replies and unlock 20+ features.</p>
              <XButton look='accent' className='mt-3' onClick={() => navigate(to.premium)}>
                Subscribe
              </XButton>
            </div>
          </Card>
        )
      )}
      {!exploring && !!news.items?.length && (
        <Card title='Today’s News'>
          {news.items.slice(0, 3).map((item) => (
            <NewsRow key={item.url} item={item} compact />
          ))}
        </Card>
      )}
      {!exploring && (loading || trends.length > 0) && (
        <Card title='What’s happening' more={trends.length > 5 ? '/explore/tabs/trending' : undefined}>
          {trends.length ? (
            trends.slice(0, 5).map((trend) => <TrendRow key={trend.id} trend={trend} />)
          ) : (
            <Loading />
          )}
        </Card>
      )}
      {people.length > 0 && (
        <Card title='Who to follow'>
          {people.map((account) => (
            <UserCell key={account.id} account={account} bio={false} />
          ))}
        </Card>
      )}
      <nav aria-label='Footer' className='flex flex-wrap gap-x-3 px-4 text-[13px] leading-5 text-(--x-dim)'>
        {FOOTER.map(([label, url]) => (
          <button key={label} type='button' className='hover:underline' onClick={() => open(url)}>
            {label}
          </button>
        ))}
        <span>© {year} X Corp.</span>
      </nav>
    </div>
  );
}
