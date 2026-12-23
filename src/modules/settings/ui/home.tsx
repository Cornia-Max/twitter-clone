import { useState } from 'react';
import {
  AppWindow,
  BatteryFull,
  BellRing,
  FastForward,
  HardDrive,
  LockKeyhole,
  MapPin,
  MoonStar,
  Palette,
  Search,
  Settings2,
  Smartphone,
  ShipWheel,
  Sparkles,
  Sun,
  TabletSmartphone,
  UserRound,
  Volume2,
  Wifi,
  X
} from 'lucide-react';
import { useBattery } from '@/os/shell/battery';
import { openApp, os } from '@/os/api';
import { update } from '@/os/shell/updates';
import { useAccount } from '@/world/accounts';
import { autopilot, running } from '@/world/autopilot';
import { helper } from '@/world/helper';
import { replyTimeInWords, useReplyTime } from '@/world/pace';
import { usePlayer } from '@/world/player';
import { secrets, settings } from '@/world/settings';
import { stories } from '@/world/story/state';
import { Avatar } from '@/ui/avatar';
import { BrandLogo } from '@/ui/brand-logo';
import { FOCUS } from '../shared/controls';
import { Badge, Empty, Group, Row, useNav } from './kit';
import { searchIndex } from './search-index';
import type { Tone } from './kit';

interface Entry {
  to: string;
  title: string;
  detail: string;
  icon: React.ReactNode;
  tone?: Tone;
  /** Further routes that belong to this entry in the two-pane layout. */
  covers?: string[];
}

function useEntries(): Entry[][] {
  const { hasKey } = secrets.use((s) => ({ hasKey: Boolean(s.anthropicKey) }));
  const model = settings.use((s) => s.model?.name);
  const { theme, dnd, muted, volume, wifi, airplane } = os.use((s) => ({
    theme: s.theme,
    dnd: s.quick.dnd,
    muted: s.muted.length,
    volume: s.volume,
    wifi: s.quick.wifi,
    airplane: s.quick.airplane
  }));
  const battery = useBattery();
  const replyTime = useReplyTime();
  const helps = helper.use((s) => ({
    on: s.on,
    alone: s.all.on || Object.values(s.standing).some((one) => one.on)
  }));
  const { flying } = autopilot.use((s) => ({
    flying: running(s)
      .map(({ name }) => name)
      .join(', ')
  }));
  const told = stories.use((s) => s.items.filter(({ goneAt, endedAt }) => !goneAt && !endedAt).length);
  const me = usePlayer();
  const updateReady = update.use((s) => s.ready);
  return [
    [
      {
        to: '/claude',
        title: 'Claude & world',
        detail: hasKey
          ? `${model ?? 'Connected'}, budget, activity, backup`
          : 'Not connected: the world is quiet',
        icon: <BrandLogo brand='claude' size={40} variant='tile' className='rounded-full!' />,
        covers: ['/activity', '/cash', '/data', '/memory']
      },
      {
        to: '/time',
        title: 'Speed & time',
        detail:
          replyTime === null
            ? 'Others reply in real time'
            : `Others reply: ${replyTimeInWords(replyTime).toLowerCase()}`,
        icon: <FastForward />,
        tone: 'orange'
      },
      {
        to: '/helper',
        title: 'Writing help',
        detail: !helps.on ? 'Off' : helps.alone ? 'On, and answers for you' : 'Suggested answers, advice',
        icon: <Sparkles />,
        tone: 'blue'
      },
      {
        to: '/autopilot',
        title: 'Autopilot',
        detail: flying ? `Runs ${flying}` : 'Runs your company while you rest',
        icon: <ShipWheel />,
        tone: 'green'
      },
      {
        to: '/story',
        title: 'Story',
        detail: told
          ? `${told === 1 ? 'One thing is' : `${told} things are`} true because you said so`
          : 'Say what is true in this world',
        icon: <BrandLogo brand='story' size={40} variant='tile' className='rounded-full!' />
      }
    ],
    [
      {
        to: '/network',
        title: 'Network & internet',
        detail: airplane && !wifi ? 'Airplane mode' : wifi ? 'Wi-Fi, mobile, airplane mode' : 'Mobile data',
        icon: <Wifi />,
        tone: 'blue'
      },
      {
        to: '/devices',
        title: 'Connected devices',
        detail: 'Bluetooth',
        icon: <TabletSmartphone />,
        tone: 'teal'
      }
    ],
    [
      {
        to: '/apps',
        title: 'Apps',
        detail: 'Installed apps, notifications, uninstall',
        icon: <AppWindow />,
        tone: 'orange'
      },
      {
        to: '/notifications',
        title: 'Notifications',
        detail: muted ? `Off for ${muted} ${muted === 1 ? 'app' : 'apps'}` : 'History, apps',
        icon: <BellRing />,
        tone: 'red'
      },
      {
        to: '/dnd',
        title: 'Do Not Disturb',
        detail: dnd ? 'On' : 'Off',
        icon: <MoonStar />,
        tone: 'purple'
      },
      {
        to: '/sound',
        title: 'Sound',
        detail: volume ? `Volume ${Math.round(volume * 100)}%` : 'Silent',
        icon: <Volume2 />,
        tone: 'pink'
      },
      {
        to: '/display',
        title: 'Display',
        detail: `${theme === 'dark' ? 'Dark' : 'Light'} theme, brightness, screen size`,
        icon: <Sun />,
        tone: 'amber'
      },
      {
        to: '/wallpaper',
        title: 'Wallpaper & style',
        detail: 'Colours follow the wallpaper',
        icon: <Palette />,
        tone: 'purple'
      }
    ],
    [
      {
        to: '/storage',
        title: 'Storage',
        detail: 'Files, servers, sites and repositories',
        icon: <HardDrive />,
        tone: 'green'
      },
      {
        to: '/battery',
        title: 'Battery',
        detail: battery
          ? `${Math.round(battery.level * 100)}%${battery.charging ? ', charging' : ''}`
          : 'Battery Saver',
        icon: <BatteryFull />,
        tone: 'lime'
      }
    ],
    [
      {
        to: '/security',
        title: 'Security',
        detail: me?.pin ? 'Screen lock: PIN' : 'Screen lock: none',
        icon: <LockKeyhole />,
        tone: 'green'
      },
      {
        to: '/location',
        title: 'Location',
        detail: me ? [me.home.city, me.home.country].filter(Boolean).join(', ') : 'Not set',
        icon: <MapPin />,
        tone: 'sky'
      },
      {
        to: '/accounts',
        title: 'Passwords & accounts',
        detail: 'Every sign-in you made here',
        icon: <UserRound />,
        tone: 'blue'
      }
    ],
    [
      {
        to: '/system',
        title: 'System',
        detail: updateReady ? 'Update ready' : 'Updates, units, date and time, restart',
        icon: <Settings2 />,
        tone: 'grey'
      },
      {
        to: '/about',
        title: 'About phone',
        detail: me ? `${me.firstName}’s phone` : 'This phone',
        icon: <Smartphone />,
        tone: 'grey'
      }
    ]
  ];
}

