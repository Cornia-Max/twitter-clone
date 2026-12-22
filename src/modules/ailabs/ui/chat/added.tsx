import { useMemo } from 'react';
import cn from 'clsx';
import {
  Bookmark,
  Brain,
  CalendarDays,
  CircleCheck,
  Clock,
  Code,
  Flag,
  Globe,
  Heart,
  Image,
  Languages,
  List,
  Mic,
  Music,
  PenLine,
  Scale,
  Shield,
  Sparkles,
  Star,
  Users,
  X
} from 'lucide-react';
import { createSlice } from '@/kernel/slice';
import { HtmlFrame } from '@/ui/html-frame';
import { say, startChat } from '../../engine/chat/send';
import { setPrefs } from '../../engine/chat/store';
import { useInApp } from '../../engine/inside/features';
import { useApp } from './app';
import { IconButton, RING, Switch } from './kit';
import { SideRow } from './side-row';
import type { LucideIcon } from 'lucide-react';
import type { MenuEntry } from '@/ui/menu';
import type { AppFeature, FeatureIcon } from '../../engine/inside/features';
import type { App } from './app';
import type { Chat } from '../../engine/chat/store';

export const FEATURE_ICONS: Record<FeatureIcon, LucideIcon> = {
  sparkles: Sparkles,
  book: Bookmark,
  brain: Brain,
  calendar: CalendarDays,
  check: CircleCheck,
  clock: Clock,
  code: Code,
  flag: Flag,
  globe: Globe,
  heart: Heart,
  image: Image,
  languages: Languages,
  list: List,
  mic: Mic,
  music: Music,
  pen: PenLine,
  scale: Scale,
  shield: Shield,
  star: Star,
  users: Users
};

/** What pages the lab added have kept for somebody. */
const kept = createSlice('ailabs_feature_data', () => ({ by: {} as Record<string, string> }));
const MOST_KEPT = 200_000;

export const flip = ({ desk }: Pick<App, 'desk'>, id: string): void => {
  const on = desk.prefs.on ?? [];
  setPrefs(desk.key, { on: on.includes(id) ? on.filter((one) => one !== id) : [...on, id] });
};

export const Early = (): React.JSX.Element => (
  <span className='rounded-full border border-(--line) px-1.5 text-[11px] leading-4 text-(--soft)'>
    Early access
  </span>
);

/** Modes the lab has added since, for the plus menu of any of the four apps. */
export function useAddedModes(): MenuEntry[] {
  const app = useApp();
  const modes = useInApp(app.product.labId).filter(({ spot }) => spot === 'menu');
  return modes.map((one) => {
    const Icon = FEATURE_ICONS[one.icon];
    return {
      label: one.name,
      icon: <Icon size={18} strokeWidth={1.6} />,
      hint: app.desk.prefs.on?.includes(one.id) ? 'On' : one.stage === 'preview' ? 'Early access' : 'Off',
      onSelect: () => flip(app, one.id)
    };
  });
}

/** Above the message box: which of the added modes is on, with a way to switch it off. */
export function ModesOn(): React.JSX.Element | null {
  const app = useApp();
  const on = useInApp(app.product.labId).filter(
    ({ id, spot }) => spot === 'menu' && app.desk.prefs.on?.includes(id)
  );
  if (!on.length) return null;
  return (
    <div className='flex flex-wrap gap-1.5 px-3.5 pt-3'>
      {on.map((one) => {
        const Icon = FEATURE_ICONS[one.icon];
        return (
          <span
            key={one.id}
            className='flex h-7 items-center gap-1.5 rounded-full bg-(--link)/12 pr-1 pl-2.5 text-[13px] text-(--link)'
          >
            <Icon size={14} strokeWidth={1.8} /> {one.name}
            <button
              type='button'
              aria-label={`Switch ${one.name} off`}
              onClick={() => flip(app, one.id)}
              className={`grid size-6 cursor-pointer place-items-center rounded-full hover:bg-(--link)/15 ${RING}`}
            >
              <X size={13} />
            </button>
          </span>
        );
      })}
    </div>
  );
}

/** Buttons below an answer. */
export function AddedActions({ chat, busy }: { chat: Chat; busy: boolean }): React.JSX.Element | null {
  const { product } = useApp();
  const list = useInApp(product.labId).filter(({ spot, says }) => spot === 'answer' && says);
  if (!list.length) return null;
  return (
    <>
      {list.map((one) => {
        const Icon = FEATURE_ICONS[one.icon];
        return (
          <IconButton
            key={one.id}
            label={one.name}
            disabled={busy}
            className='w-auto! grid-flow-col gap-1.5 px-2 text-[13px]'
            onClick={() => say(product.id, chat.id, { text: one.says!, files: [] })}
          >
            <Icon size={16} strokeWidth={1.7} /> {one.name}
          </IconButton>
        );
      })}
    </>
  );
}

