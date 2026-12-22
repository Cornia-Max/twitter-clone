import { AutopilotPage } from '@/ui/autopilot';
import { accentOf, useConsole } from '../kit';

/** The deputy of the company, in the console it works with. */
export function Autopilot(): React.JSX.Element {
  const { firm } = useConsole();
  return (
    <AutopilotPage
      companyId={firm.id}
      name={firm.name}
      style={accentOf(firm.accent)}
      theme='[--ap:var(--ac)] [--ap-on:var(--ac-on)] dark:[--ap:color-mix(in_oklab,var(--ac)_50%,white)] dark:[--ap-on:#101114]'
    />
  );
}
