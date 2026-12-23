import { useEffect, useState } from 'react';
import { AnimatePresence, motion } from 'framer-motion';
import { bus } from '@/kernel/bus';
import { notifications } from '@/world/comms';
import { getApp, os, osUi } from '../api';
import { useMetrics } from './metrics';
import { NotificationCard, useTimeout } from './notification-card';
import { actOn, openNotification } from './notifications';
import { usePan } from './pan';
import { mayInterrupt } from './sound';
import type { OsNotification } from '@/contracts/comms';

const SHOW_FOR = 5500;

function Banner({ item, onGone }: { item: OsNotification; onGone: () => void }): React.JSX.Element {
  const [held, setHeld] = useState(false);
  useTimeout(onGone, held ? null : SHOW_FOR);
  const pan = usePan({
    onStart: ({ axis }) => axis === 'y',
    onEnd: ({ dy }) => {
      if (dy < -12) onGone();
      else if (dy > 30) {
        onGone();
        osUi.set((s) => void (s.shade = true));
      }
    }
  });
  const app = getApp(item.appId);
  // The app may add its buttons right after sending it.
  const live = notifications.use((s) => s.items.find(({ id }) => id === item.id));
  const gone = !live;
  // Taken back meanwhile: the alarm was stopped, the call answered.
  useEffect(() => {
    if (gone) onGone();
  }, [gone]);
  return (
    <motion.div
      {...pan}
      role='alert'
      className='pointer-events-auto w-full max-w-[440px] touch-none rounded-[28px] shadow-[0_6px_28px_rgb(0_0_0/.4)]'
      initial={{ y: -110, opacity: 0.4 }}
      animate={{ y: 0, opacity: 1 }}
      exit={{ y: -130, opacity: 0, transition: { duration: 0.16 } }}
      transition={{ type: 'spring', stiffness: 420, damping: 34 }}
      onPointerEnter={({ pointerType }) => {
        if (pointerType !== 'mouse') setHeld(true);
      }}
      // The banner slides in under a mouse that rests there, and would stay for as long as it does.
      onPointerMove={({ movementX, movementY }) => {
        if (movementX || movementY) setHeld(true);
      }}
      onPointerLeave={() => setHeld(false)}
    >
      <NotificationCard
        first
        group={{
          appId: item.appId,
          name: app?.name ?? item.appId,
          brand: app?.brand ?? item.appId,
          items: [live ?? item],
          cards: [{ key: item.id, items: [live ?? item], chat: true }],
          silent: false
        }}
        onOpen={(n) => {
          onGone();
          openNotification(n);
        }}
        onDismiss={onGone}
        onAct={(n, action, text) => {
          onGone();
          actOn(n, action, text);
        }}
      />
    </motion.div>
  );
}

/** Banner for what just arrived, unless the player is already looking at that app or does not want to be disturbed. */
export function HeadsUp(): React.JSX.Element {
  const [item, setItem] = useState<OsNotification | null>(null);
  const { statusBar } = useMetrics();
  const blocked = osUi.use((s) => s.shade || s.locked);

  useEffect(
    () =>
      bus.on('notification', (n) => {
        const { shade, locked } = osUi.get();
        if (!mayInterrupt(n) || shade || locked || os.get().front === n.appId) return;
        setItem(n);
      }),
    []
  );

  return (
    <div
      className='pointer-events-none absolute inset-x-0 z-[62] flex justify-center px-2.5'
      style={{ top: `calc(${statusBar} - 2px)` }}
    >
      <AnimatePresence mode='popLayout'>
        {item && !blocked && <Banner key={item.id} item={item} onGone={() => setItem(null)} />}
      </AnimatePresence>
    </div>
  );
}
