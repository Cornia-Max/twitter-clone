import { useEffect } from 'react';
import { tryService } from '@/kernel/services';
import { runtimeState } from '@/kernel/world';
import { useMaterial } from '@/modules/settings/shared/theme';
import { checkBirthday } from './birthday';
import { Starting } from '@/os/shell/starting';
import { setup, stepAfter } from './state';
import { About } from './steps/about';
import { Capital } from './steps/capital';
import { ClaudeKey } from './steps/claude';
import { Company } from './steps/company';
import { Google } from './steps/google';
import { Location } from './steps/location';
import { Pin } from './steps/pin';
import { Ready } from './steps/ready';
import { Role } from './steps/role';
import { Sim } from './steps/sim';
import { Welcome } from './steps/welcome';
import type { Step } from './state';

/** The first question without a usable answer that lies before `step`. */
function missingBefore(step: Step): Step | null {
  const { place, firstName, birth, phone, role, companyId } = setup.get();
  const order: [Step, boolean][] = [
    ['location', Boolean(place)],
    ['about', Boolean(firstName.trim()) && checkBirthday(birth).ok],
    ['company', role === 'self' || Boolean(companyId)],
    ['sim', Boolean(phone)]
  ];
  if (!['sim', 'google', 'pin', 'ready'].includes(step)) return null;
  return order.find(([id, answered]) => !answered && id !== step)?.[0] ?? null;
}

/** First-run setup of the phone and the player. Calls `onDone` once `player.me.setupComplete` is true. */
export default function Onboarding({ onDone }: { onDone: () => void }): React.JSX.Element {
  const { step, role } = setup.use((s) => ({ step: s.step, role: s.role }));
  const vars = useMaterial();
  /** The first questions need no app; Google and the bank do, and on a slow line they may still be loading. */
  const running = runtimeState.use((s) => s.phase === 'running');
  const waiting = !running && (step === 'google' || step === 'ready');
  const skip: Step[] = [
    ...(!running || tryService('googleSignIn') ? [] : ['google' as const]),
    ...(role === 'head' ? [] : ['company' as const])
  ];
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
      className='h-full [container-type:size] bg-(--m-bg) font-google text-(--m-text) selection:bg-(--m-accent) selection:text-(--m-on-accent)'
      style={vars}
    >
      {step === 'welcome' && <Welcome {...move} />}
      {step === 'claude' && <ClaudeKey {...move} />}
      {step === 'location' && <Location {...move} />}
      {step === 'about' && <About {...move} />}
      {step === 'role' && <Role {...move} />}
      {step === 'company' && <Company {...move} />}
      {step === 'capital' && <Capital {...move} />}
      {step === 'sim' && <Sim {...move} />}
      {waiting && <Starting />}
      {step === 'google' && !waiting && <Google {...move} />}
      {step === 'pin' && <Pin {...move} />}
      {step === 'ready' && !waiting && <Ready onDone={onDone} />}
    </div>
  );
}
