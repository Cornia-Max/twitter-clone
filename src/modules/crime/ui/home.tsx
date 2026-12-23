import cn from 'clsx';
import {
  Activity,
  BatteryCharging,
  BellRing,
  Car,
  Cat,
  DoorOpen,
  Fuel,
  House,
  Lightbulb,
  Lock,
  Plus,
  RefrigeratorIcon,
  Router,
  SatelliteDish,
  ShieldCheck,
  Siren,
  TriangleAlert,
  User,
  Video,
  VideoOff,
  Zap
} from 'lucide-react';
import { DAY, MINUTE, SECOND, useNow } from '@/kernel/clock';
import { tryService } from '@/kernel/services';
import { isOnline, openUrl, os, toast, wifiState } from '@/os/api';
import { getPlayer } from '@/world/player';
import { usd } from '@/world/money';
import {
  FUEL_MAX,
  fuelPrice,
  hoursLeft,
  powerAt,
  refuel,
  serversAtHome,
  serversOnBackup,
  span,
  startGenerator
} from '../engine/energy';
import { GEAR_NAME, nameOf } from '../engine/gear';
import { homePlace } from '../engine/home';
import { dismiss, firm, guard, hire, priceOf, repair, repairPrice, running } from '../engine/protect';
import { breakIns, sourceOf } from '../engine/risk';
import { crime } from '../engine/state';
import { askPay, Button, Heading, Page, Row, SUB, TAP, TILE } from './kit';
import { Picture } from './picture';
import type {} from '@/contracts/emergency';
import type { ReactNode } from 'react';
import type { Gear, GearKind, Theft } from '@/contracts/crime';
import type { SurfaceProps } from '@/contracts/module';
import type { Ms } from '@/contracts/common';
import type { EventKind, HomeEvent } from '../engine/state';

const zone = (): string | undefined => getPlayer()?.home.timezone;
const clockOf = (at: Ms, seconds = false): string =>
  new Date(at).toLocaleTimeString('en-US', {
    timeZone: zone(),
    hour: 'numeric',
    minute: '2-digit',
    ...(seconds && { second: '2-digit' })
  });
const dayOf = (at: Ms, now: Ms): string => {
  const day = (ms: Ms): string => new Date(ms).toLocaleDateString('sv-SE', { timeZone: zone() });
  if (day(at) === day(now)) return 'Today';
  if (day(at) === day(now - DAY)) return 'Yesterday';
  return new Date(at).toLocaleDateString('en-US', {
    timeZone: zone(),
    weekday: 'long',
    month: 'long',
    day: 'numeric'
  });
};
/** In the middle of a sentence. */
const dayIn = (at: Ms, now: Ms): string =>
  dayOf(at, now).replace(/^(Today|Yesterday)$/, (day) => day.toLowerCase());
const hourOf = (at: Ms): number => {
  const [h, m] = new Date(at)
    .toLocaleTimeString('sv-SE', { timeZone: zone(), hour: '2-digit', minute: '2-digit' })
    .split(':')
    .map(Number);
  return h + m / 60;
};

const EVENT_ICON: Record<EventKind, typeof User> = {
  person: User,
  cat: Cat,
  car: Car,
  light: Lightbulb,
  alarm: Siren,
  power: Zap,
  line: Router,
  device: Plus,
  fridge: RefrigeratorIcon
};
const GEAR_ICON: Record<GearKind, typeof User> = {
  camera: Video,
  light: Lightbulb,
  lock: Lock,
  alarm: BellRing,
  ups: BatteryCharging,
  station: BatteryCharging,
  generator: Fuel,
  satellite: SatelliteDish,
  'backup-line': Router
};

const openTheft = (thefts: Theft[], at: Ms): Theft | undefined =>
  thefts.findLast((theft) => theft.target === 'home' && theft.broken && theft.at <= at);

