import { posts } from '../../engine/state';
import { Rail } from './feed';
import { Button, Empty, SubBar, useNav } from './kit';
import { PostCard } from './post';
import type { Id } from '@/contracts/common';

export function PostPage({ id }: { id: Id }): React.JSX.Element {
  const { navigate } = useNav();
  const post = posts.use((s) => s.items.find((p) => p.id === id));
  return (
    <div className='flex h-full flex-col'>
      <SubBar title='Post' />
      <div className='min-h-0 flex-1 overflow-y-auto'>
        <div className='mx-auto grid max-w-[1128px] grid-cols-1 gap-6 @3xl:px-4 @3xl:py-6 @5xl:grid-cols-[225px_minmax(0,1fr)_300px] @7xl:px-0'>
          <Rail side='me' className='hidden @5xl:block' />
          {post && !post.deleted ? (
            <PostCard key={id} post={{ ...post, hidden: false }} full />
          ) : (
            <Empty title='This post cannot be displayed' text='It was deleted, or it never existed.'>
              <Button look='line' onClick={() => navigate('/feed')}>
                Go to your feed
              </Button>
            </Empty>
          )}
          <Rail side='news' className='hidden @5xl:block' />
        </div>
      </div>
    </div>
  );
}
