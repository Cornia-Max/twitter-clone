import { useEffect, useMemo, useRef, useState } from 'react';
import cn from 'clsx';
import {
  Car,
  Clock,
  Flag,
  Hash,
  Lightbulb,
  PawPrint,
  Search,
  Smile,
  Trophy,
  UtensilsCrossed
} from 'lucide-react';
import { createSlice } from '@/kernel/slice';
import { loadEmoji, searchEmoji } from './emoji-data';
import { Popover } from './popover';
import { Spinner } from './spinner';
import type { CSSProperties, ReactNode } from 'react';
import type { Emoji, EmojiGroup } from './emoji-data';
import type { Align, Side } from './place';

const prefs = createSlice('ui_emoji', () => ({ recent: [] as string[], tone: 0 }));

interface PanelProps {
  onPick: (emoji: string, info: { name: string; shortcode: string }) => void;
  className?: string;
  style?: CSSProperties;
  autoFocus?: boolean;
  placeholder?: string;
  /** Size of one cell in px. */
  cell?: number;
}
interface EmojiPickerProps extends PanelProps {
  /** With a trigger the picker opens as a popover from it; without one it is a panel you place yourself. */
  trigger?: ReactNode;
  side?: Side;
  align?: Align;
  /** Stay open after a pick (message composers). Closes by default. */
  keepOpen?: boolean;
}

const ICONS = {
  recent: Clock,
  people: Smile,
  nature: PawPrint,
  food: UtensilsCrossed,
  activity: Trophy,
  travel: Car,
  objects: Lightbulb,
  symbols: Hash,
  flags: Flag
};
const TONES = ['#ffcc4d', '#f7dece', '#f3d2a2', '#d5ab88', '#af7e57', '#7c533e'];

