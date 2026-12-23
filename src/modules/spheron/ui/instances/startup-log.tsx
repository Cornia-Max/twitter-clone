import { useEffect, useLayoutEffect, useRef, useState } from 'react';
import { containerVolume } from '@/contracts/runtime';
import { vfs } from '@/kernel/vfs';
import { LOG } from '../../engine/startup';
import { logView } from '../../engine/log-view';
import type { Id } from '@/contracts/common';

/** What the script has printed so far, read from the disk of the machine. Nobody has to log in to see where it is. */
export function StartupLog({ machine }: { machine: Id }): React.JSX.Element | null {
  const [text, setText] = useState('');
  const pane = useRef<HTMLPreElement>(null);
  /** Whoever scrolls up to read is left there. */
  const follows = useRef(true);
  useEffect(() => {
    let alive = true;
    let waiting: ReturnType<typeof setTimeout> | undefined;
    const volume = containerVolume(machine);
    const load = (): void => {
      waiting = undefined;
      void vfs.readText(volume, LOG).then(
        (value) => alive && setText(logView(value)),
        () => alive && setText('')
      );
    };
    load();
    const stop = vfs.watch(volume, (paths) => {
      if (paths.includes(LOG)) waiting ??= setTimeout(load, 400);
    });
    return () => {
      alive = false;
      clearTimeout(waiting);
      stop();
    };
  }, [machine]);
  useLayoutEffect(() => {
    if (follows.current && pane.current) pane.current.scrollTop = pane.current.scrollHeight;
  }, [text]);
  if (!text) return null;
  return (
    <pre
      ref={pane}
      role='log'
      aria-label='Output of the startup script'
      aria-live='off'
      tabIndex={0}
      onScroll={({ currentTarget: { scrollHeight, scrollTop, clientHeight } }) =>
        void (follows.current = scrollHeight - scrollTop - clientHeight < 24)
      }
      className='mt-3 max-h-72 overflow-auto border border-(--hair) bg-(--inner) p-3 font-mono text-[11px] leading-4 break-words whitespace-pre-wrap'
    >
      {text}
    </pre>
  );
}