/** Pages the lab added, on top of the list of chats. */
export function AddedRows({ row }: { row: string }): React.JSX.Element | null {
  const { product, go, place } = useApp();
  const pages = useInApp(product.labId).filter(({ spot }) => spot === 'page');
  if (!pages.length) return null;
  return (
    <div className='mb-4 grid gap-px'>
      {pages.map((one) => {
        const Icon = FEATURE_ICONS[one.icon];
        return (
          <SideRow
            key={one.id}
            icon={<Icon size={17} strokeWidth={1.6} />}
            active={place.page === 'added' && place.id === one.id}
            onClick={() => go('added', one.id)}
            className={cn(row, 'gap-3')}
          >
            {one.name}
            {one.stage === 'preview' && (
              <span className='ml-2'>
                <Early />
              </span>
            )}
          </SideRow>
        );
      })}
    </div>
  );
}

/** Switches the lab added, in the settings. */
export function AddedSwitches(): React.JSX.Element {
  const app = useApp();
  const list = useInApp(app.product.labId).filter(({ spot }) => spot === 'switch');
  return (
    <>
      {list.map((one) => (
        <div
          key={one.id}
          className='flex items-center justify-between gap-6 border-b border-(--line) py-4 last:border-0'
        >
          <div className='min-w-0 flex-1'>
            <p className='flex items-center gap-2 text-[14px] font-medium'>
              {one.name} {one.stage === 'preview' && <Early />}
            </p>
            <p className='mt-0.5 text-[13px] leading-5 text-(--soft)'>{one.release || one.what}</p>
          </div>
          <Switch
            label={one.name}
            on={!!app.desk.prefs.on?.includes(one.id)}
            onChange={() => flip(app, one.id)}
          />
        </div>
      ))}
    </>
  );
}

/** Colours of the app for a page that runs in a frame of its own and cannot see them. */
const NAMES = ['--page', '--box', '--ink', '--soft', '--line', '--accent', '--accent-ink'];

/** A small tool the lab's engineers added: it runs in a sandbox, keeps its data and can ask the assistant. */
export function AddedPage({ feature }: { feature: AppFeature }): React.JSX.Element {
  const { product, desk, go, theme } = useApp();
  const key = `${desk.key}:${feature.id}`;
  // Read once: what the page keeps while it is open must not start it again.
  const html = useMemo(() => {
    const saved = (kept.get().by[key] ?? 'null').replace(/</g, '\\u003c');
    return `<script>window.app={saved:${saved},ask:function(t){parent.postMessage({mw:'ask',text:String(t)},'*')},save:function(d){window.app.saved=d;parent.postMessage({mw:'save',data:JSON.stringify(d===undefined?null:d)},'*')}}</script>${feature.html ?? ''}`;
  }, [key, feature.html]);
  const css = useMemo(() => {
    const probe = document.createElement('div');
    probe.className = theme;
    probe.hidden = true;
    document.body.append(probe);
    const style = getComputedStyle(probe);
    const vars = NAMES.map((name) => `${name}:${style.getPropertyValue(name)}`).join(';');
    const scheme = theme.split(' ').includes('dark') ? 'dark' : 'light';
    probe.remove();
    return `:root{${vars};color-scheme:${scheme}}html,body{background:var(--page)!important;color:var(--ink);font-family:system-ui,sans-serif}`;
  }, [theme]);
  return (
    <div className='flex min-h-0 flex-1 flex-col pt-13'>
      <div className='flex items-center gap-2 px-4 pb-2'>
        <h1 className='text-[17px] font-semibold'>{feature.name}</h1>
        {feature.stage === 'preview' && <Early />}
      </div>
      <HtmlFrame
        key={key}
        html={html}
        css={css}
        scripts
        title={feature.name}
        className='min-h-0 flex-1'
        onMessage={(data) => {
          const { mw, text, data: value } = (data ?? {}) as { mw?: string; text?: string; data?: string };
          if (mw === 'ask' && typeof text === 'string' && text.trim())
            go('chat', startChat(product.id, { text: text.slice(0, 8000), files: [] }));
          if (mw === 'save' && typeof value === 'string' && value.length < MOST_KEPT)
            kept.set((s) => void (s.by[key] = value));
        }}
      />
    </div>
  );
}