function EmojiPanel({
  onPick,
  className,
  style,
  autoFocus,
  placeholder = 'Search emoji',
  cell = 36
}: PanelProps): React.JSX.Element {
  const [groups, setGroups] = useState<EmojiGroup[] | null>();
  const [query, setQuery] = useState('');
  const [active, setActive] = useState('people');
  const [preview, setPreview] = useState<Emoji>();
  const { recent, tone } = prefs.use();
  const scroller = useRef<HTMLDivElement>(null);

  useEffect(() => {
    let alive = true;
    loadEmoji().then(
      (value) => alive && setGroups(value),
      () => alive && setGroups(null)
    );
    return () => {
      alive = false;
    };
  }, []);

  const sections = useMemo((): EmojiGroup[] => {
    if (!groups) return [];
    if (query.trim())
      return [{ id: 'results', name: 'Search results', emojis: searchEmoji(groups, query).slice(0, 200) }];
    const all = new Map(groups.flatMap((g) => g.emojis.map((e) => [e.char, e] as const)));
    const recents = recent.flatMap((char) => all.get(char) ?? []);
    return recents.length ? [{ id: 'recent', name: 'Recently used', emojis: recents }, ...groups] : groups;
  }, [groups, query, recent]);

  const pick = (emoji: Emoji): void => {
    prefs.set(
      (s) => void (s.recent = [emoji.char, ...s.recent.filter((c) => c !== emoji.char)].slice(0, 27))
    );
    onPick((tone && emoji.skins?.[tone - 1]) || emoji.char, { name: emoji.name, shortcode: emoji.shortcode });
  };
  const jump = (id: string): void => {
    setQuery('');
    setActive(id);
    requestAnimationFrame(() => {
      const target = scroller.current?.querySelector<HTMLElement>(`[data-group="${id}"]`);
      if (target && scroller.current) scroller.current.scrollTop = target.offsetTop;
    });
  };

  return (
    <div
      className={cn(
        'flex h-96 w-[21rem] max-w-full flex-col overflow-hidden rounded-lg border border-black/10 bg-white text-sm text-neutral-900 dark:border-white/10 dark:bg-neutral-800 dark:text-neutral-100',
        className
      )}
      style={style}
    >
      <div className='flex shrink-0 items-center gap-2 p-2'>
        <label className='flex min-w-0 flex-1 items-center gap-2 rounded-md bg-current/8 px-2.5 py-1.5'>
          <Search size={16} className='shrink-0 opacity-60' aria-hidden />
          <input
            data-autofocus={autoFocus || undefined}
            autoFocus={autoFocus}
            value={query}
            onChange={(e) => {
              setQuery(e.target.value);
              scroller.current?.scrollTo(0, 0);
            }}
            onKeyDown={(e) => {
              if (e.key === 'Enter' && query.trim() && sections[0]?.emojis[0]) {
                e.preventDefault();
                pick(sections[0].emojis[0]);
              } else if (e.key === 'ArrowDown') {
                e.preventDefault();
                scroller.current?.querySelector<HTMLElement>('[data-emoji]')?.focus();
              }
            }}
            placeholder={placeholder}
            aria-label={placeholder}
            autoComplete='off'
            className='w-full min-w-0 bg-transparent outline-none placeholder:text-current/55'
          />
        </label>
        <button
          type='button'
          aria-label='Change skin tone'
          title='Skin tone'
          className='grid size-8 shrink-0 place-items-center rounded-md hover:bg-current/8'
          onClick={() => prefs.set((s) => void (s.tone = (s.tone + 1) % TONES.length))}
        >
          <span className='size-4 rounded-full' style={{ background: TONES[tone] }} />
        </button>
      </div>
      <div className='flex shrink-0 border-b border-current/10 px-1' role='tablist' aria-label='Categories'>
        {(sections[0]?.id === 'results' ? (groups ?? []) : sections).map(({ id, name }) => {
          const Icon = ICONS[id as keyof typeof ICONS];
          return (
            <button
              key={id}
              type='button'
              role='tab'
              aria-selected={!query && active === id}
              aria-label={name}
              title={name}
              className='grid h-9 min-w-0 flex-1 place-items-center border-b-2 border-transparent opacity-55 hover:opacity-100 aria-selected:border-current aria-selected:opacity-100'
              onClick={() => jump(id)}
            >
              <Icon size={18} strokeWidth={1.9} />
            </button>
          );
        })}
      </div>
      <div
        ref={scroller}
        className='thin-scrollbar relative min-h-0 flex-1 overflow-y-auto px-2 pb-2'
        onScroll={(e) => {
          const top = e.currentTarget.scrollTop + 8;
          const current = [...e.currentTarget.querySelectorAll<HTMLElement>('[data-group]')].findLast(
            (el) => el.offsetTop <= top
          );
          if (current?.dataset.group && current.dataset.group !== active) setActive(current.dataset.group);
        }}
        onKeyDown={(e) => {
          const cells = [...e.currentTarget.querySelectorAll<HTMLElement>('[data-emoji]')];
          const at = cells.indexOf(document.activeElement as HTMLElement);
          if (at < 0) return;
          const columns = Math.max(1, Math.floor((e.currentTarget.clientWidth - 16) / cell));
          const step = { ArrowRight: 1, ArrowLeft: -1, ArrowDown: columns, ArrowUp: -columns }[e.key];
          if (!step) return;
          e.preventDefault();
          cells[Math.max(0, Math.min(cells.length - 1, at + step))].focus();
        }}
      >
        {groups === undefined && (
          <div className='grid h-full place-items-center opacity-60'>
            <Spinner size={22} />
          </div>
        )}
        {groups === null && <p className='p-6 text-center opacity-70'>Emoji could not be loaded.</p>}
        {groups && query.trim() && !sections[0].emojis.length && (
          <p className='p-6 text-center opacity-70'>No emoji found</p>
        )}
        {sections.map(({ id, name, emojis }) => (
          <section
            key={id}
            data-group={id}
            aria-label={name}
            // Off-screen groups are skipped by the browser; 1,900 buttons cost nothing until scrolled to.
            style={{
              contentVisibility: 'auto',
              containIntrinsicHeight: `auto ${28 + Math.ceil(emojis.length / 9) * cell}px`
            }}
          >
            {emojis.length > 0 && (
              <h3 className='px-1 pt-2.5 pb-1 text-xs font-semibold opacity-65'>{name}</h3>
            )}
            <div
              className='grid'
              style={{ gridTemplateColumns: `repeat(auto-fill, minmax(${cell}px, 1fr))` }}
            >
              {emojis.map((emoji, i) => (
                <button
                  key={emoji.char}
                  type='button'
                  data-emoji
                  tabIndex={i === 0 ? 0 : -1}
                  aria-label={emoji.name}
                  title={`:${emoji.shortcode}:`}
                  className='grid place-items-center rounded-md leading-none outline-none hover:bg-current/10 focus-visible:bg-current/10 focus-visible:ring-2 focus-visible:ring-current/40'
                  style={{ height: cell, fontSize: cell * 0.64 }}
                  onPointerEnter={() => setPreview(emoji)}
                  onFocus={() => setPreview(emoji)}
                  onClick={() => pick(emoji)}
                >
                  {(tone && emoji.skins?.[tone - 1]) || emoji.char}
                </button>
              ))}
            </div>
          </section>
        ))}
      </div>
      <div className='flex h-10 shrink-0 items-center gap-2 border-t border-current/10 px-3 pointer-coarse:hidden'>
        {preview && (
          <>
            <span className='text-xl leading-none'>{preview.char}</span>
            <span className='truncate text-[13px] opacity-75'>:{preview.shortcode}:</span>
          </>
        )}
      </div>
    </div>
  );
}

/** The full emoji set with search, categories, skin tones and recently used. */
export function EmojiPicker({
  trigger,
  side = 'top',
  align = 'end',
  keepOpen,
  onPick,
  ...panel
}: EmojiPickerProps): React.JSX.Element {
  const holder = useRef<HTMLSpanElement>(null);
  const [anchor, setAnchor] = useState<Element | null>(null);
  if (!trigger) return <EmojiPanel onPick={onPick} {...panel} />;
  return (
    <>
      <span
        ref={holder}
        className='contents'
        onClick={(e) => {
          e.stopPropagation();
          setAnchor(anchor ? null : (holder.current?.firstElementChild ?? null));
        }}
      >
        {trigger}
      </span>
      <Popover
        open={anchor !== null}
        anchor={anchor}
        onClose={() => setAnchor(null)}
        side={side}
        align={align}
        label='Emoji picker'
        className='rounded-lg shadow-[0_8px_28px_rgb(0_0_0/0.28)]'
      >
        <EmojiPanel
          autoFocus={!matchMedia('(pointer: coarse)').matches}
          {...panel}
          onPick={(emoji, info) => {
            onPick(emoji, info);
            if (!keepOpen) setAnchor(null);
          }}
        />
      </Popover>
    </>
  );
}
