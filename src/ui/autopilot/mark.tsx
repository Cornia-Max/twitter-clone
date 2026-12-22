import { ShipWheel } from 'lucide-react';
import { autopilot, running } from '@/world/autopilot';

/** In the status bar for as long as somebody else decides for the player. */
export function AutopilotMark(): React.JSX.Element | null {
  const { on } = autopilot.use((s) => ({ on: running(s).length > 0 }));
  if (!on) return null;
  return <ShipWheel data-autopilot size={15} strokeWidth={2.2} role='img' aria-label='Autopilot is on' />;
}
