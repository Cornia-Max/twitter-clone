import { useState } from 'react';
import { compact } from '@/ui/format';
import { SimMark } from '@/ui/sim-mark';
import { useTrends } from '../../engine';
import { PageHeader, XTabs } from '../parts/page';
import { SearchResults } from './search';

/** What a trend is about, with the posts on it. */
export function Story({ title }: { title: string }): React.JSX.Element {
  const { trends, news } = useTrends();
  const story = [...trends, ...news].find((item) => item.title === title);
  const [tab, setTab] = useState<'top' | 'latest'>('top');
  return (
    <>
      <PageHeader title='Trending' />
      <div className='px-4 pt-2 pb-4'>
        <h1 className='flex items-center gap-1.5 text-[27px] leading-8 font-extrabold'>
          {title} <SimMark provenance={story?.provenance ?? 'mirrored'} />
        </h1>
        {story && (
          <p className='mt-1 text-(--x-dim)'>
            {story.category}
            {!!story.posts && ` · ${compact(story.posts)} posts`}
          </p>
        )}
        {story?.summary && <p className='mt-3 text-[17px] leading-6'>{story.summary}</p>}
      </div>
      <div className='sticky top-[53px] z-10 border-b border-(--x-line) bg-(--x-glass) backdrop-blur-md'>
        <XTabs
          label='Posts about this'
          value={tab}
          tabs={[
            { id: 'top', label: 'Top' },
            { id: 'latest', label: 'Latest' }
          ]}
          onChange={setTab}
        />
      </div>
      <SearchResults key={tab} query={title} tab={tab} />
    </>
  );
}