/** What this camera shows at a moment: now, or when something was seen. */
function View({ gear, at, event }: { gear: Gear; at: Ms; event?: HomeEvent }): React.JSX.Element {
  const { thefts, gear: all } = crime.use();
  const outages = tryService('local');
  const theft = thefts.find(({ id }) => id === event?.theftId);
  const moment =
    theft && event ? theft.moments.findIndex(({ after }) => theft.at + after * MINUTE === event.at) : -1;
  const leaving = theft && moment >= theft.moments.length / 2 && theft.outcome === 'taken';
  const open = openTheft(thefts, at);
  const down = outages?.outage();
  const stolen = theft && !leaving ? [] : (open?.taken ?? []).filter(({ machineId }) => machineId);
  return (
    <Picture
      label={event ? `${nameOf(gear)}: ${event.text}` : `${nameOf(gear)}, live`}
      view={gear.view ?? 'door'}
      hour={hourOf(at)}
      dark={Boolean(down && down.startedAt <= at)}
      light={all.some(({ kind }) => kind === 'light')}
      open={Boolean(open && at > open.at + MINUTE)}
      who={
        !event
          ? null
          : event.kind === 'cat'
            ? 'cat'
            : /two |they |people|men\b|figures/i.test(event.text)
              ? 'two'
              : 'person'
      }
      carries={Boolean(leaving)}
      servers={[
        ...stolen.map(() => 'gone' as const),
        ...serversAtHome().map(({ status }) =>
          ['running', 'degraded'].includes(status) ? ('on' as const) : ('off' as const)
        )
      ]}
    />
  );
}

const Badge = ({ live, text }: { live?: boolean; text: string }): React.JSX.Element => (
  <span className='inline-flex h-7 items-center gap-1.5 rounded-full bg-black/60 px-3 text-[13px] font-medium text-white tabular-nums'>
    {live && <span className='size-2 rounded-full bg-[#ff5449]' />}
    {text}
  </span>
);

/** The camera hangs on the router at home, and the router on the socket. */
const cameraProblem = (): string | undefined => {
  const cut = os.get().cut;
  if (cut.includes('electricity')) return 'Offline: no power at home';
  if (cut.includes('internet')) return 'Offline: no internet at home';
  return isOnline() ? undefined : 'Your phone is offline';
};

function CameraTile({ gear, now, onClick }: { gear: Gear; now: Ms; onClick: () => void }): React.JSX.Element {
  os.use((s) => s.cut);
  const problem = cameraProblem();
  return (
    <button
      type='button'
      onClick={onClick}
      className={cn(
        'relative block aspect-video w-full overflow-hidden rounded-[24px] bg-[#202124] text-left',
        TAP
      )}
    >
      {problem ? (
        <span className='absolute inset-0 grid place-content-center justify-items-center gap-2 text-[14px] text-white/80'>
          <VideoOff size={26} />
          {problem}
        </span>
      ) : (
        <View gear={gear} at={now} />
      )}
      <span className='absolute top-3 left-3'>{!problem && <Badge live text='Live' />}</span>
      <span className='absolute bottom-3 left-4 text-[16px] font-medium text-white [text-shadow:0_1px_3px_rgb(0_0_0/.8)]'>
        {nameOf(gear)}
      </span>
    </button>
  );
}

const Tile = ({
  icon: Icon,
  title,
  text,
  on,
  bad,
  onClick
}: {
  icon: typeof User;
  title: string;
  text: string;
  on?: boolean;
  bad?: boolean;
  onClick: () => void;
}): React.JSX.Element => (
  <button
    type='button'
    onClick={onClick}
    className={cn(
      'flex min-h-[84px] min-w-0 items-center gap-3 rounded-[24px] px-4 text-left',
      TAP,
      bad
        ? 'bg-[#f9dedc] text-[#410e0b] dark:bg-[#601410] dark:text-[#f9dedc]'
        : on
          ? 'bg-[#d3e3fd] text-[#041e49] dark:bg-[#0842a0] dark:text-[#d3e3fd]'
          : 'bg-white dark:bg-[#1e1f20]'
    )}
  >
    <Icon size={24} className='shrink-0' />
    <span className='min-w-0'>
      <span className='line-clamp-2 text-[15px] leading-5 font-medium'>{title}</span>
      <span className='line-clamp-2 text-[13px] leading-[18px] opacity-80'>{text}</span>
    </span>
  </button>
);

const police = (): void => void tryService('emergency')?.openDialler();

/** The last thing that needs somebody, first of all where something is gone: it counts until the door is repaired. */
const troubleAtHome = (thefts: Theft[]): Theft | undefined => {
  const open = thefts.filter(({ target, broken, knownAt }) => target === 'home' && broken && knownAt);
  return open.findLast(({ outcome }) => outcome === 'taken') ?? open.at(-1);
};

