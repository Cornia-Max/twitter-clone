import { useMemo } from 'react';
import { SECOND, useNow } from '@/kernel/clock';
import { compact } from '@/ui/format';
import { usePost, useXAccount } from '../../engine';
import { posts } from '../../engine/state';
import { useNav } from '../core/nav';
import { to } from '../core/routes';
import { Empty, Loading, PageHeader, XTabs } from '../parts/page';
import { UserCell } from '../parts/user';
import { PostList } from '../post/post-list';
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
      {post ? <EngagementList post={post} tab={tab} /> : <Loading />}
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

function EngagementList({ post, tab }: { post: XPost; tab: 'quotes' | 'reposts' }): React.JSX.Element {
  const byId = posts.use((s) => s.byId);
  const now = useNow(10 * SECOND);
  const found = useMemo(
    () =>
      Object.values(byId)
        .filter(
          (p) =>
            p.createdAt <= now &&
            (tab === 'quotes' ? p.quoteId : p.repostOfId) === post.id &&
            p.status === 'live'
        )
        .sort((a, b) => b.createdAt - a.createdAt),
    [byId, now, post.id, tab]
  );
  const total = tab === 'quotes' ? post.metrics.quotes : post.metrics.reposts;
  if (found.length)
    return tab === 'quotes' ? (
      <PostList ids={found.map(({ id }) => id)} />
    ) : (
      <>
        {found.map((p) => (
          <Reposter key={p.id} id={p.authorId} />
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
      <Empty title={`${compact(total)} ${tab === 'quotes' ? 'quotes' : 'reposts'}`}>
        {post.provenance === 'mirrored'
          ? 'X only shows who they are to people who are logged in there.'
          : 'None of them are from accounts you can see here.'}
      </Empty>
    );
  return tab === 'quotes' ? (
    <Empty title='No Quotes yet'>You’ll find a list of everyone who quoted this post here.</Empty>
  ) : (
    <Empty title='No Reposts yet'>You’ll find a list of everyone who reposted this post here.</Empty>
  );
}
