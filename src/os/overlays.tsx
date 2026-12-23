import { useLayoutEffect, useRef, useState } from 'react';
import { animate, AnimatePresence, motion, useMotionValue, useTransform } from 'framer-motion';
import { TriangleAlert } from 'lucide-react';
import { saving, slices } from '@/kernel/slice';
import { vfs } from '@/kernel/vfs';
import { usePlayer } from '@/world/player';
import { closeSheet, openApp, os, osUi } from './api';
import { trapTab, useFocusReturn } from '@/ui/focus';
import { OverlayHost } from './surface';
import { TabOnTop } from './tab-on-top';
import { usePan } from './shell/pan';
import { calm } from './shell/stage';

type SheetEntry = ReturnType<typeof osUi.get>['sheets'][number];

/** Bottom sheet: slides up, follows the finger on its handle, goes away on a flick down, Esc or a tap outside. */
function Sheet({ sheet }: { sheet: SheetEntry }): React.JSX.Element {
  const panel = useRef<HTMLDivElement>(null);
  const [height, setHeight] = useState(600);
  const y = useMotionValue(600);
  const dim = useTransform(y, [0, height], [1, 0]);
  const leaving = useRef(false);
  useFocusReturn(panel);

  useLayoutEffect(() => {
    const tall = panel.current?.offsetHeight ?? 600;
    setHeight(tall);
    if (calm()) return y.set(0);
    y.set(tall);
    const motion = animate(y, 0, { duration: 0.32, ease: [0.2, 0, 0, 1] });
    return () => motion.stop();
  }, [y]);

  const leave = (): void => {
    if (leaving.current) return;
    leaving.current = true;
    if (calm()) return closeSheet(sheet.id);
    animate(y, panel.current?.offsetHeight ?? 600, {
      duration: 0.2,
      ease: 'easeIn',
      onComplete: () => closeSheet(sheet.id)
    });
  };
  const pan = usePan({
    onStart: ({ axis }) => axis === 'y',
    onMove: ({ dy }) => y.set(dy > 0 ? dy : dy * 0.08),
    onEnd: ({ dy, vy }) => {
      if (dy > height * 0.35 || vy > 0.5) leave();
      else animate(y, 0, { type: 'spring', stiffness: 480, damping: 40 });
    }
  });

  return (
    <div
      className='@container absolute inset-0 z-[70] flex flex-col items-center justify-end overflow-hidden font-google'
      onKeyDown={(event) => {
        if (event.key === 'Escape') {
          event.stopPropagation();
          leave();
        }
        trapTab(event, panel.current);
      }}
    >
      <OverlayHost>
        <motion.div className='absolute inset-0 bg-black/50' style={{ opacity: dim }} onClick={leave} />
        <motion.div
          ref={panel}
          role='dialog'
          aria-modal
          tabIndex={-1}
          style={{ y }}
          className='relative flex max-h-[90%] w-full max-w-[640px] flex-col overflow-hidden rounded-t-[28px] bg-white text-neutral-900 outline-none dark:bg-[#1e1f24] dark:text-neutral-100'
        >
          <div
            {...pan}
            className='flex shrink-0 cursor-grab touch-none justify-center pt-3 pb-3 active:cursor-grabbing'
          >
            <span aria-hidden className='h-1 w-8 rounded-full bg-neutral-500/50' />
          </div>
          <div className='thin-scrollbar min-h-0 flex-1 overflow-y-auto overscroll-contain'>
            {sheet.render((value) => closeSheet(sheet.id, value))}
          </div>
        </motion.div>
      </OverlayHost>
    </div>
  );
}

/** The one thing the phone cannot keep to itself: from here on, closing the tab loses what happened since. */
function NotSaving(): React.JSX.Element | null {
  const problem = saving.use((s) => s.problem);
  const ready = usePlayer()?.setupComplete;
  const [seen, setSeen] = useState(0);
  if (!problem || problem.since === seen) return null;
  const since = new Date(problem.since).toLocaleTimeString('en-US', { timeStyle: 'short' });
  const button = 'rounded-full px-3 py-1.5 font-medium text-[#8c1d18] hover:bg-black/8 dark:text-[#f9dedc]';
  return (
    <div
      role='alert'
      className='absolute inset-x-3 top-10 z-[80] mx-auto max-w-[480px] rounded-[24px] bg-[#f9dedc] p-4 pb-2 font-google text-[14px] leading-5 text-[#410e0b] shadow-[0_4px_16px_rgb(0_0_0/.3)] dark:bg-[#8c1d18] dark:text-[#f9dedc]'
    >
      <p className='flex items-center gap-2.5 text-[15px] font-medium'>
        <TriangleAlert size={20} aria-hidden className='shrink-0' />
        {problem.full ? 'Your browser has no space left' : 'Your world is not being saved'}
      </p>
      <p className='mt-1.5'>
        {`What happened since ${since} exists only in this tab. Keep it open${problem.full ? ' and free up space on your device' : ''}. Saving is tried again every few seconds.`}
      </p>
      <div className='mt-1 flex flex-wrap justify-end gap-1'>
        <button className={button} onClick={() => setSeen(problem.since)}>
          Hide
        </button>
        {ready && (
          <button className={button} onClick={() => openApp('settings', '/data')}>
            Back up
          </button>
        )}
        <button className={button} onClick={() => void Promise.all([slices.flushAll(), vfs.flush()])}>
          Try again
        </button>
      </div>
    </div>
  );
}

/** System toasts and sheets, above whatever app is in front. */
export function SystemOverlays(): React.JSX.Element {
  const { toasts, sheets } = osUi.use((s) => ({ toasts: s.toasts, sheets: s.sheets }));
  const theme = os.use((s) => s.theme);
  return (
    <div className={`contents ${theme}`}>
      {sheets.map((sheet) =>
        sheet.page ? (
          <TabOnTop key={sheet.id} id={sheet.id} url={sheet.page} />
        ) : (
          <Sheet key={sheet.id} sheet={sheet} />
        )
      )}
      <NotSaving />
      <div
        aria-live='polite'
        className='pointer-events-none absolute inset-x-0 bottom-20 z-[80] flex flex-col items-center gap-2 px-6'
      >
        <AnimatePresence>
          {toasts.map(({ id, text, action }) => (
            <motion.div
              key={id}
              role='status'
              layout='position'
              initial={{ opacity: 0, y: 16, scale: 0.94 }}
              animate={{ opacity: 1, y: 0, scale: 1 }}
              exit={{ opacity: 0, scale: 0.96 }}
              transition={{ duration: 0.18 }}
              className='pointer-events-auto flex max-w-[380px] items-center gap-4 rounded-[24px] bg-[#e3e3e8] px-5 py-3 font-google text-[14px] leading-5 text-neutral-900 shadow-[0_4px_16px_rgb(0_0_0/.3)] dark:bg-[#33353c] dark:text-neutral-100'
            >
              <span className='min-w-0 break-words'>{text}</span>
              {action && (
                <button
                  className='-mr-1 shrink-0 font-medium text-blue-700 dark:text-blue-300'
                  onClick={() => {
                    action.run();
                    osUi.set((s) => void (s.toasts = s.toasts.filter((t) => t.id !== id)));
                  }}
                >
                  {action.label}
                </button>
              )}
            </motion.div>
          ))}
        </AnimatePresence>
      </div>
    </div>
  );
}