function Profile(): React.JSX.Element {
  const google = useAccount('google');
  const me = usePlayer();
  const name = google?.displayName ?? (me ? `${me.firstName} ${me.lastName}`.trim() : 'You');
  return (
    <Group>
      <Row
        to='/google'
        icon={<Avatar src={google?.avatarUrl} name={name} size={40} />}
        title={name}
        detail={google ? 'Google services and preferences' : 'Sign in to your Google Account'}
      />
    </Group>
  );
}

function Results({ query }: { query: string }): React.JSX.Element {
  const { navigate } = useNav();
  const hits = searchIndex(query);
  if (!hits.length)
    return (
      <Empty icon={<Search />} title={`No results for “${query.trim()}”`}>
        Try another word, such as “dark theme” or “budget”.
      </Empty>
    );
  return (
    <Group>
      {hits.map(({ to, title, trail }) => (
        <Row
          key={to + title}
          title={title}
          detail={trail}
          onClick={() => (to === '/story' ? openApp('story') : navigate(to))}
        />
      ))}
    </Group>
  );
}

export function Home({ route }: { route: string }): React.JSX.Element {
  const { navigate, wide } = useNav();
  const [query, setQuery] = useState('');
  const entries = useEntries();
  const current = (entry: Entry): boolean =>
    wide &&
    [entry.to, ...(entry.covers ?? [])].some(
      (at) => route === at || route.startsWith(`${at}/`) || (route === '/' && at === '/claude')
    );
  return (
    <div className='thin-scrollbar h-full overflow-y-auto overscroll-contain'>
      <div className='mx-auto max-w-[680px] px-4 pb-10'>
        <h1 className='px-2 pt-14 pb-6 text-[36px] leading-[44px]'>Settings</h1>
        <div className='sticky top-0 z-10 -mx-1 bg-(--m-bg) px-1 pt-2 pb-4'>
          <div
            role='search'
            className='flex h-14 items-center gap-4 rounded-full bg-(--m-card) px-5 outline-(--m-accent) focus-within:outline-2'
          >
            <Search size={22} className='shrink-0 text-(--m-sub)' />
            <input
              type='search'
              aria-label='Search Settings'
              placeholder='Search Settings'
              value={query}
              className='h-full min-w-0 flex-1 bg-transparent text-[16px] outline-none placeholder:text-(--m-sub) [&::-webkit-search-cancel-button]:hidden'
              onChange={(event) => setQuery(event.target.value)}
              onKeyDown={(event) => {
                if (event.key === 'Escape' && query) {
                  event.stopPropagation();
                  setQuery('');
                }
                const first = searchIndex(query)[0];
                if (event.key === 'Enter' && first)
                  if (first.to === '/story') openApp('story');
                  else navigate(first.to);
              }}
            />
            {query && (
              <button
                aria-label='Clear search'
                className={`-mr-2 grid h-10 w-10 place-items-center rounded-full hover:bg-(--m-text)/8 ${FOCUS}`}
                onClick={() => setQuery('')}
              >
                <X size={20} />
              </button>
            )}
          </div>
        </div>
        {query.trim() ? (
          <Results query={query} />
        ) : (
          <div className='flex flex-col gap-4'>
            <Profile />
            {entries.map((group) => (
              <Group key={group[0].to}>
                {group.map((entry) => (
                  <Row
                    key={entry.to}
                    title={entry.title}
                    detail={entry.detail}
                    selected={current(entry)}
                    icon={entry.tone ? <Badge tone={entry.tone}>{entry.icon}</Badge> : entry.icon}
                    // Side by side, switching pages is not a step deeper.
                    onClick={() =>
                      // The notebook is an app of its own.
                      entry.to === '/story'
                        ? openApp('story')
                        : navigate(entry.to, { replace: wide && route !== '/' })
                    }
                  />
                ))}
              </Group>
            ))}
          </div>
        )}
      </div>
    </div>
  );
}
