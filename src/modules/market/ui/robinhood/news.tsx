import { useMirror } from '@/mirror/use-mirror';
import { mirror } from '@/mirror';
import { openUrl } from '@/os/api';
import { timeAgo } from '@/ui/format';

/** Real headlines about a company or the market, opened in the browser of this world. */
export function NewsList({ query, limit = 8 }: { query: string; limit?: number }): React.JSX.Element {
  const { data, loading } = useMirror(() => mirror.news({ query, limit }), [query, limit]);
  if (loading && !data)
    return (
      <div className='space-y-6 px-6 pt-6 @3xl:px-0'>
        {[0, 1, 2].map((i) => (
          <div key={i} className='h-20 animate-pulse rounded-[4px] bg-(--rh-soft)' />
        ))}
      </div>
    );
  if (!data?.length)
    return (
      <p className='px-6 py-6 text-[13px] text-(--rh-muted) @3xl:px-0'>No news could be loaded right now.</p>
    );
  return (
    <div>
      {data.slice(0, limit).map((item) => (
        <button
          key={item.url}
          type='button'
          onClick={() => openUrl(item.url)}
          className='flex w-full gap-5 border-b border-(--rh-line) px-6 py-5 text-left @3xl:px-0'
        >
          <span className='min-w-0 flex-1'>
            <span className='block text-[13px] leading-5'>
              {item.source} <span className='ml-1 text-(--rh-muted)'>{timeAgo(item.publishedAt)}</span>
            </span>
            <b className='mt-0.5 block text-[15px] leading-6'>{item.title}</b>
            {item.snippet && (
              <span className='mt-0.5 line-clamp-2 text-[13px] leading-5 text-(--rh-muted)'>
                {item.snippet}
              </span>
            )}
          </span>
          {item.imageUrl && (
            <img
              src={item.imageUrl}
              alt=''
              loading='lazy'
              referrerPolicy='no-referrer'
              onError={(e) => (e.currentTarget.style.display = 'none')}
              className='size-[88px] shrink-0 rounded-[4px] object-cover @3xl:h-24 @3xl:w-[134px]'
            />
          )}
        </button>
      ))}
    </div>
  );
}
