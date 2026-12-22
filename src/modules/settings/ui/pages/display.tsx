import { AppWindow, Moon, Palette, Smartphone, Sun, TabletSmartphone, ZoomIn } from 'lucide-react';
import { clock } from '@/kernel/clock';
import { os, setMode } from '@/os/api';
import { getWallpaper, Wallpaper, WALLPAPERS } from '@/os/wallpapers';
import { isHandheld } from '@/os/shell/fit';
import { FOCUS, RangeSlider } from '../../shared/controls';
import { Cell, Group, Line, Page, RadioRow, Row, SwitchRow } from '../kit';
import type { DeviceMode } from '@/os/api';

const SIZES = [
  { size: 0.9, name: 'Small' },
  { size: 1, name: 'Default' },
  { size: 1.1, name: 'Large' },
  { size: 1.2, name: 'Larger' },
  { size: 1.3, name: 'Largest' }
];

const MODES: { mode: DeviceMode; title: string; detail: string; icon: React.ReactNode }[] = [
  { mode: 'phone', title: 'Phone', detail: 'A phone in the middle of the window', icon: <Smartphone /> },
  { mode: 'wide', title: 'Unfolded', detail: 'The same phone as a tablet', icon: <TabletSmartphone /> },
  { mode: 'full', title: 'Full window', detail: 'The open app fills the browser window', icon: <AppWindow /> }
];

export function DisplayPage(): React.JSX.Element {
  const { theme, brightness, mode, wallpaper, size } = os.use((s) => ({
    size: s.size,
    theme: s.theme,
    brightness: s.brightness,
    mode: s.mode,
    wallpaper: s.wallpaper
  }));
  // On a real phone the page is the display, so there is no size to choose.
  const handheld = isHandheld(innerWidth, innerHeight, matchMedia('(pointer: coarse)').matches);
  const step = Math.max(
    0,
    SIZES.findIndex((each) => each.size === size)
  );
  return (
    <Page title='Display'>
      <Group>
        <Cell>
          <div className='mb-3 flex items-center gap-3 text-[16px]'>
            <Sun size={22} strokeWidth={1.75} className='text-(--m-sub)' />
            <span className='flex-1'>Brightness</span>
            <span className='text-[14px] text-(--m-sub) tabular-nums'>{Math.round(brightness * 100)}%</span>
          </div>
          <RangeSlider
            label='Brightness'
            valueText={`${Math.round(brightness * 100)}%`}
            value={Math.round(brightness * 100)}
            min={10}
            max={100}
            onChange={(value) => os.set((s) => void (s.brightness = value / 100))}
          />
        </Cell>
        <SwitchRow
          icon={<Line>{<Moon />}</Line>}
          title='Dark theme'
          detail='Apps follow, unless they only come in one'
          on={theme === 'dark'}
          onChange={(on) => os.set((s) => void (s.theme = on ? 'dark' : 'light'))}
        />
        <Row
          to='/wallpaper'
          icon={<Line>{<Palette />}</Line>}
          title='Wallpaper & style'
          detail={getWallpaper(wallpaper).name}
        />
      </Group>
      <Group
        title='Display size and text'
        note='Makes text, buttons and pictures larger or smaller in every app.'
      >
        <Cell>
          <div className='mb-3 flex items-center gap-3 text-[16px]'>
            <Line>{<ZoomIn />}</Line>
            <span className='flex-1'>Size</span>
            <span className='text-[14px] text-(--m-sub)'>{SIZES[step].name}</span>
          </div>
          <RangeSlider
            label='Display size'
            valueText={SIZES[step].name}
            value={step}
            min={0}
            max={SIZES.length - 1}
            stops={SIZES.length}
            onChange={(i) => os.set((s) => void (s.size = SIZES[i].size))}
          />
        </Cell>
      </Group>
      {!handheld && (
        <Group title='Screen size' role='radiogroup' label='Screen size'>
          {MODES.map(({ mode: value, title, detail, icon }) => (
            <RadioRow
              key={value}
              title={title}
              detail={detail}
              end={<Line>{icon}</Line>}
              on={mode === value}
              onSelect={() => setMode(value)}
            />
          ))}
        </Group>
      )}
    </Page>
  );
}

export function WallpaperPage(): React.JSX.Element {
  const { wallpaper, theme } = os.use((s) => ({ wallpaper: s.wallpaper, theme: s.theme }));
  return (
    <Page title='Wallpaper & style'>
      <div className='flex justify-center'>
        <div className='relative h-[340px] w-[160px] overflow-hidden rounded-[30px] shadow-xl ring-6 ring-(--m-card)'>
          <Wallpaper id={wallpaper} />
          <div className='absolute inset-x-0 top-10 text-center text-white'>
            <p className='text-[34px] leading-9 font-medium'>
              {clock
                .date()
                .toLocaleTimeString([], { hour: 'numeric', minute: '2-digit' })
                .replace(/\s*[AP]M/i, '')}
            </p>
            <p className='mt-1 text-[10px]'>
              {clock.date().toLocaleDateString([], { weekday: 'short', month: 'short', day: 'numeric' })}
            </p>
          </div>
        </div>
      </div>
      <Group title='Wallpaper' note='Buttons, switches and highlights take their colour from it.'>
        <Cell>
          <div
            role='radiogroup'
            aria-label='Wallpaper'
            className='grid grid-cols-4 gap-x-3 gap-y-4 @md:grid-cols-5'
          >
            {WALLPAPERS.map(({ id, name, accent }) => (
              <button
                key={id}
                role='radio'
                aria-checked={wallpaper === id}
                className={`group rounded-[18px] text-center text-[13px] text-(--m-sub) aria-checked:text-(--m-text) ${FOCUS}`}
                onClick={() => os.set((s) => void (s.wallpaper = id))}
              >
                <span className='relative mb-2 block aspect-[1/1.55] overflow-hidden rounded-[16px] ring-offset-2 ring-offset-(--m-card) group-aria-checked:ring-3 group-aria-checked:ring-(--m-accent)'>
                  <Wallpaper id={id} />
                  <span
                    aria-hidden
                    className='absolute right-1.5 bottom-1.5 h-4 w-4 rounded-full ring-1 ring-black/20'
                    style={{ background: accent[theme][0] }}
                  />
                </span>
                {name}
              </button>
            ))}
          </div>
        </Cell>
      </Group>
      <Group>
        <SwitchRow
          title='Dark theme'
          on={theme === 'dark'}
          onChange={(on) => os.set((s) => void (s.theme = on ? 'dark' : 'light'))}
        />
      </Group>
    </Page>
  );
}
