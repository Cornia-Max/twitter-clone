import { useLayoutEffect, useRef, useState } from 'react';
import { animate, AnimatePresence, motion, useMotionValue, useTransform } from 'framer-motion';
import { closeSheet, os, osUi } from './api';
import { trapTab, useFocusReturn } from '@/ui/focus';
import { OverlayHost } from './surface';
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

/** System toasts and sheets, above whatever app is in front. */
export function SystemOverlays(): React.JSX.Element {
  const { toasts, sheets } = osUi.use((s) => ({ toasts: s.toasts, sheets: s.sheets }));
  const theme = os.use((s) => s.theme);
  return (
    <div className={`contents ${theme}`}>
      {sheets.map((sheet) => (
        <Sheet key={sheet.id} sheet={sheet} />
      ))}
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
