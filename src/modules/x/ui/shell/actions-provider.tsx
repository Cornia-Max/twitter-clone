import { useCallback, useEffect, useMemo, useState } from 'react';
import { Overlay } from '@/os/surface';
import cn from 'clsx';
import { myId, XError } from '../../engine';
import { ActionsContext } from '../core/act';
import { Icon } from '../core/icons';
import { to } from '../core/routes';
import { motion, useXClass } from '../core/theme';
import { XButton } from '../parts/button';
import { ConfirmDialog, XDialog } from '../parts/dialog';
import { ReportDialog } from './report-dialog';
import type { ReactNode } from 'react';
import type { SurfaceProps } from '@/contracts/module';
import type { ConfirmPrompt, JoinPrompt, ReportTarget, XActions, XToast } from '../core/act';

const TOAST_MS = 5000;
const JOIN: JoinPrompt = {
  icon: 'x',
  title: 'Join the conversation on X.',
  text: 'Sign up so you can follow people, post and never miss what’s happening.'
};
const TONES = { like: 'text-(--x-like)', repost: 'text-(--x-repost)', accent: 'text-(--x-accent)' };

/** Toasts, confirmations, reports and the "join X" card: one of each for the whole window. */
export function ActionsProvider({
  navigate,
  raised,
  children
}: {
  navigate: SurfaceProps['navigate'];
  /** Leaves room for the bottom tabs. */
  raised: boolean;
  children: ReactNode;
}): React.JSX.Element {
  const theme = useXClass();
  const [shown, setShown] = useState<XToast & { key: number }>();
  const [prompt, setPrompt] = useState<ConfirmPrompt>();
  const [target, setTarget] = useState<ReportTarget>();
  const [join, setJoin] = useState<JoinPrompt>();

  const toast = useCallback(
    (next: XToast | string) =>
      setShown((old) => ({
        ...(typeof next === 'string' ? { text: next } : next),
        key: (old?.key ?? 0) + 1
      })),
    []
  );
  useEffect(() => {
    if (!shown) return;
    const timer = setTimeout(() => setShown(undefined), TOAST_MS);
    return () => clearTimeout(timer);
  }, [shown]);

  const actions = useMemo<XActions>(
    () => ({
      toast,
      confirm: setPrompt,
      report: setTarget,
      attempt: (run, asked) => {
        if (!myId()) {
          setJoin(asked ?? JOIN);
          return false;
        }
        try {
          const result = run();
          // Some commands answer with X's refusal instead of throwing it.
          if (result && typeof result === 'object' && 'ok' in result && result.ok === false) {
            toast('message' in result ? String(result.message) : 'That didn’t work. Try again.');
            return false;
          }
          return true;
        } catch (error) {
          if (!(error instanceof XError)) throw error;
          toast(error.message);
          return false;
        }
      }
    }),
    [toast]
  );

  return (
    <ActionsContext value={actions}>
      {children}
      {prompt && (
        <ConfirmDialog
          open
          title={prompt.title}
          text={prompt.text}
          confirm={prompt.confirm}
          cancel={prompt.cancel}
          danger={prompt.danger}
          onCancel={() => setPrompt(undefined)}
          onConfirm={() => {
            setPrompt(undefined);
            prompt.run?.();
          }}
        />
      )}
      {target && <ReportDialog target={target} onClose={() => setTarget(undefined)} />}
      {join && (
        <XDialog
          open
          onClose={() => setJoin(undefined)}
          label={join.title}
          fill={false}
          className='w-[400px] max-w-full p-8 pt-10'
        >
          <Icon name={join.icon} size={40} className={cn('mb-6', join.tone && TONES[join.tone])} />
          <h2 className='text-[27px] leading-8 font-extrabold text-balance'>{join.title}</h2>
          <p className='mt-2 text-(--x-dim)'>{join.text}</p>
          <div className='mt-7 flex flex-col gap-4'>
            <XButton
              look='accent'
              size='xl'
              onClick={() => {
                setJoin(undefined);
                navigate(to.signup);
              }}
            >
              Sign up
            </XButton>
            <XButton
              look='outline-accent'
              size='xl'
              onClick={() => {
                setJoin(undefined);
                navigate(to.login);
              }}
            >
              Log in
            </XButton>
          </div>
        </XDialog>
      )}
      {shown && (
        <Overlay>
          <div
            className={cn(
              'pointer-events-none! absolute inset-x-0 flex justify-center px-4',
              raised ? 'bottom-[72px]' : 'bottom-8'
            )}
          >
            <div
              key={shown.key}
              role='status'
              className={cn(
                theme,
                motion.toast,
                'pointer-events-auto flex min-h-11 max-w-[600px] items-center gap-6 rounded-[4px] bg-(--x-accent)! px-4 py-3 text-(--x-on-accent)!'
              )}
            >
              <span>{shown.text}</span>
              {shown.action && (
                <button
                  type='button'
                  className='shrink-0 font-bold hover:underline'
                  onClick={() => {
                    shown.action?.run();
                    setShown(undefined);
                  }}
                >
                  {shown.action.label}
                </button>
              )}
            </div>
          </div>
        </Overlay>
      )}
    </ActionsContext>
  );
}