function Trouble({ go }: { go: (to: string) => void }): React.JSX.Element | null {
  const thefts = crime.use((s) => s.thefts);
  const theft = troubleAtHome(thefts);
  if (!theft) return null;
  return (
    <section className='rounded-[24px] bg-[#f9dedc] p-5 text-[#410e0b] dark:bg-[#601410] dark:text-[#f9dedc]'>
      <h2 className='flex items-center gap-2 text-[17px] font-medium'>
        <DoorOpen size={22} /> {theft.outcome === 'taken' ? 'Break-in at home' : 'Somebody tried to break in'}
      </h2>
      <p className='mt-1 text-[14px] leading-5'>
        {clockOf(theft.at)}. {theft.found}
      </p>
      {theft.taken.length > 0 && (
        <p className='mt-1 text-[14px] leading-5 font-medium'>
          Gone: {theft.taken.map(({ title }) => title).join(', ')}
        </p>
      )}
      <div className='mt-3 flex flex-wrap gap-2'>
        <Button onClick={police} className='bg-[#b3261e]! text-white!'>
          Call the police
        </Button>
        <Button tone='tonal' onClick={() => go('/security')}>
          What to do
        </Button>
      </div>
    </section>
  );
}

function Home({ navigate }: SurfaceProps): React.JSX.Element {
  const now = useNow(10 * SECOND);
  const { gear, events } = crime.use();
  os.use((s) => s.cut);
  const power = powerAt(now);
  const unpaid = !power.off && os.get().cut.includes('electricity');
  const cameras = gear.filter(({ kind }) => kind === 'camera');
  const backup = gear.filter(({ kind }) => ['ups', 'station', 'generator'].includes(kind));
  const wifi = wifiState(os.get());
  const line = tryService('local')?.lineOutage?.();
  const second = gear.some(({ kind }) => kind === 'satellite' || kind === 'backup-line');
  const theft = openTheft(crime.get().thefts, now);
  const latest = events
    .filter(({ at }) => at <= now && now - at < 7 * DAY)
    .slice(-3)
    .reverse();
  return (
    <Page
      title='Home'
      end={
        <button
          type='button'
          aria-label='Add a device'
          onClick={() => navigate('/add')}
          className={cn('grid size-12 place-items-center rounded-full', TAP)}
        >
          <Plus size={24} />
        </button>
      }
    >
      <Trouble go={navigate} />
      {cameras.map((one) => (
        <CameraTile key={one.id} gear={one} now={now} onClick={() => navigate(`/camera/${one.id}`)} />
      ))}
      <div className='grid grid-cols-2 gap-3'>
        <Tile
          icon={Zap}
          title='Power'
          text={
            power.off
              ? power.on
                ? `On ${power.generator ? 'the generator' : 'battery'}, ${span(hoursLeft(power))} left`
                : 'No power from the street'
              : unpaid
                ? 'Disconnected: unpaid bill'
                : backup.length
                  ? 'On, backup ready'
                  : 'On'
          }
          on={!power.off && !unpaid}
          bad={unpaid || (power.off && !power.on)}
          onClick={() => navigate('/power')}
        />
        <Tile
          icon={Router}
          title='Wi-Fi'
          text={
            {
              on: line && second ? 'On, over the second line' : 'On',
              dead: 'No internet',
              gone: 'Router is off',
              off: 'Off on this phone'
            }[wifi]
          }
          on={wifi === 'on'}
          bad={wifi === 'dead' || wifi === 'gone'}
          onClick={() => navigate('/power')}
        />
        <Tile
          icon={theft ? DoorOpen : Lock}
          title='Front door'
          text={
            theft ? 'Damaged, open' : gear.some(({ kind }) => kind === 'lock') ? 'Locked, deadbolt' : 'Locked'
          }
          on={!theft && gear.some(({ kind }) => kind === 'lock')}
          bad={Boolean(theft)}
          onClick={() => navigate('/security')}
        />
        <Tile
          icon={ShieldCheck}
          title='Security'
          text={
            running('guard')
              ? `${guard()?.name.split(' ')[0]} at night`
              : gear.some(({ kind }) => kind === 'alarm')
                ? running('alarm')
                  ? 'Alarm on, watched'
                  : 'Alarm on'
                : 'No alarm'
          }
          on={running() || gear.some(({ kind }) => kind === 'alarm')}
          onClick={() => navigate('/security')}
        />
      </div>
      {latest.length > 0 && (
        <>
          <Heading>Lately</Heading>
          <div className={cn(TILE, 'p-1')}>
            {latest.map((event) => (
              <EventRow key={event.id} event={event} now={now} go={navigate} />
            ))}
          </div>
        </>
      )}
      {!cameras.length && (
        <div className={cn(TILE, 'flex flex-wrap items-center gap-x-4 gap-y-3 p-5')}>
          <Video size={26} className='shrink-0' />
          <p className='min-w-48 flex-1 text-[15px] leading-5'>
            With a camera you see who is at the door, also at night.
          </p>
          <Button tone='tonal' onClick={() => navigate('/add')}>
            Add a device
          </Button>
        </div>
      )}
    </Page>
  );
}

