import { useState } from 'react';
import { openUrl, os, toast } from '@/os/api';
import { LivePage } from '@/ui/live-page';
import type { ReactNode } from 'react';

const BLOCKED: Record<string, string> = {
  'sign-in': 'Sign in from our own pages, not from this copy of the real one',
  download: 'Files cannot be downloaded from a copy of the real page'
};

/**
 * A page of the real website, for everything a product shows that is not the player's own: landing pages, documentation,
 * rankings. Links to `inside` addresses stay in our product, the rest opens like any link.
 */
export function RealPage({
  url,
  inside,
  navigate,
  otherwise
}: {
  url: string;
  /** The address inside our product a real link leads to, or null when it is not ours. */
  inside: (target: URL) => string | null;
  navigate: (to: string) => void;
  /** Shown when the real page cannot be had. */
  otherwise?: ReactNode;
}): React.JSX.Element {
  const theme = os.use((s) => s.theme);
  const [answer, setAnswer] = useState<{ url: string; ok: boolean }>();
  const state = answer?.url === url ? answer : undefined;

  return (
    <div className='relative h-full'>
      <LivePage
        url={url}
        theme={theme}
        className='h-full'
        onMessage={(message) => {
          if (message.type === 'mirror:loaded') setAnswer({ url, ok: !message.error });
          else if (message.type === 'mirror:blocked')
            toast(BLOCKED[message.reason] ?? 'This form cannot be sent from a copy of the real page');
          else if (message.type === 'mirror:navigate') {
            const target = new URL(message.url, url);
            const own = inside(target);
            if (own) navigate(own);
            else openUrl(target.href, { newTab: message.newTab });
          }
        }}
      />
      {/* On top instead of in its place, so that a page that was only slow can still appear. */}
      {state?.ok === false && otherwise && <div className='absolute inset-0'>{otherwise}</div>}
    </div>
  );
}
