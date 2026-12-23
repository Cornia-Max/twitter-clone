import { useState } from 'react';
import { X } from 'lucide-react';
import { SimMark } from '@/ui/sim-mark';
import { APP_STORE, downAt, heldUp, levers, linesAt } from '@/world/levers';
import type { Hold } from '@/world/levers';

/*
 * What a page shows while somebody holds back what it stands on: nothing at all when the net, the machines or the name
 * are gone, and otherwise the line its own company has put above it.
 */

export interface HeldPage {
  /** Chrome's word for a site that does not come up. */
  code?: string;
  /** An app that is gone from the App Store. */
  app?: Hold;
  /** What the company of this site tells its users. */
  line?: Hold;
}

export function useHeldPage(url: string): HeldPage {
  levers.use((s) => s.holds);
  const { hostname = '', pathname = '' } = URL.parse(url) ?? {};
  const code = downAt(hostname);
  if (code) return { code };
  if (hostname === 'apps.apple.com') {
    const app = heldUp('ios_app', APP_STORE[/\/id(\d+)/.exec(pathname)?.[1] ?? ''] ?? '');
    return app && app.mode !== 'review' ? { app } : {};
  }
  // A sign-in page says it at the button itself.
  return {
    line: linesAt(hostname).find(
      ({ grip }) => grip !== 'safe_browsing' && !(grip === 'sign_in' && /log-?in|sign/.test(pathname))
    )
  };
}

export function HeldLine({ hold }: { hold: Hold }): React.JSX.Element | null {
  const [closed, setClosed] = useState(false);
  if (closed) return null;
  return (
    <div
      role='status'
      className='flex shrink-0 items-start gap-2 border-b border-black/10 bg-[#fff8e1] px-4 py-2.5 font-google text-[13.5px] leading-[19px] text-[#1f1f1f] dark:border-white/10 dark:bg-[#33290f] dark:text-[#f3e7c6]'
    >
      <p className='min-w-0 flex-1'>
        {hold.answer?.text} <SimMark provenance='simulated' />
      </p>
      <button
        type='button'
        aria-label='Close this line'
        onClick={() => setClosed(true)}
        className='-m-2 p-2.5'
      >
        <X size={16} />
      </button>
    </div>
  );
}

/** The App Store on the web, for an app Apple has taken out. */
export function AppGone({ hold }: { hold: Hold }): React.JSX.Element {
  return (
    <div
      data-page-title='App Store'
      className='flex h-full flex-col items-center justify-center overflow-y-auto bg-white px-8 text-center font-sans text-[#1d1d1f] dark:bg-black dark:text-[#f5f5f7]'
    >
      <h1 className='text-[28px] leading-8 font-semibold'>App Not Available</h1>
      <p className='mt-3 max-w-sm text-[17px] leading-6 text-[#6e6e73] dark:text-[#a1a1a6]'>
        This app is currently not available in your country or region.
      </p>
      <p className='mt-6 max-w-sm text-[13px] leading-5 text-[#6e6e73] dark:text-[#a1a1a6]'>
        {hold.thing}. {hold.answer && <>“{hold.answer.text}” </>}
        <SimMark provenance='simulated' />
      </p>
    </div>
  );
}
