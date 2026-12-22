import { setWhoCanReply } from '../../engine';
import { AUDIENCES } from '../compose/audiences';
import { useActions } from '../core/act';
import { Icon } from '../core/icons';
import { XDialog } from '../parts/dialog';
import type { Audience } from '../compose/model';
import type { XPost } from '../../engine';

/** "Change who can reply" on a post that is already out. */
export function ReplyControl({ post, onClose }: { post: XPost; onClose: () => void }): React.JSX.Element {
  const { attempt, toast } = useActions();
  return (
    <XDialog open onClose={onClose} label='Who can reply?' fill={false} className='w-80 py-4'>
      <h2 className='px-5 text-xl leading-6 font-bold'>Who can reply?</h2>
      <p className='mt-1 px-5 pb-2 text-(--x-dim)'>
        Choose who can reply to this post. Anyone mentioned can always reply.
      </p>
      {(Object.keys(AUDIENCES) as Audience[]).map((who) => (
        <button
          key={who}
          type='button'
          aria-pressed={who === post.whoCanReply}
          className='flex w-full items-center gap-3 px-5 py-3 text-left font-bold transition-colors hover:bg-(--x-hover)'
          onClick={() => {
            if (attempt(() => setWhoCanReply(post.id, who))) toast(AUDIENCES[who].note);
            onClose();
          }}
        >
          <span className='grid size-10 shrink-0 place-items-center rounded-full bg-(--x-accent) text-(--x-on-accent)'>
            <Icon name={AUDIENCES[who].icon} size={20} />
          </span>
          <span className='min-w-0 flex-1'>{AUDIENCES[who].label}</span>
          {who === post.whoCanReply && <Icon name='check' size={20} className='text-(--x-accent)' />}
        </button>
      ))}
    </XDialog>
  );
}
