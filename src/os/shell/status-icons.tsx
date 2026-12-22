import { BatteryPlus, BellOff, Plane } from 'lucide-react';
import { hasMobile, os, wifiState } from '../api';
import { useBattery } from './battery';

/** Android's mark for a connection that leads nowhere. */
const Nowhere = ({ children }: { children: React.ReactNode }): React.JSX.Element => (
  <span className='relative flex'>
    <span className='opacity-45'>{children}</span>
    <span aria-hidden className='absolute -right-[2px] -bottom-[2px] text-[10px] leading-none font-black'>
      !
    </span>
  </span>
);

function Wifi({ on }: { on: boolean }): React.JSX.Element {
  return (
    <svg viewBox='0 0 18 14' width='17' height='13' fill='currentColor' aria-hidden opacity={on ? 1 : 0.4}>
      <path d='M9 0C5.6 0 2.6 1.2.3 3.2a.9.9 0 0 0-.1 1.3l1 1.1c.3.4.8.4 1.2.1A10 10 0 0 1 9 3.1c2.5 0 4.8.9 6.6 2.6.4.3.9.3 1.2-.1l1-1.1a.9.9 0 0 0-.1-1.3A13.2 13.2 0 0 0 9 0z' />
      <path d='M9 5.3c-2 0-3.7.7-5.1 1.800a.9.9 0 0 0-.1 1.300l1 1.100c.3.3.8.4 1.2.1a4.7 4.7 0 0 1 6 0c.4.3.9.2 1.2-.1l1-1.100a.9.9 0 0 0-.1-1.300A7.8 7.8 0 0 0 9 5.300z' />
      <circle cx='9' cy='11.8' r='2' />
    </svg>
  );
}

function Signal(): React.JSX.Element {
  return (
    <svg viewBox='0 0 16 13' width='15' height='12' fill='currentColor' aria-hidden>
      <rect x='0' y='8.5' width='3' height='4.5' rx='1.2' />
      <rect x='4.3' y='5.7' width='3' height='7.3' rx='1.2' />
      <rect x='8.6' y='2.9' width='3' height='10.1' rx='1.2' />
      <rect x='12.9' y='0' width='3' height='13' rx='1.2' />
    </svg>
  );
}

/** Android 16's horizontal battery with the level inside. */
function BatteryMark(): React.JSX.Element {
  const battery = useBattery();
  const saver = os.use((s) => s.quick.battery);
  const level = battery ? Math.round(battery.level * 100) : 100;
  const label = battery ? `Battery ${level} percent${battery.charging ? ', charging' : ''}` : 'Battery';
  const fill = battery?.charging ? '#34c759' : saver ? '#f5b93b' : level <= 15 ? '#f2453d' : 'currentColor';
  return (
    <span role='img' aria-label={label} className='flex items-center'>
      <span className='relative inline-block h-[13px] w-[25px] overflow-hidden rounded-[4.5px]'>
        <span className='absolute inset-0 bg-current opacity-35' />
        <span
          className='absolute inset-y-0 left-0'
          style={{ width: `${Math.max(8, level)}%`, background: fill }}
        />
        {battery && (
          <span
            className='absolute inset-0 grid place-items-center text-[10px] leading-none font-bold tabular-nums'
            style={{ color: fill === 'currentColor' ? 'var(--status-inverse)' : '#fff' }}
          >
            {level}
          </span>
        )}
      </span>
      <span className='ml-[1px] h-[5px] w-[2px] rounded-r-full bg-current opacity-50' />
    </span>
  );
}

/** Right side of the status bar. The carrier (shown on the left of the lock screen, like Android does) always reads "SIM", so a screenshot never passes for a real phone. */
export function StatusIcons({ carrier = 'SIM' }: { carrier?: string }): React.JSX.Element {
  const lines = os.use((s) => ({ quick: s.quick, cut: s.cut }));
  const { quick } = lines;
  const wifi = wifiState(lines);
  return (
    <span className='flex items-center gap-[5px]'>
      {quick.dnd && <BellOff size={14} strokeWidth={2.3} aria-label='Do Not Disturb' />}
      {quick.battery && <BatteryPlus size={15} aria-label='Battery Saver' />}
      {carrier && (
        <span className='text-[11.5px] leading-none font-semibold tracking-wide' title='Simulated phone'>
          {carrier}
        </span>
      )}
      {quick.airplane ? (
        <Plane size={14} fill='currentColor' aria-label='Airplane mode' />
      ) : hasMobile(lines) ? (
        <Signal />
      ) : (
        <span role='img' aria-label='No service'>
          <Nowhere>
            <Signal />
          </Nowhere>
        </span>
      )}
      {wifi === 'dead' ? (
        <span role='img' aria-label='Wi-Fi has no internet'>
          <Nowhere>
            <Wifi on />
          </Nowhere>
        </span>
      ) : (
        (quick.wifi || !quick.airplane) && <Wifi on={wifi === 'on'} />
      )}
      <BatteryMark />
    </span>
  );
}