function EventRow({
  event,
  now,
  go
}: {
  event: HomeEvent;
  now: Ms;
  go: (to: string) => void;
}): React.JSX.Element {
  const Icon = EVENT_ICON[event.kind];
  const camera = crime.use((s) => s.gear).find(({ id, kind }) => id === event.gearId && kind === 'camera');
  const seen = camera && event.kind !== 'device';
  return (
    <Row
      icon={<Icon size={22} />}
      title={event.text}
      text={`${dayOf(event.at, now)}, ${clockOf(event.at)}${seen ? `, ${nameOf(camera)}` : ''}`}
      onClick={seen ? () => go(`/camera/${camera.id}?at=${event.at}`) : undefined}
      end={
        seen && (
          <span className='block h-[52px] w-[92px] overflow-hidden rounded-xl bg-black'>
            <View gear={camera} at={event.at} event={event} />
          </span>
        )
      }
    />
  );
}

function Camera({ path, navigate, back }: SurfaceProps): React.JSX.Element {
  const now = useNow(SECOND);
  const { gear, events } = crime.use();
  os.use((s) => s.cut);
  const [, id, at] = /^\/camera\/([^?/]+)(?:\?at=(\d+))?/.exec(path) ?? [];
  const one = gear.find((each) => each.id === id);
  if (!one)
    return (
      <Page title='Camera' back={back}>
        <p className={SUB}>This camera is not here any more.</p>
      </Page>
    );
  const history = events
    .filter((event) => event.gearId === one.id && event.kind !== 'device' && event.at <= now)
    .reverse();
  const event = at ? history.find((each) => each.at === Number(at)) : undefined;
  const problem = event ? undefined : cameraProblem();
  const shown = event ? event.at + ((now - event.at) % (20 * SECOND)) : now;
  return (
    <Page title={nameOf(one)} back={back}>
      <div className='relative -mx-4 aspect-video overflow-hidden bg-[#111] @lg/home:mx-0 @lg/home:rounded-[24px]'>
        {problem ? (
          <div className='absolute inset-0 grid place-content-center justify-items-center gap-2 text-[15px] text-white/80'>
            <VideoOff size={30} />
            {problem}
          </div>
        ) : (
          <View gear={one} at={event ? event.at : now} event={event} />
        )}
        <div className='absolute top-3 right-3 left-3 flex justify-between gap-2'>
          {!problem && <Badge live={!event} text={event ? 'Recorded' : 'Live'} />}
          {!problem && <Badge text={clockOf(shown, true)} />}
        </div>
      </div>
      {event && (
        <div className='flex flex-wrap gap-2'>
          <Button tone='tonal' onClick={() => navigate(`/camera/${one.id}`, { replace: true })}>
            Go to live
          </Button>
          {event.theftId && <Button onClick={police}>Call the police</Button>}
        </div>
      )}
      <Heading>What it saw</Heading>
      {history.length ? (
        <div className={cn(TILE, 'p-1')}>
          {history.slice(0, 30).map((each) => (
            <EventRow key={each.id} event={each} now={now} go={(to) => navigate(to, { replace: true })} />
          ))}
        </div>
      ) : (
        <p className={cn('px-1', SUB)}>Nobody yet. You get a notification when it sees a person.</p>
      )}
    </Page>
  );
}

const shop = (query: string): void => openUrl(`https://www.amazon.com/s?k=${encodeURIComponent(query)}`);

