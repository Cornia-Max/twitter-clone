import { useThread } from '../../engine';
import { Empty, PageHeader } from '../parts/page';
import { PostCard } from '../post/post-card';
import type { Id } from '@/contracts/common';

/** What the author of a conversation has hidden. Everybody can open it, as on X. */
export function HiddenReplies({ id }: { id: Id }): React.JSX.Element {
  const { concealed } = useThread(id);
  return (
    <>
      <PageHeader title='Hidden replies' />
      {concealed.length ? (
        <>
          <p className='border-b border-(--x-line) px-4 py-3 text-(--x-dim)'>
            The author of the post hid these replies. Everybody can still read them here.
          </p>
          {concealed.map((reply) => (
            <PostCard key={reply} id={reply} />
          ))}
        </>
      ) : (
        <Empty title='No hidden replies'>Replies the author of the post hides are found here.</Empty>
      )}
    </>
  );
}
