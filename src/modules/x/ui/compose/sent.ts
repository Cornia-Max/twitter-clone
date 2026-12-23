import { isOnline } from '@/os/api';
import { useMe } from '../../engine';
import { useActions } from '../core/act';
import { useNav } from '../core/nav';
import { to } from '../core/routes';
import { sendTime } from './send-time';
import type { XPost } from '../../engine';
import type { Composer } from './model';

/** The Post button of a composer, wherever it is drawn. */
export function useSend(
  composer: Composer,
  onSent?: (posts: XPost[]) => void
): { label: string; send: () => void } {
  const me = useMe();
  const { navigate } = useNav();
  const { attempt, toast } = useActions();
  const { scheduledFor, segments, replyTo } = composer;
  return {
    label: scheduledFor ? 'Schedule' : segments.length > 1 ? 'Post all' : replyTo ? 'Reply' : 'Post',
    send: () => {
      if (!composer.ready || !me) return;
      if (!isOnline()) {
        composer.keep();
        composer.reset();
        toast({
          text: 'You’re offline. Your post was saved to your drafts.',
          action: { label: 'View', run: () => navigate(to.drafts) }
        });
        return onSent?.([]);
      }
      attempt(() => {
        const sent = composer.send();
        composer.reset();
        const [first] = sent;
        toast(
          scheduledFor
            ? {
                text: `Your post will be sent on ${sendTime(scheduledFor)}`,
                action: { label: 'View', run: () => navigate(to.scheduled) }
              }
            : {
                text: sent.length > 1 ? 'Your posts were sent.' : 'Your post was sent.',
                action: first && { label: 'View', run: () => navigate(to.post(me.handle, first.id)) }
              }
        );
        onSent?.(sent);
      });
    }
  };
}