function PowerPage({ back }: SurfaceProps): React.JSX.Element {
  const now = useNow(5 * SECOND);
  const { gear, energy } = crime.use();
  const local = tryService('local');
  const power = powerAt(now);
  const outage = local?.outage();
  const line = local?.lineOutage?.();
  const batteries = gear.filter(({ kind }) => kind === 'ups' || kind === 'station');
  const dark = power.off && !power.on;
  const second = gear.find(({ kind }) => kind === 'satellite' || kind === 'backup-line');
  const share = power.capacityWh ? power.wh / power.capacityWh : 0;
  const company = local?.provider('electricity');
  const net = local?.provider('internet');
  const act = (result: { ok: boolean; message?: string }): void => {
    if (!result.ok) toast(result.message ?? 'That did not work.');
  };
  return (
    <Page title='Power and internet' back={back}>
      <div className={cn(TILE, 'p-1')}>
        <Row
          icon={<Zap size={22} />}
          title={outage ? 'No power from the street' : 'Power from the street'}
          text={
            outage
              ? `Since ${clockOf(outage.startedAt)}: ${outage.cause}. ${company?.name ?? 'The company'} expects it back ${dayIn(outage.expectedAt, now)}, ${clockOf(outage.expectedAt)}.`
              : (company?.name ?? 'On')
          }
          onClick={company && (() => openUrl(company.website))}
        />
        <Row
          icon={<Router size={22} />}
          title={line ? 'The internet line is dead' : 'Internet line'}
          text={
            line
              ? `Since ${clockOf(line.startedAt)}: ${line.cause}. ${net?.name ?? 'The company'} expects it back ${dayIn(line.expectedAt, now)}, ${clockOf(line.expectedAt)}.${second && !dark ? ` ${nameOf(second)} has taken over.` : ''}`
              : (net?.name ?? 'On')
          }
          onClick={net && (() => openUrl(net.website))}
        />
      </div>

      <Heading>Your own power</Heading>
      {batteries.length > 0 && (
        <section className={cn(TILE, 'p-5')}>
          <div className='flex items-end justify-between gap-4'>
            <div>
              <p className='text-[44px] leading-none font-light tabular-nums'>{Math.round(share * 100)}%</p>
              <p className={cn('mt-2', SUB)}>
                {power.off
                  ? power.wh > 0.5
                    ? `About ${span(hoursLeft(power))} left`
                    : 'Empty'
                  : share > 0.99
                    ? `Full, ${Math.round(power.wh)} Wh. Lasts about ${span(hoursLeft({ ...power, generator: false }))}`
                    : `Charging, ${Math.round(power.wh)} of ${Math.round(power.capacityWh)} Wh`}
              </p>
            </div>
            <BatteryCharging size={30} className='text-[#188038] dark:text-[#81c995]' />
          </div>
          <div className='mt-4 h-2.5 overflow-hidden rounded-full bg-[#e3e3e3] dark:bg-[#444746]'>
            <div
              className={cn('h-full rounded-full', share < 0.2 ? 'bg-[#d93025]' : 'bg-[#34a853]')}
              style={{ width: `${share * 100}%` }}
            />
          </div>
          <p className={cn('mt-3', SUB)}>
            Router and home {Math.round(power.houseW)} W
            {power.serversW > 0 && `, servers ${Math.round(power.serversW).toLocaleString('en-US')} W`}. Can
            carry{' '}
            {Math.round(
              power.watts || batteries.reduce((sum, { watts = 0 }) => sum + watts, 0)
            ).toLocaleString('en-US')}{' '}
            W.
          </p>
        </section>
      )}
      {power.serversW > 0 && (batteries.length > 0 || power.generatorW > 0) && (
        <button
          type='button'
          role='switch'
          aria-checked={energy.servers}
          onClick={() => serversOnBackup(!energy.servers)}
          className={cn(TILE, TAP, 'flex min-h-16 items-center gap-4 px-5 py-3 text-left')}
        >
          <span className='min-w-0 flex-1'>
            <span className='block text-[16px]'>Keep the servers running too</span>
            <span className={cn('block', SUB)}>
              {energy.servers && !power.carriesServers
                ? 'They need more than it can give. They go off, the router stays on.'
                : 'Without them it lasts longer.'}
            </span>
          </span>
          <span
            className={cn(
              'flex h-8 w-13 shrink-0 items-center rounded-full border-2 px-1 transition-colors',
              energy.servers
                ? 'justify-end border-[#0b57d0] bg-[#0b57d0] dark:border-[#a8c7fa] dark:bg-[#a8c7fa]'
                : 'border-[#747775] bg-transparent'
            )}
          >
            <span
              className={cn(
                'size-5 rounded-full',
                energy.servers ? 'bg-white dark:bg-[#062e6f]' : 'bg-[#747775]'
              )}
            />
          </span>
        </button>
      )}
      {power.generatorW > 0 && (
        <section className={cn(TILE, 'p-5')}>
          <h3 className='flex items-center gap-3 text-[17px] font-medium'>
            <Fuel size={22} /> Generator
          </h3>
          <p className={cn('mt-1', SUB)}>
            {power.generator ? `Running outside, about ${span(hoursLeft(power))} left. ` : ''}
            {power.fuelL.toFixed(1)} of {FUEL_MAX} L of gasoline, up to{' '}
            {power.generatorW.toLocaleString('en-US')} W
          </p>
          <div className='mt-3 flex flex-wrap gap-2'>
            <Button
              onClick={() => act(startGenerator(!power.generator))}
              disabled={!power.off && !power.generator}
            >
              {power.generator ? 'Stop' : 'Start'}
            </Button>
            <Button
              tone='tonal'
              disabled={FUEL_MAX - power.fuelL < 1}
              onClick={() =>
                void askPay({
                  title: 'Get gasoline',
                  text: `${Math.round(FUEL_MAX - power.fuelL)} L, into the tank and a can.`,
                  cents: fuelPrice(),
                  pay: refuel
                })
              }
            >
              Get gasoline
            </Button>
          </div>
          {!power.off && <p className={cn('mt-3', SUB)}>It can be started when the power is out.</p>}
        </section>
      )}
      <div className={cn(TILE, 'p-1')}>
        {!batteries.length && (
          <Row
            icon={<BatteryCharging size={22} />}
            title='Battery'
            text='Keeps the router and the fridge going for hours'
            onClick={() => shop('portable power station')}
          />
        )}
        {!power.generatorW && (
          <Row
            icon={<Fuel size={22} />}
            title='Generator'
            text='Runs as long as there is gasoline'
            onClick={() => shop('inverter generator')}
          />
        )}
        {second ? (
          <Row
            icon={<SatelliteDish size={22} />}
            title={nameOf(second)}
            text={dark ? 'Off, there is no power' : line ? 'In use now' : 'Takes over when the line is dead'}
          />
        ) : (
          <Row
            icon={<SatelliteDish size={22} />}
            title='A second way to the internet'
            text='A dish or a router with a SIM needs no cable in the street'
            onClick={() => shop('backup internet')}
          />
        )}
      </div>
    </Page>
  );
}

