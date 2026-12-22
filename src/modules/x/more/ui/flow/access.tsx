import { useState } from 'react';
import { fullDate } from '@/ui/format';
import { accountById, appealCase, RULES, storedPost, useMyCases, usePostingBlock } from '../../../engine';
import { Empty, Field, Icon, PageHeader, PostContent, useActions, XButton } from '../../../ui';
import { Card } from '../parts';
import type { ModerationCase, Sanction } from '../../../engine';

const WHAT: Record<Sanction, string> = {
  none: 'No violation',
  limited: 'Your post is shown to fewer people',
  removed: 'Your post was removed',
  lock_12h: 'Your account was locked for 12 hours',
  lock_7d: 'Your account was locked for 7 days',
  suspended: 'Your account was suspended'
};

/** What X decided about the account, and the way to appeal it. */
export default function Access(): React.JSX.Element {
  const cases = useMyCases().filter(({ decision }) => decision && decision.sanction !== 'none');
  const block = usePostingBlock();
  return (
    <>
      <PageHeader title='Account access' />
      {block && (
        <div className='border-b border-(--x-line) p-4'>
          <h2 className='text-[23px] leading-7 font-extrabold'>
            {block.permanent ? 'Your account is suspended' : 'Your account has been locked'}
          </h2>
          <p className='mt-2'>{block.message}</p>
          {block.until && (
            <p className='mt-1 text-(--x-dim)'>You get full access back on {fullDate(block.until)}.</p>
          )}
        </div>
      )}
      <div className='flex flex-col gap-4 p-4'>
        {cases.map((item) => (
          <Decision key={item.id} item={item} />
        ))}
      </div>
      {!cases.length && !block && (
        <Empty title='Your account is in good standing'>
          If X ever takes action on a post or your account, the decision and the way to appeal it are here.
        </Empty>
      )}
    </>
  );
}

function Decision({ item }: { item: ModerationCase }): React.JSX.Element {
  const { attempt, toast } = useActions();
  const [writing, setWriting] = useState(false);
  const [text, setText] = useState('');
  const { decision, appeal, status } = item;
  const post = storedPost(item.postId);
  const author = accountById(post?.authorId);
  if (!decision) return <></>;
  const rule = decision.rule !== 'none' && RULES[decision.rule];
  return (
    <Card>
      <p className='flex items-start gap-2 font-bold'>
        <Icon name='flag' size={20} className='shrink-0 text-(--x-danger)' /> {WHAT[decision.sanction]}
      </p>
      <p className='mt-1 text-[13px] text-(--x-dim)'>
        {fullDate(decision.at)}
        {rule && ` · Rule: ${rule}`}
      </p>
      {post && author && (
        <div className='mt-3 rounded-2xl border border-(--x-line) p-3'>
          <PostContent post={post} author={author} />
        </div>
      )}
      <p className='mt-3'>{decision.explanation}</p>
      {status === 'decided' && !writing && (
        <XButton look='outline' className='mt-4' onClick={() => setWriting(true)}>
          Appeal this decision
        </XButton>
      )}
      {status === 'decided' && writing && (
        <form
          className='mt-4 flex flex-col gap-3'
          onSubmit={(event) => {
            event.preventDefault();
            if (attempt(() => appealCase(item.id, text)))
              toast('Your appeal was sent. We’ll notify you when it’s decided.');
          }}
        >
          <Field
            label='Why was this decision wrong?'
            value={text}
            onText={setText}
            rows={4}
            counter={1000}
            hint='A reviewer looks at the post again, together with what you write.'
          />
          <span className='flex gap-2'>
            <XButton type='submit' disabled={text.trim().length < 10}>
              Submit appeal
            </XButton>
            <XButton look='outline' onClick={() => setWriting(false)}>
              Cancel
            </XButton>
          </span>
        </form>
      )}
      {appeal && (
        <p className='mt-4 rounded-xl bg-(--x-card) px-4 py-3'>
          {appeal.outcome === 'granted'
            ? 'Your appeal was granted. The decision has been reversed.'
            : appeal.outcome === 'denied'
              ? 'Your appeal was denied. This decision is final.'
              : 'Your appeal is being reviewed.'}
        </p>
      )}
      {!appeal && status === 'final' && <p className='mt-3 text-(--x-dim)'>This decision is final.</p>}
    </Card>
  );
}
