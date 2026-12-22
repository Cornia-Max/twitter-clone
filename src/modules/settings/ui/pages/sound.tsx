import { Play, Volume1, Volume2, VolumeX } from 'lucide-react';
import { os } from '@/os/api';
import { playSound } from '@/os/shell/sound';
import { sirenSettings } from '@/world/sirens';
import { RangeSlider } from '../../shared/controls';
import { Cell, Group, Line, Page, Row, SwitchRow } from '../kit';

export function SoundPage(): React.JSX.Element {
  const { volume, dnd } = os.use((s) => ({ volume: s.volume, dnd: s.quick.dnd }));
  const { lights, sound } = sirenSettings.use();
  const Icon = volume === 0 ? VolumeX : volume < 0.5 ? Volume1 : Volume2;
  return (
    <Page title='Sound'>
      <Group note='Also under the volume keys on the side of the phone.'>
        <Cell>
          <div className='mb-3 flex items-center gap-3 text-[16px]'>
            <Icon size={22} strokeWidth={1.75} className='text-(--m-sub)' />
            <span className='flex-1'>Volume</span>
            <span className='text-[14px] text-(--m-sub) tabular-nums'>{Math.round(volume * 100)}%</span>
          </div>
          <RangeSlider
            label='Volume'
            valueText={`${Math.round(volume * 100)}%`}
            value={Math.round(volume * 100)}
            min={0}
            max={100}
            onChange={(value) => os.set((s) => void (s.volume = value / 100))}
            onRelease={() => playSound('volume')}
          />
        </Cell>
        <Row
          icon={<Line>{<Play />}</Line>}
          title='Play the notification sound'
          detail={volume ? undefined : 'The volume is at zero'}
          disabled={!volume}
          onClick={() => playSound('notification')}
        />
      </Group>
      <Group note='When police, fire engines or ambulances come to you. The light never flashes quickly, and stays still if your device asks for less motion.'>
        <SwitchRow
          title='Sirens'
          on={sound}
          onChange={(on) => sirenSettings.set((s) => void (s.sound = on))}
        />
        <SwitchRow
          title='Flashing light at the edge of the screen'
          on={lights}
          onChange={(on) => sirenSettings.set((s) => void (s.lights = on))}
        />
      </Group>
      <Group>
        <Row to='/dnd' title='Do Not Disturb' detail={dnd ? 'On' : 'Off'} />
      </Group>
    </Page>
  );
}