function SecurityPage({ back }: SurfaceProps): React.JSX.Element {
  const now = useNow(MINUTE);
  const { gear, thefts, service } = crime.use();
  const place = homePlace();
  const theft = troubleAtHome(thefts);
  const reports = tryService('emergency')?.reports() ?? [];
  const insurer = tryService('local')?.insurer?.();
  const has = (kind: GearKind): boolean => gear.some((one) => one.kind === kind);
  const rate = place ? breakIns(place.countryCode) * 100 : 1;
  const watched = running();
  return (
    <Page title='Security' back={back}>
      {theft && (
        <section className={cn(TILE, 'p-5')}>
          <h2 className='text-[17px] font-medium'>After the break-in</h2>
          <ol className='mt-2 grid gap-1'>
            {[
              {
                title: 'Police report',
                text: reports.some(({ at }) => at >= theft.at)
                  ? `Number ${reports.find(({ at }) => at >= theft.at)?.ref}`
                  : 'The insurer wants its number',
                done: reports.some(({ at }) => at >= theft.at),
                label: 'Call',
                run: police
              },
              {
                title: insurer?.insured ? insurer.name : 'Insurance',
                text: !insurer?.insured
                  ? 'There was no policy for your things at home'
                  : `List what is gone${theft.taken.length ? `: ${usd(theft.taken.reduce((sum, { valueCents }) => sum + valueCents, 0))} when new` : ''}`,
                label: insurer?.insured ? 'Claim' : 'Look',
                run: () =>
                  insurer && openUrl(`${insurer.website}/account/${insurer.insured ? 'support' : 'policy'}`)
              },
              {
                title: 'Repair the door',
                text: 'It does not close. They sometimes come back.',
                label: usd(repairPrice()),
                run: () =>
                  void askPay({
                    title: 'Repair the front door',
                    text: 'New frame and lock, today.',
                    cents: repairPrice(),
                    pay: (source) => repair(theft.id, source)
                  })
              }
            ].map(({ title, text, done, label, run }) => (
              <li key={title} className='flex min-h-14 items-center gap-3'>
                <span className='min-w-0 flex-1'>
                  <span className='block text-[16px]'>{title}</span>
                  <span className={cn('block', SUB)}>{text}</span>
                </span>
                {!done && (
                  <Button tone='tonal' onClick={run} className='px-5'>
                    {label}
                  </Button>
                )}
              </li>
            ))}
          </ol>
        </section>
      )}
      <Heading>At the house</Heading>
      <div className={cn(TILE, 'p-1')}>
        {(
          [
            ['lock', 'Deadbolt', 'Holds the door', 'smart deadbolt'],
            ['light', 'Floodlight', 'Lights up when somebody moves', 'motion sensor floodlight'],
            ['camera', 'Camera', 'Shows you who it is', 'nest cam'],
            ['alarm', 'Alarm', 'Loud, and it tells your phone', 'home alarm kit']
          ] as const
        ).map(([kind, title, text, query]) => {
          const Icon = GEAR_ICON[kind];
          return (
            <Row
              key={kind}
              icon={<Icon size={22} />}
              title={title}
              text={has(kind) ? 'In place' : text}
              onClick={has(kind) ? undefined : () => shop(query)}
              end={
                has(kind) ? (
                  <ShieldCheck size={22} className='text-[#188038] dark:text-[#81c995]' />
                ) : (
                  <span className='text-[14px] font-medium text-[#0b57d0] dark:text-[#a8c7fa]'>Shop</span>
                )
              }
            />
          );
        })}
      </div>
      <Heading>{firm()}</Heading>
      <div className={cn(TILE, 'grid gap-4 p-5')}>
        {(
          [
            ['alarm', 'Control room', 'When the alarm goes off, somebody rings you at once, day and night.'],
            ['guard', guard()?.name ?? 'Night guard', 'Walks around your home from ten to six, every night.']
          ] as const
        ).map(([kind, title, text]) => {
          const mine = watched && service?.kind === kind;
          return (
            <div key={kind} className='flex items-center gap-3'>
              <div className='min-w-0 flex-1'>
                <p className='text-[16px]'>{title}</p>
                <p className={SUB}>
                  {text} {usd(priceOf(kind))} a month.
                </p>
              </div>
              {mine ? (
                <Button tone='text' onClick={dismiss}>
                  End
                </Button>
              ) : (
                <Button
                  tone='tonal'
                  className='px-5'
                  onClick={() => {
                    if (kind === 'alarm' && !has('alarm')) return toast('You need an alarm first.');
                    void askPay({
                      title,
                      text,
                      cents: priceOf(kind),
                      monthly: true,
                      pay: (source) => hire(kind, source)
                    });
                  }}
                >
                  Order
                </Button>
              )}
            </div>
          );
        })}
      </div>
      {place && (
        <p className={cn('px-1', SUB)}>
          Break-ins in {place.country}: about {rate < 1 ? rate.toFixed(1) : Math.round(rate * 10) / 10} in 100
          homes a year. Source: {sourceOf(place.countryCode)}.
        </p>
      )}
      {thefts.some(({ target, knownAt }) => target === 'home' && knownAt) && (
        <>
          <Heading>What happened here</Heading>
          <div className={cn(TILE, 'p-1')}>
            {thefts
              .filter(({ target, knownAt }) => target === 'home' && knownAt)
              .reverse()
              .map((one) => (
                <Row
                  key={one.id}
                  icon={<TriangleAlert size={22} />}
                  title={
                    one.outcome === 'taken'
                      ? `Gone: ${one.taken.map(({ title }) => title).join(', ')}`
                      : 'Somebody tried to break in'
                  }
                  text={`${dayOf(one.at, now)}, ${clockOf(one.at)}. ${one.found}${one.later
                    .filter(({ secret }) => !secret)
                    .map(({ text }) => ` ${text}`)
                    .join('')}`}
                />
              ))}
          </div>
        </>
      )}
    </Page>
  );
}

