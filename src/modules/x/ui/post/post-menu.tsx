import { useState } from 'react';
import { clock, HOUR } from '@/kernel/clock';
import { makeItTrue } from '@/world/story/open';
import {
  block,
  deletePost,
  follow,
  hidePost,
  hideReply,
  isSubscriber,
  mute,
  pinPost,
  storedPost,
  useMyId,
  useRelation,
  useXAccount
} from '../../engine';
import { useActions } from '../core/act';
import { Icon } from '../core/icons';
import { useNav } from '../core/nav';
import { viewOriginal } from '../core/original';
import { to } from '../core/routes';
import { IconButton } from '../parts/button';
import { XMenu } from '../parts/menu';
import { ReplyControl } from './reply-control';
import { postUrl } from './share';
import type { XAccount, XPost } from '../../engine';
import type { IconName } from '../core/icons';

const icon = (name: IconName): React.JSX.Element => <Icon name={name} size={18.75} />;

/** The three dots: what X offers depends on whose post it is. */
export function PostMenu({ post, author }: { post: XPost; author: XAccount }): React.JSX.Element {
  const me = useMyId();
  const { navigate } = useNav();
  const { attempt, toast, confirm, report } = useActions();
  const relation = useRelation(author.id);
  const { handle, id: authorId } = author;
  const mine = authorId === me;
  const [asking, setAsking] = useState(false);
  // Whoever started a conversation may hide what others write in it.
  const host = !!me && !mine && post.rootId !== post.id && storedPost(post.rootId)?.authorId === me;
  const hidden = !!storedPost(post.id)?.hiddenAt;
  const pinned = useXAccount(mine ? me : undefined)?.pinnedPostId === post.id;
  const undo = (run: () => void): { label: string; run: () => void } => ({
    label: 'Undo',
    run: () => void attempt(run)
  });
  const join = {
    icon: 'userPlus' as const,
    tone: 'accent' as const,
    title: `Don’t miss what @${handle} says.`,
    text: 'When you join X, you decide what you see.'
  };

  return (
    <>
      <XMenu
        label='More'
        trigger={
          <IconButton label='More' tone='accent' className='-m-2 text-(--x-dim)! hover:text-(--x-accent)!'>
            <Icon name='more' size={18.75} />
          </IconButton>
        }
        items={
          mine
            ? [
                {
                  label: 'Delete',
                  icon: icon('trash'),
                  danger: true,
                  onSelect: () =>
                    confirm({
                      title: 'Delete post?',
                      text: 'This can’t be undone and it will be removed from your profile, the timeline of any accounts that follow you, and from search results.',
                      confirm: 'Delete',
                      danger: true,
                      run: () => {
                        deletePost(post.id);
                        toast('Your post was deleted');
                      }
                    })
                },
                !!post.text.trim() && {
                  label: 'Make it true',
                  icon: icon('check'),
                  onSelect: () => makeItTrue(post.text)
                },
                isSubscriber(author.id) &&
                  post.status === 'live' &&
                  !post.article &&
                  clock.now() - post.createdAt < HOUR && {
                    label: 'Edit post',
                    icon: icon('edit'),
                    onSelect: () => navigate(to.compose({ edit: post.id }))
                  },
                {
                  label: pinned ? 'Unpin from profile' : 'Pin to your profile',
                  icon: icon(pinned ? 'pinFill' : 'pin'),
                  onSelect: () => {
                    const change = (): void => {
                      if (attempt(() => pinPost(pinned ? null : post.id)))
                        toast(
                          pinned
                            ? 'Your post was unpinned from your profile.'
                            : 'Your post was pinned to your profile.'
                        );
                    };
                    if (pinned)
                      confirm({
                        title: 'Unpin post from profile?',
                        text: 'This will no longer appear automatically at the top of your profile.',
                        confirm: 'Unpin',
                        run: change
                      });
                    else
                      confirm({
                        title: 'Pin post to profile?',
                        text: 'This will appear at the top of your profile and replace any previously pinned post.',
                        confirm: 'Pin',
                        run: change
                      });
                  }
                },
                post.status === 'live' && {
                  label: 'Change who can reply',
                  icon: icon('reply'),
                  onSelect: () => setAsking(true)
                },
                {
                  label: 'View post engagements',
                  icon: icon('views'),
                  onSelect: () => navigate(to.engagements(handle, post.id))
                },
                {
                  label: 'View post analytics',
                  icon: icon('views'),
                  onSelect: () => navigate(to.postAnalytics(handle, post.id))
                },
                post.status === 'live' && {
                  label: 'Boost post',
                  icon: icon('up'),
                  onSelect: () => navigate(to.promote(post.id))
                }
              ]
            : [
                {
                  label: 'Not interested in this post',
                  icon: icon('sad'),
                  onSelect: () => {
                    if (attempt(() => hidePost(post.id), join))
                      toast({
                        text: 'Thanks. X will use this to make your timeline better.',
                        action: undo(() => hidePost(post.id))
                      });
                  }
                },
                !relation.blocked && {
                  label: relation.following ? `Unfollow @${handle}` : `Follow @${handle}`,
                  icon: icon(relation.following ? 'userMinus' : 'userPlus'),
                  disabled: relation.blockedMe,
                  onSelect: () => {
                    if (attempt(() => follow(authorId), join))
                      toast(relation.following ? `You unfollowed @${handle}` : `You followed @${handle}`);
                  }
                },
                {
                  label: `Add/remove @${handle} from Lists`,
                  icon: icon('list'),
                  onSelect: () => attempt(() => navigate(to.addToList(handle)), join)
                },
                host && {
                  label: hidden ? 'Unhide reply' : 'Hide reply',
                  icon: icon(hidden ? 'views' : 'noViews'),
                  onSelect: () => {
                    const change = (): void => {
                      if (attempt(() => hideReply(post.id)))
                        toast({
                          text: hidden ? 'Reply unhidden' : 'Reply hidden',
                          action: undo(() => hideReply(post.id))
                        });
                    };
                    if (hidden) change();
                    else
                      confirm({
                        title: 'Hide reply?',
                        text: 'It moves to a page of its own. Anyone can still open it there with the hidden replies button on your post.',
                        confirm: 'Hide reply',
                        run: change
                      });
                  }
                },
                {
                  label: relation.muted ? `Unmute @${handle}` : `Mute @${handle}`,
                  icon: icon('mute'),
                  onSelect: () => {
                    if (attempt(() => mute(authorId), join))
                      toast({
                        text: `@${handle} has been ${relation.muted ? 'unmuted' : 'muted'}`,
                        action: undo(() => mute(authorId))
                      });
                  }
                },
                {
                  label: relation.blocked ? `Unblock @${handle}` : `Block @${handle}`,
                  icon: icon('block'),
                  onSelect: () =>
                    relation.blocked
                      ? attempt(() => block(authorId))
                      : confirm({
                          title: `Block @${handle}?`,
                          text: `They will be able to see your public posts, but will no longer be able to engage with them. @${handle} will also not be able to follow or message you, and you will not see notifications from them.`,
                          confirm: 'Block',
                          danger: true,
                          run: () => {
                            if (attempt(() => block(authorId), join)) toast(`@${handle} has been blocked`);
                          }
                        })
                },
                {
                  label: 'View post engagements',
                  icon: icon('views'),
                  onSelect: () => navigate(to.engagements(handle, post.id))
                },
                post.provenance === 'mirrored' && {
                  label: 'View original on X',
                  icon: icon('x'),
                  onSelect: () => viewOriginal(post.sourceUrl ?? postUrl(handle, post.id))
                },
                {
                  label: 'Report post',
                  icon: icon('flag'),
                  onSelect: () => {
                    if (me) report({ postId: post.id, accountId: authorId });
                    else attempt(() => undefined, join);
                  }
                },
                post.provenance !== 'mirrored' &&
                  !post.communityNote && {
                    label: 'Write Community Note',
                    icon: icon('people'),
                    onSelect: () => attempt(() => navigate(to.writeNote(post.id)), join)
                  }
              ]
        }
      />
      {asking && <ReplyControl post={post} onClose={() => setAsking(false)} />}
    </>
  );
}
