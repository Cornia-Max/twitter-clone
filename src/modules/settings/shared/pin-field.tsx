import { TextField } from './controls';

export const pinProblem = (pin: string): string | null =>
  /^\d{4,16}$/.test(pin) ? null : 'A PIN has 4 to 16 digits.';

/** Digits only, dots instead of numbers. It is not a login, so browsers must not offer to save it. */
export function PinField({
  value,
  onChange,
  label,
  error,
  disabled
}: {
  value: string;
  onChange: (value: string) => void;
  label: string;
  error?: string | null;
  disabled?: boolean;
}): React.JSX.Element {
  return (
    <TextField
      label={label}
      autoFocus
      type='text'
      style={{ WebkitTextSecurity: 'disc', letterSpacing: '0.2em' } as React.CSSProperties}
      inputMode='numeric'
      autoComplete='off'
      data-1p-ignore
      data-lpignore='true'
      maxLength={16}
      disabled={disabled}
      value={value}
      error={error}
      hint='4 digits or more'
      onChange={(event) => onChange(event.target.value.replace(/\D/g, ''))}
    />
  );
}
