import { useMemo } from 'react';
import { SECOND, useNow } from '@/kernel/clock';
import { compact } from '@/ui/format';
import { usePost, useQuotes, useXAccount } from '../../engine';
import { posts, xNotifications } from '../../engine/state';
import { useNav } from '../core/nav';
import { to } from '../core/routes';
import { Empty, Loading, PageHeader, XTabs } from '../parts/page';
import { UserCell } from '../parts/user';
import { PostList } from '../post/post-list';
import { MoreReplies } from './post-page';
import type { Id } from '@/contracts/common';
import type { XPost } from '../../engine';

/** Quotes and reposts of one post. */
export function Engagements({
  handle,
  id,
  tab
}: {
  handle: string;
  id: Id;
  tab: 'quotes' | 'reposts';
}): React.JSX.Element {
  const post = usePost(id);
  const { navigate } = useNav();
  return (
    <>
      <EngagementsHeader
        tab={tab}
        onTab={(next) => navigate(`${to.post(handle, id)}/${next}`, { replace: true })}
      />
      {!post ? <Loading /> : tab === 'quotes' ? <Quotes post={post} /> : <Reposts post={post} />}
    </>
  );
}

function EngagementsHeader({
  tab,
  onTab
}: {
  tab: 'quotes' | 'reposts';
  onTab: (tab: 'quotes' | 'reposts') => void;
}): React.JSX.Element {
  return (
    <PageHeader
      title='Post engagements'
      below={
        <XTabs
          label='Post engagements'
          value={tab}
          tabs={[
            { id: 'quotes', label: 'Quotes' },
            { id: 'reposts', label: 'Reposts' }
          ]}
          onChange={onTab}
        />
      }
    />
  );
}

function Reposter({ id }: { id: Id }): React.JSX.Element | null {
  const account = useXAccount(id);
  return account ? <UserCell account={account} /> : null;
}

function Quotes({ post }: { post: XPost }): React.JSX.Element {
  const { ids, left, busy, trouble, show } = useQuotes(post.id);
  if (!ids.length && !left)
    return <Empty title='No Quotes yet'>You’ll find a list of everyone who quoted this post here.</Empty>;
  if (!ids.length && !trouble) return <Loading />;
  return (
    <>
      {ids.length > 0 && <PostList ids={ids} />}
      {(left || busy) && <MoreReplies busy={busy} trouble={trouble} show={show} what='quotes' />}
    </>
  );
}

function Reposts({ post }: { post: XPost }): React.JSX.Element {
  const byId = posts.use((s) => s.byId);
  // Those the player was told about have a name.
  const told = xNotifications.use((s) =>
    s.items.filter((n) => n.kind === 'repost' && n.postId === post.id).flatMap(({ actorIds }) => actorIds)
  );
  const now = useNow(10 * SECOND);
  const found = useMemo(() => {
    const own = Object.values(byId)
      .filter((p) => p.createdAt <= now && p.repostOfId === post.id && p.status === 'live')
      .sort((a, b) => b.createdAt - a.createdAt)
      .map(({ authorId }) => authorId);
    return [...new Set([...own, ...told])];
  }, [byId, now, post.id, told]);
  const total = post.metrics.reposts;
  if (found.length)
    return (
      <>
        {found.map((id) => (
          <Reposter key={id} id={id} />
        ))}
        {total > found.length && (
          <p className='px-4 py-6 text-center text-(--x-dim)'>
            and {compact(total - found.length)} more people
          </p>
        )}
      </>
    );
  if (total > 0)
    return (
      <Empty title={`${compact(total)} reposts`}>
        {post.provenance === 'mirrored'
          ? 'X only shows who they are to people who are logged in there.'
          : 'None of them are from accounts you can see here.'}
      </Empty>
    );
  return <Empty title='No Reposts yet'>You’ll find a list of everyone who reposted this post here.</Empty>;
}
