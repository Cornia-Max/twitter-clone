import { useEffect } from 'react';
import { tryService } from '@/kernel/services';
import { useMaterial } from '@/modules/settings/shared/theme';
import { checkBirthday } from './birthday';
import { setup, stepAfter } from './state';
import { About } from './steps/about';
import { Capital } from './steps/capital';
import { ClaudeKey } from './steps/claude';
import { Google } from './steps/google';
import { Location } from './steps/location';
import { Pin } from './steps/pin';
import { Ready } from './steps/ready';
import { Sim } from './steps/sim';
import { Welcome } from './steps/welcome';
import type { Step } from './state';

/** The first question without a usable answer that lies before `step`. */
function missingBefore(step: Step): Step | null {
  const { place, firstName, birth, phone } = setup.get();
  const order: [Step, boolean][] = [
    ['location', Boolean(place)],
    ['about', Boolean(firstName.trim()) && checkBirthday(birth).ok],
    ['sim', Boolean(phone)]
  ];
  if (!['sim', 'google', 'pin', 'ready'].includes(step)) return null;
  return order.find(([id, answered]) => !answered && id !== step)?.[0] ?? null;
}

/** First-run setup of the phone and the player. Calls `onDone` once `player.me.setupComplete` is true. */
export default function Onboarding({ onDone }: { onDone: () => void }): React.JSX.Element {
  const step = setup.use((s) => s.step);
  const vars = useMaterial();
  const skip: Step[] = tryService('googleSignIn') ? [] : ['google'];
  const go = (to: Step): void => setup.set((s) => void (s.step = to));

  useEffect(() => {
    const missing = missingBefore(step);
    if (missing) go(missing);
  }, [step]);

  const move = {
    next: () => go(stepAfter(step, skip)),
    back: () => go(stepAfter(step, skip, -1))
  };
  return (
    <div
      className='h-full bg-(--m-bg) font-google text-(--m-text) selection:bg-(--m-accent) selection:text-(--m-on-accent)'
      style={vars}
    >
      {step === 'welcome' && <Welcome {...move} />}
      {step === 'claude' && <ClaudeKey {...move} />}
      {step === 'location' && <Location {...move} />}
      {step === 'about' && <About {...move} />}
      {step === 'capital' && <Capital {...move} />}
      {step === 'sim' && <Sim {...move} />}
      {step === 'google' && <Google {...move} />}
      {step === 'pin' && <Pin {...move} />}
      {step === 'ready' && <Ready onDone={onDone} />}
    </div>
  );
}
