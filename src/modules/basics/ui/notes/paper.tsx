import cn from 'clsx';
import { BACKGROUNDS, NOTE_COLORS } from '../../engine/notes/notes';
import { Icon } from '../kit';
import type { BackgroundName, ColorName, Note } from '../../engine/notes/notes';
import type { CSSProperties } from 'react';
import type { IconName } from '../kit';

/** Each drawn paper: light, dark, and what is printed on it. */
const SCENES: Record<
  BackgroundName,
  { light: [string, string]; dark: [string, string]; things: IconName[] }
> = {
  Groceries: {
    light: ['#FEB28A', '#E98A5C'],
    dark: ['#6B341B', '#8C4A2A'],
    things: ['shopping_cart', 'restaurant', 'water_drop']
  },
  Food: {
    light: ['#FBD9B5', '#EDB57C'],
    dark: ['#5A3A1C', '#7C5530'],
    things: ['restaurant', 'room_service', 'cake']
  },
  Music: {
    light: ['#F6C4D6', '#E698B6'],
    dark: ['#5B2440', '#7E3A5C'],
    things: ['music_note', 'hearing', 'graphic_eq']
  },
  Recipes: {
    light: ['#D9E8B8', '#B4CE82'],
    dark: ['#3B4A1E', '#566A30'],
    things: ['menu_book', 'restaurant', 'room_service']
  },
  Notes: {
    light: ['#E9E3D4', '#D0C5AB'],
    dark: ['#443E31', '#5F5745'],
    things: ['edit', 'stylus', 'bookmark']
  },
  Places: {
    light: ['#C9E5CE', '#93C79F'],
    dark: ['#1F4A2D', '#326B44'],
    things: ['place', 'directions', 'location_on']
  },
  Travel: {
    light: ['#AECCDC', '#7FAAC4'],
    dark: ['#143A66', '#0B5A94'],
    things: ['airplanemode_active', 'cloud', 'public']
  },
  Video: {
    light: ['#CFCBEA', '#A6A0D6'],
    dark: ['#332F5C', '#4C4784'],
    things: ['movie', 'play_circle', 'tv']
  },
  Celebration: {
    light: ['#F9D7E6', '#F0A8C6'],
    dark: ['#56233E', '#7F3A5E'],
    things: ['cake', 'auto_awesome', 'favorite']
  }
};

export const paperStyle = (
  { color, background }: Pick<Note, 'color' | 'background'>,
  dark: boolean
): CSSProperties => ({
  backgroundColor: background
    ? SCENES[background][dark ? 'dark' : 'light'][0]
    : NOTE_COLORS[color][dark ? 1 : 0] || undefined
});

/** The drawing in the lower corner of a note with a background. */
export function Scene({
  name,
  dark,
  small
}: {
  name?: BackgroundName;
  dark: boolean;
  small?: boolean;
}): React.JSX.Element | null {
  if (!name) return null;
  const { things } = SCENES[name];
  const [, ink] = SCENES[name][dark ? 'dark' : 'light'];
  const size = small ? 0.42 : 1;
  return (
    <span
      aria-hidden
      className='pointer-events-none absolute inset-0 overflow-hidden rounded-[inherit]'
      style={{ color: ink }}
    >
      <span
        className='absolute rounded-[50%] bg-current opacity-55'
        style={{ right: -90 * size, bottom: -150 * size, width: 420 * size, height: 300 * size }}
      />
      <span
        className='absolute rounded-[50%] bg-current opacity-40'
        style={{ right: 130 * size, bottom: -190 * size, width: 380 * size, height: 280 * size }}
      />
      <Icon
        name={things[0]}
        size={170 * size}
        style={{ position: 'absolute', right: 18 * size, bottom: 46 * size, rotate: '-10deg' }}
      />
      <Icon
        name={things[1]}
        size={84 * size}
        style={{ position: 'absolute', right: 210 * size, bottom: 28 * size, rotate: '12deg' }}
      />
      <Icon
        name={things[2]}
        size={64 * size}
        style={{ position: 'absolute', right: 40 * size, bottom: 232 * size, rotate: '16deg', opacity: 0.7 }}
      />
    </span>
  );
}

/** Colours and drawn papers to choose from. */
export function Palette({
  note,
  dark,
  onColor,
  onBackground
}: {
  note?: Pick<Note, 'color' | 'background'>;
  dark: boolean;
  onColor: (color: ColorName) => void;
  onBackground?: (background?: BackgroundName) => void;
}): React.JSX.Element {
  const ring =
    'relative size-12 shrink-0 rounded-full border border-(--line) outline-none focus-visible:ring-2 focus-visible:ring-(--primary)';
  const on = 'border-2 border-(--primary)!';
  const tick = (
    <Icon
      name='check'
      size={16}
      className='absolute -top-1 -right-1 rounded-full bg-(--primary) p-0.5 text-(--on-primary)'
    />
  );
  return (
    <>
      <p className='px-5 pb-3 text-sm text-(--sub)'>Color</p>
      <div className='flex gap-3 overflow-x-auto px-5 py-1 [scrollbar-width:none]'>
        {(Object.keys(NOTE_COLORS) as ColorName[]).map((color) => (
          <button
            key={color}
            type='button'
            aria-label={color}
            title={color}
            aria-pressed={note?.color === color}
            onClick={() => onColor(color)}
            className={cn(ring, 'grid place-items-center', note?.color === color && on)}
            style={{ backgroundColor: NOTE_COLORS[color][dark ? 1 : 0] || undefined }}
          >
            {color === 'Default' && <Icon name='format_color_reset' size={20} />}
            {note?.color === color && tick}
          </button>
        ))}
      </div>
      {onBackground && (
        <>
          <p className='px-5 pt-5 pb-3 text-sm text-(--sub)'>Background</p>
          <div className='flex gap-3 overflow-x-auto px-5 py-1 [scrollbar-width:none]'>
            {[undefined, ...BACKGROUNDS].map((name) => {
              const chosen = note?.background === name;
              return (
                <button
                  key={name ?? 'none'}
                  type='button'
                  aria-label={name ?? 'No background'}
                  title={name ?? 'No background'}
                  aria-pressed={chosen}
                  onClick={() => onBackground(name)}
                  className={cn(ring, 'size-16! overflow-visible', chosen && on)}
                  style={name && paperStyle({ color: 'Default', background: name }, dark)}
                >
                  {name ? (
                    <Icon
                      name={SCENES[name].things[0]}
                      className='mx-auto'
                      style={{ color: SCENES[name][dark ? 'dark' : 'light'][1] }}
                      size={34}
                    />
                  ) : (
                    <Icon name='image' className='mx-auto text-(--sub)' />
                  )}
                  {chosen && tick}
                </button>
              );
            })}
          </div>
        </>
      )}
    </>
  );
}
