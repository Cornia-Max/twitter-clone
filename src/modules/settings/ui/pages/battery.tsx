import { BatteryCharging, BatteryMedium, BatteryWarning } from 'lucide-react';
import { useBattery } from '@/os/shell/battery';
import { os } from '@/os/api';
import { Cell, Group, Meter, Page, SwitchRow } from '../kit';

export function BatteryPage(): React.JSX.Element {
  const battery = useBattery();
  const saver = os.use((s) => s.quick.battery);
  const low = battery && battery.level <= 0.2 && !battery.charging;
  return (
    <Page title='Battery'>
      <Group note={battery ? 'This is the battery of the device you are playing on.' : undefined}>
        <Cell>
          {battery ? (
            <>
              <div className='mb-4 flex items-center justify-between'>
                <p className='text-[48px] leading-[56px] tabular-nums'>
                  {Math.round(battery.level * 100)}
                  <span className='text-[24px]'>%</span>
                </p>
                <p className='flex items-center gap-2 text-[14px] text-(--m-sub)'>
                  {battery.charging ? (
                    <BatteryCharging size={22} />
                  ) : low ? (
                    <BatteryWarning size={22} />
                  ) : (
                    <BatteryMedium size={22} />
                  )}
                  {battery.charging ? 'Charging' : low ? 'Low' : 'On battery'}
                </p>
              </div>
              <Meter share={battery.level} label='Battery level' over={Boolean(low)} />
            </>
          ) : (
            <p className='text-[14px] leading-5 text-(--m-sub)'>
              Your browser does not tell how full the battery is.
            </p>
          )}
        </Cell>
      </Group>
      <Group>
        <SwitchRow
          title='Battery Saver'
          detail='Stops animations on this phone, which also saves your real battery'
          on={saver}
          onChange={(on) => os.set((s) => void (s.quick.battery = on))}
        />
      </Group>
    </Page>
  );
}
