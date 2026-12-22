import { useState } from 'react';
import { KeyRound, LockKeyhole, LockKeyholeOpen } from 'lucide-react';
import { sleep, toast } from '@/os/api';
import { forgetPin, pinState, tryPin } from '@/os/shell/pin';
import { player } from '@/world/player';
import { Button } from '../../shared/controls';
import { PinField, pinProblem } from '../../shared/pin-field';
import { Cell, Group, Line, Page, Row } from '../kit';

type Goal = 'set' | 'remove';
type Stage = 'current' | 'choose' | 'confirm';

const TITLE: Record<Stage, string> = {
  current: 'Enter your current PIN',
  choose: 'Choose a new PIN',
  confirm: 'Re-enter your new PIN'
};

/** Changing or removing the PIN asks for the old one first, with the lock screen's own limit on guesses. */
function PinSetup({ goal, had, close }: { goal: Goal; had: boolean; close: () => void }): React.JSX.Element {
  const [stage, setStage] = useState<Stage>(had ? 'current' : 'choose');
  const [chosen, setChosen] = useState('');
  const [pin, setPin] = useState('');
  const [error, setError] = useState<string | null>(null);

  const fail = (message: string): void => {
    setPin('');
    setError(message);
  };
  const submit = (): void => {
    if (stage === 'current') {
      const result = tryPin(pin);
      if (result === 'wrong') return fail('Wrong PIN. Try again.');
      if (result === 'blocked') {
        const seconds = Math.ceil((pinState.get().blockedUntil - Date.now()) / 1000);
        return fail(`Too many attempts. Try again in ${seconds} seconds.`);
      }
      if (goal === 'remove') {
        forgetPin();
        toast('Screen lock removed');
        return close();
      }
      setPin('');
      return setStage('choose');
    }
    if (stage === 'choose') {
      const problem = pinProblem(pin);
      if (problem) return setError(problem);
      setChosen(pin);
      setPin('');
      return setStage('confirm');
    }
    if (pin !== chosen) return fail('The PINs do not match. Try again.');
    player.set((s) => void (s.me && (s.me.pin = pin)));
    pinState.reset();
    toast('Screen lock set');
    close();
  };
  return (
    <Group title={TITLE[stage]}>
      <Cell className='[--field-bg:var(--m-card)]'>
        <form
          className='flex flex-col gap-4 py-2'
          onSubmit={(event) => {
            event.preventDefault();
            submit();
          }}
        >
          <PinField
            key={stage}
            label={stage === 'confirm' ? 'Re-enter PIN' : 'PIN'}
            value={pin}
            error={error}
            onChange={(value) => {
              setPin(value);
              setError(null);
            }}
          />
          <div className='flex justify-end gap-2'>
            <Button look='text' size='s' onClick={close}>
              Cancel
            </Button>
            <Button type='submit' size='s' disabled={pin.length < 4}>
              {stage === 'confirm' ? 'Confirm' : stage === 'current' && goal === 'remove' ? 'Remove' : 'Next'}
            </Button>
          </div>
        </form>
      </Cell>
    </Group>
  );
}

export function SecurityPage(): React.JSX.Element {
  const had = player.use((s) => Boolean(s.me?.pin));
  const [goal, setGoal] = useState<Goal | null>(null);
  return (
    <Page title='Security'>
      {goal ? (
        <PinSetup goal={goal} had={had} close={() => setGoal(null)} />
      ) : (
        <Group
          title='Screen lock'
          note='The PIN only guards this simulated phone in this browser. Do not reuse the one of your real phone or card.'
        >
          <Row
            icon={<Line>{had ? <LockKeyhole /> : <LockKeyholeOpen />}</Line>}
            title={had ? 'Change PIN' : 'Set a PIN'}
            detail={had ? 'Asked when the phone wakes up' : 'None. Swipe up to unlock'}
            onClick={() => setGoal('set')}
          />
          {had && (
            <Row
              icon={<Line>{<LockKeyholeOpen />}</Line>}
              title='Remove PIN'
              onClick={() => setGoal('remove')}
            />
          )}
          <Row icon={<Line>{<LockKeyhole />}</Line>} title='Lock now' onClick={sleep} />
        </Group>
      )}
      <Group title='Accounts'>
        <Row
          to='/accounts'
          icon={<Line>{<KeyRound />}</Line>}
          title='Passwords & accounts'
          detail='Everywhere you are signed in'
        />
      </Group>
    </Page>
  );
}
