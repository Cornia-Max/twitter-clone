import { useEffect } from 'react';
import cn from 'clsx';
import { ChevronRight, Phone, PhoneOff } from 'lucide-react';
import { SECOND, useNow } from '@/kernel/clock';
import { openSheet } from '@/os/api';
import { liveCall } from '@/world/autopilot/calls';
import type { LiveCall } from '@/world/autopilot/calls';

/* Green, on top of every app, for as long as Autopilot is on the phone. */

export const STRIP = 44;

let open = false;
/** Its call over everything, as phone calls are. */
export async function openLiveCall(): Promise<void> {
  if (open) return;
  open = true;
  liveCall.set((s) => void (s.watched = true));
  try {
    const { LiveCallScreen } = await import('./live');
    await openSheet((close) => <LiveCallScreen close={close} />);
  } finally {
    open = false;
    liveCall.set((s) => void (s.watched = false));
  }
}

export const lasts = (from: number, to: number): string => {
  const all = Math.max(0, Math.floor((to - from) / SECOND));
  return `${Math.floor(all / 60)}:${String(all % 60).padStart(2, '0')}`;
};

const DOING: Partial<Record<LiveCall['step'], (call: LiveCall) => string>> = {
  ringing: ({ bot, who }) => `${bot} picks up: ${who}`,
  dialing: ({ bot, who }) => `${bot} is calling ${who}`,
  menu: ({ bot, who }) => `${bot} is in the menu of ${who}`,
  queue: ({ bot, who }) => `${bot} waits in line at ${who}`,
  voicemail: ({ bot, who }) => `${bot} leaves ${who} a message`,
  ended: ({ bot, who }) => `${bot} hung up with ${who}`
};

/** Everything below the status bar moves down by this much. */
export const useStrip = (): number => liveCall.use((s) => ({ height: s.call ? STRIP : 0 })).height;

export function CallStrip({ top }: { top: string }): React.JSX.Element | null {
  const { call, watched } = liveCall.use((s) => ({ call: s.call, watched: s.watched }));
  const now = useNow(SECOND);
  // The Phone app asks for it, too.
  useEffect(() => {
    if (watched && call) void openLiveCall();
  }, [watched, call]);
  if (!call) return null;
  const Icon = call.step === 'ended' ? PhoneOff : Phone;
  return (
    <button
      type='button'
      data-call-strip
      onClick={() => void openLiveCall()}
      style={{ top, height: STRIP }}
      className={cn(
        'absolute inset-x-0 z-[54] flex items-center gap-2.5 bg-[#146c2e] px-4 text-left font-google text-[15px] font-medium text-white',
        'outline-none focus-visible:ring-2 focus-visible:ring-white focus-visible:ring-inset'
      )}
    >
      <Icon size={17} strokeWidth={2.3} className='shrink-0' aria-hidden />
      <span className='min-w-0 flex-1 truncate'>
        {DOING[call.step]?.(call) ?? `${call.bot} is talking to ${call.who.replace(/^Maybe: /, '')}`}
      </span>
      {call.connectedAt && (
        <span className='shrink-0 tabular-nums'>{lasts(call.connectedAt, call.endedAt ?? now)}</span>
      )}
      <ChevronRight size={18} className='-mr-1 shrink-0' aria-hidden />
    </button>
  );
}
