import { useState } from 'react';
import { Bot, CreditCard, HardDrive, Newspaper, SquarePlus } from 'lucide-react';
import { SimMark } from '@/ui/sim-mark';
import { Frame, Point } from '../frame';
import { Restore } from './restore';
import type { StepProps } from '../frame';

/** The two circles of the boot screen. */
const Mark = (): React.JSX.Element => (
  <svg viewBox='0 0 62 34' width='58' height='32' aria-hidden>
    <circle cx='17' cy='17' r='16' fill='currentColor' />
    <circle cx='45' cy='17' r='15' fill='none' stroke='currentColor' strokeWidth='2' />
  </svg>
);

/** Safari on an iPhone, not started from the home screen. */
const inSafari = (): boolean =>
  /iP(hone|od)/.test(navigator.userAgent) && !matchMedia('(display-mode: standalone)').matches;

export function Welcome({ next }: StepProps): React.JSX.Element {
  const [restoring, setRestoring] = useState(false);
  if (restoring) return <Restore back={() => setRestoring(false)} />;
  return (
    <Frame
      icon={<Mark />}
      title='Welcome to Mirrorworld'
      lead='A private simulation of the world, with you as the only real person in it.'
      secondary={{ label: 'Load a saved world', onClick: () => setRestoring(true) }}
      primary={{ label: 'Get started' }}
      onSubmit={next}
    >
      <ul className='flex flex-col gap-6'>
        {inSafari() && (
          <Point icon={<SquarePlus size={24} />} title='Best from your home screen'>
            Tap Share in Safari, then Add to Home Screen, and start it from there: it fills the whole screen.
            Do it before you go on: iPhones keep that one apart from the one in Safari, and Safari erases a
            world that was not opened for seven days.
          </Point>
        )}
        <Point icon={<Bot size={24} />} title='Everyone else is played by AI'>
          Claude plays real companies and public figures next to invented people. Whatever it says in a real
          name carries this mark: <SimMark provenance='simulated' className='mx-0.5' /> They never said it.
        </Point>
        <Point icon={<Newspaper size={24} />} title='Real things stay real'>
          News, posts, prices and weather from the outside are shown unaltered, with a link to their source.
        </Point>
        <Point icon={<CreditCard size={24} />} title='Never enter a real password or card'>
          Every sign-up, bank and shop on this phone is make-believe. This is not X, Google or Chase, and none
          of them has anything to do with it. Real card numbers are refused.
        </Point>
        <Point icon={<HardDrive size={24} />} title='It stays in this browser'>
          There is no account and no copy on a server. The phone keeps a second copy in this browser and
          offers you a file of your world. What the characters need to know goes to Anthropic with your own
          key.
        </Point>
      </ul>
    </Frame>
  );
}
