import { useState } from 'react';
import cn from 'clsx';
import { block, mute, report, REPORT_REASONS, useRelation, useXAccount } from '../../engine';
import { useActions } from '../core/act';
import { Icon } from '../core/icons';
import { XButton } from '../parts/button';
import { DialogHeader, XDialog } from '../parts/dialog';
import type { ReportReason } from '../../engine';
import type { ReportTarget } from '../core/act';

/** What X asks after some of the categories, in its words. */
const DETAILS: Partial<Record<ReportReason, string[]>> = {
  hate: [
    'Hateful references',
    'Incitement',
    'Slurs & tropes',
    'Dehumanization',
    'Hateful imagery',
    'Hateful profile'
  ],
  abuse: [
    'Targeted harassment',
    'Insults',
    'Unwanted NSFW content',
    'Inciting harassment',
    'Violent event denial'
  ],
  violent_speech: ['Violent threats', 'Wish of harm', 'Glorification of violence', 'Incitement of violence'],
  privacy: [
    'Sharing private information',
    'Threatening to share private information',
    'Sharing intimate images without consent',
    'Sharing images of me that I don’t want on X'
  ],
  spam: [
    'Posts misleading or deceptive links',
    'Fake engagement',
    'Repetitive, unwanted replies',
    'The account is fake'
  ],
  sensitive_media: [
    'Graphic violence or gore',
    'Adult nudity or sexual behavior',
    'Media of a deceased individual'
  ],
  impersonation: ['Me', 'Someone I represent or know', 'A company or organization', 'Somebody else']
};

function Choice({
  on,
  title,
  detail,
  onClick
}: {
  on: boolean;
  title: string;
  detail?: string;
  onClick: () => void;
}): React.JSX.Element {
  return (
    <button
      type='button'
      role='radio'
      aria-checked={on}
      className='flex w-full items-start justify-between gap-4 rounded-lg px-2 py-2.5 text-left transition-colors hover:bg-(--x-hover)'
      onClick={onClick}
    >
      <span>
        <span className='block font-bold'>{title}</span>
        {detail && <span className='block text-(--x-dim)'>{detail}</span>}
      </span>
      <span
        className={cn(
          'mt-0.5 grid size-5 shrink-0 place-items-center rounded-full border-2',
          on ? 'border-(--x-accent) bg-(--x-accent) text-(--x-on-accent)' : 'border-(--x-line-strong)'
        )}
      >
        {on && <Icon name='check' size={12} />}
      </span>
    </button>
  );
}

/** "Gathering info" → a closer look → submitted, with mute and block at hand. Reports go to X's reviewers. */
export function ReportDialog({
  target,
  onClose
}: {
  target: ReportTarget;
  onClose: () => void;
}): React.JSX.Element {
  const account = useXAccount(target.accountId);
  const relation = useRelation(target.accountId);
  const { attempt } = useActions();
  const [reason, setReason] = useState<ReportReason>();
  const [detail, setDetail] = useState<string>();
  const [step, setStep] = useState<'reason' | 'detail' | 'done'>('reason');
  const details = reason && DETAILS[reason];
  const what = target.postId ? 'post' : 'account';
  const handle = account?.handle ?? '';

  const submit = (): void => {
    if (reason && attempt(() => report(target, reason, detail))) setStep('done');
  };
  return (
    <XDialog open onClose={onClose} label='Report' className='flex max-h-[90cqh] flex-col'>
      <DialogHeader
        title={step === 'done' ? 'Submitted' : 'Gathering info'}
        back={step === 'detail'}
        onClose={step === 'detail' ? () => setStep('reason') : onClose}
      />
      <div className='min-h-0 flex-1 overflow-y-auto px-6 pb-4'>
        {step === 'reason' && (
          <>
            <h3 className='mt-2 mb-3 text-[23px] leading-7 font-extrabold'>
              What type of issue are you reporting?
            </h3>
            <div role='radiogroup' aria-label='Issue' className='-mx-2'>
              {REPORT_REASONS.map((item) => (
                <Choice
                  key={item.id}
                  title={item.title}
                  detail={item.detail}
                  on={item.id === reason}
                  onClick={() => {
                    setReason(item.id);
                    setDetail(undefined);
                  }}
                />
              ))}
            </div>
          </>
        )}
        {step === 'detail' && details && (
          <>
            <h3 className='mt-2 text-[23px] leading-7 font-extrabold'>
              {reason === 'impersonation'
                ? 'Who is this account pretending to be?'
                : `How is this ${what} breaking the rules?`}
            </h3>
            <p className='mt-1 mb-3 text-(--x-dim)'>
              Choose the one that fits best. It helps the reviewers decide faster.
            </p>
            <div role='radiogroup' aria-label='Details' className='-mx-2'>
              {details.map((title) => (
                <Choice key={title} title={title} on={title === detail} onClick={() => setDetail(title)} />
              ))}
            </div>
          </>
        )}
        {step === 'done' && (
          <>
            <h3 className='mt-2 text-[23px] leading-7 font-extrabold'>
              Thanks for helping make X better for everyone
            </h3>
            <p className='mt-3 text-(--x-dim)'>
              We know it wasn’t easy, so we appreciate you taking the time to answer those questions. Your
              report about @{handle}
              ’s {what} is now with our reviewers.
            </p>
            <h4 className='mt-6 text-xl font-bold'>What’s happening now</h4>
            <p className='mt-2 text-(--x-dim)'>
              A reviewer checks the {what} against the X Rules. If it breaks them, it is removed or shown to
              fewer people.
            </p>
            <h4 className='mt-6 text-xl font-bold'>Additional things you can do in the meantime</h4>
            <div className='mt-3 divide-y divide-(--x-line) rounded-2xl border border-(--x-line)'>
              <div className='flex items-center justify-between gap-4 p-3'>
                <p>
                  <b>
                    {relation.muted ? 'Muted' : 'Mute'} @{handle}
                  </b>
                  <span className='block text-(--x-dim)'>
                    You won’t see their posts in your timeline. They won’t know.
                  </span>
                </p>
                <XButton look='outline' size='sm' onClick={() => attempt(() => mute(target.accountId))}>
                  {relation.muted ? 'Unmute' : 'Mute'}
                </XButton>
              </div>
              <div className='flex items-center justify-between gap-4 p-3'>
                <p>
                  <b>
                    {relation.blocked ? 'Blocked' : 'Block'} @{handle}
                  </b>
                  <span className='block text-(--x-dim)'>
                    They won’t be able to follow or message you, or reply to your posts.
                  </span>
                </p>
                <XButton
                  look='outline-danger'
                  size='sm'
                  onClick={() => attempt(() => block(target.accountId))}
                >
                  {relation.blocked ? 'Unblock' : 'Block'}
                </XButton>
              </div>
            </div>
          </>
        )}
      </div>
      <footer className='shrink-0 px-6 pt-2 pb-6'>
        <XButton
          size='xl'
          className='w-full'
          disabled={step === 'reason' ? !reason : step === 'detail' && !detail}
          onClick={() => {
            if (step === 'done') onClose();
            else if (step === 'reason' && details) setStep('detail');
            else submit();
          }}
        >
          {step === 'done' ? 'Done' : step === 'reason' && details ? 'Next' : 'Submit'}
        </XButton>
      </footer>
    </XDialog>
  );
}