function AddPage({ back }: SurfaceProps): React.JSX.Element {
  const gear = crime.use((s) => s.gear);
  const offers: [GearKind, string, string][] = [
    ['camera', 'See the door or the server room', 'nest cam'],
    ['light', 'Lights up when somebody moves', 'motion sensor floodlight'],
    ['lock', 'A door that holds', 'smart deadbolt'],
    ['alarm', 'Loud, and it tells your phone', 'home alarm kit'],
    ['station', 'Hours of power when the street has none', 'portable power station'],
    ['generator', 'Runs as long as there is gasoline', 'inverter generator'],
    ['satellite', 'Internet without a cable', 'satellite internet kit'],
    ['backup-line', 'Mobile internet that takes over by itself', 'backup internet']
  ];
  return (
    <Page title='Add a device' back={back}>
      <p className={cn('px-1', SUB)}>Everything you buy shows up here by itself when it is delivered.</p>
      <div className={cn(TILE, 'p-1')}>
        {offers.map(([kind, text, query]) => {
          const Icon = GEAR_ICON[kind];
          return (
            <Row
              key={kind}
              icon={<Icon size={22} />}
              title={GEAR_NAME[kind]}
              text={text}
              onClick={() => shop(query)}
              end={<span className='text-[14px] font-medium text-[#0b57d0] dark:text-[#a8c7fa]'>Shop</span>}
            />
          );
        })}
      </div>
      {gear.length > 0 && (
        <>
          <Heading>Yours</Heading>
          <div className={cn(TILE, 'p-1')}>
            {gear.map((one) => {
              const Icon = GEAR_ICON[one.kind];
              return (
                <Row
                  key={one.id}
                  icon={<Icon size={22} />}
                  title={nameOf(one)}
                  text={one.title.split(',')[0]}
                />
              );
            })}
          </div>
        </>
      )}
    </Page>
  );
}

