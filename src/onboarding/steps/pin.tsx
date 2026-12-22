import { LockKeyhole } from 'lucide-react';
import { useState } from 'react';
import { player } from '@/world/player';
import { PinField, pinProblem } from '@/modules/settings/shared/pin-field';
import { Frame } from '../frame';
import type { StepProps } from '../frame';

export function Pin({ next, back }: StepProps): React.JSX.Element {
  const [first, setFirst] = useState<string | null>(null);
  const [pin, setPin] = useState('');
  const [error, setError] = useState<string | null>(null);
  const had = player.use((s) => Boolean(s.me?.pin));

  const submit = (): void => {
    const problem = pinProblem(pin);
    if (problem) return setError(problem);
    if (first === null) {
      setFirst(pin);
      return setPin('');
    }
    if (pin !== first) {
      setPin('');
      return setError('The PINs do not match. Try again.');
    }
    player.set((s) => void (s.me && (s.me.pin = pin)));
    next();
  };
  const confirming = first !== null;
  return (
    <Frame
      key={confirming ? 'confirm' : 'choose'}
      icon={<LockKeyhole size={36} strokeWidth={1.75} />}
      title={confirming ? 'Re-enter your PIN' : had ? 'Change your PIN?' : 'Set a PIN'}
      lead={
        confirming
          ? undefined
          : 'Optional. It locks this simulated phone when the screen turns off. Do not reuse the PIN of your real phone or card.'
      }
      onBack={() => {
        setError(null);
        setPin('');
        if (confirming) setFirst(null);
        else back();
      }}
      secondary={confirming ? undefined : { label: had ? 'Keep it' : 'Skip', onClick: next }}
      primary={{ label: confirming ? 'Confirm' : 'Next', disabled: pin.length < 4 }}
      onSubmit={submit}
    >
      <PinField
        value={pin}
        error={error}
        label={confirming ? 'Re-enter PIN' : 'PIN'}
        onChange={(value) => {
          setPin(value);
          setError(null);
        }}
      />
    </Frame>
  );
}
