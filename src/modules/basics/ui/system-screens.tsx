import { openSheet, osUi } from '@/os/api';
import { dismissNotifications, notify } from '@/world/comms';
import { hangUp, onShowCall, silenceRinger } from '../engine/calls/calls';
import { callNow } from '../engine/calls/state';
import { ringing } from '../engine/clock/clocks';
import { shownAt } from '../engine/directory';
import type { Unsubscribe } from '@/contracts/common';

let calling = false;
/** The call lies over everything, also over the lock screen and full-screen apps. */
async function showCall(): Promise<void> {
  if (calling) return;
  calling = true;
  dismissNotifications((n) => n.appId === 'phone' && n.group === 'call:now');
  try {
    const { default: CallScreen } = await import('./phone/call-screen');
    await openSheet((close) => <CallScreen close={close} />);
  } finally {
    calling = false;
  }
  const { call } = callNow.get();
  if (!call || call.phase === 'ended') return;
  // Put away with Back while it goes on: it can be reached from the shade and from the Phone app.
  callNow.set((s) => void (s.minimized = true));
  const incoming = call.phase === 'incoming';
  if (incoming) silenceRinger();
  notify({
    appId: 'phone',
    title: shownAt(call.number).name,
    body: incoming ? 'Incoming call' : 'Ongoing call',
    path: '/call',
    group: 'call:now',
    silent: true,
    ongoing: true,
    actions: [{ id: 'end', label: incoming ? 'Decline' : 'Hang up' }]
  });
}

let alarming = false;
async function showRinging(): Promise<void> {
  if (alarming || !ringing.get().now.length) return;
  alarming = true;
  try {
    const { default: RingScreen } = await import('./clock/ring-screen');
    await openSheet((close) => <RingScreen close={close} />);
  } finally {
    alarming = false;
  }
}

export function startSystemScreens(): Unsubscribe[] {
  onShowCall(() => void showCall());
  return [
    ringing.subscribe((now, before) => {
      if (now.now.length > before.now.length) void showRinging();
    }),
    callNow.subscribe(({ call }, { call: before }) => {
      if (before && (!call || (call.phase === 'ended' && before.phase !== 'ended')))
        dismissNotifications((n) => n.appId === 'phone' && n.group === 'call:now');
    }),
    // A phone that is switched off drops the line.
    osUi.subscribe(({ off }, before) => {
      if (off && !before.off) hangUp();
    })
  ];
}