function ActivityPage({ navigate }: SurfaceProps): React.JSX.Element {
  const now = useNow(MINUTE);
  const events = crime.use((s) => s.events);
  const days = new Map<string, HomeEvent[]>();
  for (const event of [...events].reverse()) {
    if (event.at > now) continue;
    const day = dayOf(event.at, now);
    days.set(day, [...(days.get(day) ?? []), event]);
  }
  return (
    <Page title='Activity'>
      {days.size ? (
        [...days].slice(0, 20).map(([day, list]) => (
          <section key={day}>
            <Heading>{day}</Heading>
            <div className={cn(TILE, 'mt-2 p-1')}>
              {list.map((event) => (
                <EventRow key={event.id} event={event} now={now} go={navigate} />
              ))}
            </div>
          </section>
        ))
      ) : (
        <p className={cn('px-1', SUB)}>Nothing has happened at home yet.</p>
      )}
    </Page>
  );
}

const TABS: [string, string, ReactNode][] = [
  ['/', 'Home', <House key='h' size={24} />],
  ['/activity', 'Activity', <Activity key='a' size={24} />]
];

export default function GoogleHome(props: SurfaceProps): React.JSX.Element {
  const { path, navigate } = props;
  const [bare] = path.split('?');
  const Screen = bare.startsWith('/camera/')
    ? Camera
    : ({ '/power': PowerPage, '/security': SecurityPage, '/add': AddPage, '/activity': ActivityPage }[bare] ??
      Home);
  const tab = TABS.some(([to]) => to === bare);
  return (
    <div className='@container/home flex h-full flex-col bg-[#f0f4f9] text-[#1f1f1f] dark:bg-[#131314] dark:text-[#e3e3e3]'>
      <Screen key={bare} {...props} />
      {tab && (
        <nav className='flex h-20 shrink-0 items-center justify-center gap-10 border-t border-black/5 bg-[#f0f4f9] dark:border-white/10 dark:bg-[#1e1f20]'>
          {TABS.map(([to, label, icon]) => (
            <button
              key={to}
              type='button'
              aria-current={bare === to ? 'page' : undefined}
              onClick={() => navigate(to, { replace: true })}
              className='grid w-20 justify-items-center gap-1 text-[12px] font-medium'
            >
              <span
                className={cn(
                  'grid h-8 w-16 place-items-center rounded-full',
                  bare === to && 'bg-[#c2e7ff] text-[#001d35] dark:bg-[#004a77] dark:text-[#c2e7ff]'
                )}
              >
                {icon}
              </span>
              {label}
            </button>
          ))}
        </nav>
      )}
    </div>
  );
}
