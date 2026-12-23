import cn from 'clsx';
import { useHub } from '../data/client';
import { time } from '../data/api';
import { A, card, Empty, Face, Icon, link, Offline, Time, useNav, Waiting, wrap } from './kit';
import { fromDataset, fromModel, fromSpace, RepoCard } from './cards';
import { NotFound } from './frame';
import { CollectionTools } from './org';
import type { Collection } from '../data/api';

export function CollectionCard({ item }: { item: Collection }): React.JSX.Element {
  return (
    <A to={`/collections/${item.slug}`} className={cn(card, 'block p-3')}>
      <h4 className='mb-1 font-semibold'>{item.title}</h4>
      {item.description && <p className='mb-1.5 line-clamp-2 text-sm text-gray-500'>{item.description}</p>}
      <p className='flex items-center gap-2 text-sm text-gray-400'>
        <Icon name='collections' />
        {item.items?.length ?? 0} items
        {time(item.lastUpdated) > 0 && (
          <span>
            Updated <Time at={time(item.lastUpdated)} style='list' />
          </span>
        )}
        {!!item.upvotes && (
          <span className='flex items-center gap-1'>
            <Icon name='upvote' className='text-xs' />
            {item.upvotes}
          </span>
        )}
      </p>
    </A>
  );
}

export function Collections(): React.JSX.Element {
  const { query } = useNav();
  const owner = query.get('owner');
  const found = useHub<Collection[]>(
    `/api/collections?limit=40&sort=trending${owner ? `&owner=${encodeURIComponent(owner)}` : ''}`
  );
  return (
    <main className={cn(wrap, 'flex-1 pt-8 pb-16')}>
      <h1 className='mb-6 flex items-center text-2xl font-bold'>
        <Icon name='collections' className='mr-2 text-gray-500' />
        {owner ? `Collections of ${owner}` : 'Collections'}
      </h1>
      {found.loading ? (
        <Waiting />
      ) : found.failed ? (
        <Offline reload={found.reload} what='this list' />
      ) : found.data?.length ? (
        <div className='grid gap-4 @3xl:grid-cols-2 @7xl:grid-cols-3'>
          {found.data.map((item) => (
            <CollectionCard key={item.slug} item={item} />
          ))}
        </div>
      ) : (
        <Empty>No collections yet.</Empty>
      )}
    </main>
  );
}

export function CollectionPage({ slug }: { slug: string }): React.JSX.Element {
  const found = useHub<Collection>(`/api/collections/${slug}`);
  const item = found.data;
  if (found.loading) return <Waiting className={cn(wrap, 'flex-1 pt-12')} />;
  if (!item) return found.failed ? <Offline reload={found.reload} /> : <NotFound />;
  const owner = item.owner?.name ?? slug.split('/')[0];
  return (
    <main className={cn(wrap, 'max-w-4xl! flex-1 pt-8 pb-16')}>
      <p className='mb-3 flex items-center gap-1.5 text-gray-500'>
        <Face src={item.owner?.avatarUrl} name={owner} org />
        <A to={`/${owner}`} className={link}>
          {owner}
        </A>
        ’s Collections
      </p>
      <h1 className='flex flex-wrap items-center gap-3 text-2xl font-bold'>
        {item.title}
        <CollectionTools item={item} owner={owner} />
      </h1>
      {item.description && <p className='mt-2 text-gray-600 dark:text-gray-400'>{item.description}</p>}
      {time(item.lastUpdated) > 0 && (
        <p className='mt-1 mb-6 text-sm text-gray-400'>
          updated <Time at={time(item.lastUpdated)} />
        </p>
      )}
      <div className='space-y-4'>
        {(item.items ?? []).map((entry) =>
          entry.type === 'paper' ? (
            <A key={entry.id} to={`/papers/${entry.id}`} className={cn(card, 'flex items-center gap-2 p-3')}>
              <Icon name='papers' className='text-gray-400' />
              {entry.title ?? entry.id}
            </A>
          ) : (
            <div key={entry.type + entry.id} className='@container'>
              <RepoCard
                repo={
                  entry.type === 'model'
                    ? fromModel(entry)
                    : entry.type === 'dataset'
                      ? fromDataset(entry)
                      : fromSpace(entry)
                }
              />
            </div>
          )
        )}
      </div>
    </main>
  );
}
