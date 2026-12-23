import { lazy, Suspense, useEffect, useMemo, useRef, useState } from 'react';
import cn from 'clsx';
import {
  ArrowUp,
  DoorOpen,
  FileText,
  Lock,
  LogOut,
  Mic,
  MicOff,
  RotateCw,
  Users,
  VideoOff,
  Volume2,
  VolumeX
} from 'lucide-react';
import { clock, MINUTE, useNow } from '@/kernel/clock';
import { tryService } from '@/kernel/services';
import { onBack, useOnScreen } from '@/os/api';
import { Avatar } from '@/ui/avatar';
import { Dialog } from '@/ui/dialog';
import { hasWebGl } from '@/ui/map';
import { PayWith } from '@/ui/pay-with';
import { SimMark } from '@/ui/sim-mark';
import { Spinner } from '@/ui/spinner';
import { getActor } from '@/world/actors';
import { usd } from '@/world/money';
import { getPlayer, playerName } from '@/world/player';
import { unlockVoices, useMicrophoneLine } from '@/world/voice';
import { playerLook } from '../engine/cast';
import { capital } from '../engine/localtime';
import { KIND_LABEL } from '../engine/kinds';
import {
  dismiss,
  keepQuiet,
  leave,
  loadRoom,
  roomSeed,
  moveDoor,
  payBill,
  refuseBill,
  retry,
  silence,
  speak,
  standAt,
  stepBack
} from '../engine/scene';
import { directionOf, panelOf } from '../engine/direction';
import { calledOf } from '../engine/scene-reducer';
import { looks } from '../engine/state';
import { visitOf } from '../engine/visits';
import { skyFrom } from '../engine/weather';
import { FrontDoor } from './front-door';
import { FOCUS, LINE, Pill, Round, SOFT, SURFACE, provenanceOf } from './kit';
import { useSkyAt } from './use-sky';
import { useVoices, wordsInTheAir } from './use-voices';
import type { OwnedNode } from '@/contracts/compute';
import type { PaySource } from '@/contracts/money';
import type { Figure, Rack, Room, StageTarget } from '../stage/types';
import type { Scene, SceneLine, ScenePerson } from '../engine/types';

const Stage = lazy(() => import('../stage/stage'));

/** Meant for the player's ear only. */
const isWhisper = (line: SceneLine): boolean => !!line.say && /\bwhisper/i.test(line.do ?? '');

/** Whether the player can be heard, and what of them. */
function MicrophoneLine({ on }: { on: boolean }): React.JSX.Element | null {
  const { text, onTap, trouble, words } = useMicrophoneLine(!on);
  if (!on && !trouble) return null;
  const className = cn(
    'px-5 pb-2 text-left text-[13px] leading-snug',
    trouble ? 'text-[#c5221f] dark:text-[#f28b82]' : SOFT
  );
  if (words) return <p className={cn(className, 'text-[14.5px] text-inherit')}>{words}</p>;
  return onTap ? (
    <button type='button' onClick={onTap} className={cn(className, FOCUS)}>
      {text}
    </button>
  ) : (
    <p className={className}>{text}</p>
  );
}

/** What the player's own racks look like right now, when the scene is among them. */
function racksOf(scene: Scene): Rack[] | undefined {
  if (scene.place.kind !== 'datacenter') return undefined;
  const centre = tryService('datacenter');
  if (!centre) return undefined;
  const visit = visitOf(scene.visitId);
  const wanted = new Set([scene.place.id, scene.place.name, visit?.ref].filter(Boolean));
  const all = centre.nodes();
  const site =
    centre.sites().find(({ id, name }) => wanted.has(id) || wanted.has(name)) ??
    centre.site(all.find(({ id }) => wanted.has(id))?.datacenterId ?? '');
  if (!site) return undefined;
  const byRack = new Map<number, OwnedNode[]>();
  for (const node of centre.nodes(site.id)) byRack.set(node.rack, [...(byRack.get(node.rack) ?? []), node]);
  return Array.from({ length: Math.min(24, Math.max(site.racks, byRack.size)) }, (_, i): Rack => {
    const nodes = byRack.get(i + 1) ?? byRack.get(i) ?? [];
    const has = (...states: OwnedNode['status'][]): boolean =>
      nodes.some(({ status }) => states.includes(status));
    return {
      id: `rack-${i + 1}`,
      label: `Rack ${i + 1}`,
      status: !nodes.length
        ? 'off'
        : has('offline')
          ? 'fault'
          : has('degraded', 'maintenance')
            ? 'warning'
            : 'ok'
    };
  });
}

function Beat({
  line,
  person,
  onPerson
}: {
  line: SceneLine;
  person?: ScenePerson;
  onPerson: (id: string) => void;
}): React.JSX.Element {
  if (line.by === 'world')
    return (
      <p className={cn('px-6 text-center text-[13.5px] leading-snug', SOFT)}>{capital(line.do ?? '')}</p>
    );
  if (line.by === 'player')
    return (
      <div className='flex flex-col items-end pl-12'>
        {line.do && <span className={cn('mb-0.5 pr-2 text-[12px]', SOFT)}>{line.do}</span>}
        <p className='rounded-[20px] rounded-br-md bg-[#007b8b] px-3.5 py-2 text-[15px] leading-snug whitespace-pre-wrap text-white'>
          {line.say}
        </p>
      </div>
    );
  const actor = person?.actorId ? getActor(person.actorId) : person?.stranger;
  const provenance = actor && provenanceOf(actor);
  // A voice behind the door was heard before there was a face to it.
  const name = person && line.name === person.name ? calledOf(person) : line.name;
  return (
    <div className='pr-8'>
      <button
        type='button'
        onClick={() => onPerson(line.by)}
        className={cn('flex max-w-full items-center gap-1.5 text-[12.5px] font-medium', SOFT, FOCUS)}
      >
        <span className='truncate first-letter:uppercase'>{name}</span>
        {provenance && <SimMark provenance={provenance} />}
      </button>
      {line.say && (
        <p
          className={cn(
            'mt-0.5 w-fit rounded-[20px] rounded-tl-md px-3.5 py-2 text-[15px] leading-snug whitespace-pre-wrap',
            isWhisper(line)
              ? 'border border-dashed border-[#007b8b] italic dark:border-[#7fd6e3]'
              : 'bg-[#eff1f3] dark:bg-[#2a323a]'
          )}
        >
          {line.say}
        </p>
      )}
      {line.do && (
        <p className={cn('mt-1 pl-1 text-[13.5px] leading-snug italic', SOFT)}>{capital(line.do)}</p>
      )}
    </div>
  );
}

/** A video call has no room to stand in: everybody has a tile. */
function Call({ scene, speaking }: { scene: Scene; speaking?: string }): React.JSX.Element {
  const people = scene.people.filter(({ present }) => present);
  return (
    <div className='absolute inset-0 grid auto-rows-fr grid-cols-[repeat(auto-fit,minmax(140px,1fr))] gap-2 bg-[#111418] p-3 pt-16'>
      {[
        ...people.map(({ id, name, actorId, stranger }) => ({
          id,
          name,
          src: (actorId ? getActor(actorId) : stranger)?.avatarUrl
        })),
        { id: 'player', name: `${playerName()} (you)`, src: getPlayer()?.avatarUrl }
      ].map((person) => (
        <div
          key={person.id}
          className={cn(
            'relative grid place-items-center rounded-2xl bg-[#2a2f36] transition-shadow',
            speaking === person.id && 'ring-3 ring-[#7fd6e3]'
          )}
        >
          <Avatar name={person.name} src={person.src} size={64} />
          <span className='absolute bottom-2 left-2 flex max-w-[90%] items-center gap-1.5 truncate rounded-full bg-black/50 px-2.5 py-1 text-[12px] text-white'>
            {speaking !== person.id && <MicOff size={11} />} {person.name}
          </span>
          {person.id === 'player' && (
            <VideoOff
              size={15}
              className='absolute top-2.5 right-2.5 text-white/70'
              aria-label='Your camera is off'
            />
          )}
        </div>
      ))}
    </div>
  );
}

function BillCard({ scene }: { scene: Scene }): React.JSX.Element | null {
  const [source, setSource] = useState<PaySource | null>(null);
  const [problem, setProblem] = useState<string | null>(null);
  const { bill } = scene;
  if (!bill) return null;
  return (
    <section aria-label='To pay' className={cn('rounded-2xl border p-4', LINE)}>
      <div className='flex items-baseline justify-between gap-3'>
        <p className='text-[15px] font-medium first-letter:uppercase'>{bill.item}</p>
        <p className='text-[19px] font-medium tabular-nums'>{usd(bill.amountCents)}</p>
      </div>
      <PayWith
        variant='select'
        autoSelect
        value={source}
        className='mt-3'
        label='Pay with'
        onChange={(next) => {
          setSource(next);
          setProblem(null);
        }}
      />
      {problem && (
        <p role='alert' className='mt-2 text-[13.5px] text-[#c5221f] dark:text-[#f28b82]'>
          {problem}
        </p>
      )}
      <div className='mt-3 flex gap-2'>
        <Pill tone='outline' className='flex-1' onClick={refuseBill}>
          Refuse
        </Pill>
        <Pill
          tone='primary'
          className='flex-1'
          disabled={!source}
          onClick={() => source && setProblem(payBill(source))}
        >
          Pay
        </Pill>
      </div>
    </section>
  );
}

const nameOf = (person?: ScenePerson): string => (person ? calledOf(person) : 'them');
/** 'Shauna', or 'the barista'. */
const shortOf = (person: ScenePerson): string =>
  calledOf(person) === person.name ? person.name.split(' ')[0] : person.role;

const ENDS = {
  over: 'That was it',
  left: 'You left',
  thrown_out: 'You were thrown out',
  faded: 'They went on without you',
  taken: 'You are going with them'
};

/** People in a room, live. What the player says is theirs; everything else is played by the others. */
export function SceneView({ scene, wide }: { scene: Scene; wide: boolean }): React.JSX.Element {
  const now = useNow(MINUTE);
  const style = looks.use();
  const pictures = !style.textOnly && hasWebGl();
  const [room, setRoom] = useState<Room | null>(null);
  const [text, setText] = useState('');
  const [to, setTo] = useState<string>();
  const [person, setPerson] = useState<string | null>(null);
  const [leaving, setLeaving] = useState(false);
  const list = useRef<HTMLDivElement>(null);
  const field = useRef<HTMLTextAreaElement>(null);
  const weather = useSkyAt(scene.place);
  const voices = useVoices(scene, { skip: style.textOnly, to });
  const { lines } = voices;
  const live = scene.status === 'live';
  const shut = scene.door === 'shut' && scene.status !== 'over';
  const over = scene.status === 'over' && lines.length === scene.lines.length;
  const last = lines.at(-1);
  const talking = voices.speaking ?? (last?.say ? last.by : undefined);
  const speaking = talking !== 'player' && scene.status !== 'over' ? talking : undefined;
  const custody = scene.status === 'live' ? directionOf(scene)?.stay : undefined;
  const lockedUp = !!tryService('justice')?.held();
  const extra = scene.status === 'live' ? panelOf(scene) : undefined;
  // Police, courts, crews: real institutions, played.
  const official = !!directionOf(scene);
  const here = scene.people.filter(({ present }) => present);
  const target = here.find(({ id }) => id === to);

  const waiting = useRef(false);
  useEffect(() => {
    waiting.current = !!voices.speaking || lines.length < scene.lines.length;
  });
  useEffect(() => {
    let gone = false;
    void loadRoom(scene.place).then((found) => !gone && setRoom(found));
    return () => void (gone = true);
  }, [scene.place]);
  // Somebody who locks the phone or reads a mail in between is not somebody who says nothing.
  const looking = useOnScreen('outside');
  useEffect(() => {
    if (!looking) return;
    const timer = setInterval(() => {
      // Nobody waits for an answer to something that is still being said.
      if (document.visibilityState === 'visible' && !waiting.current && !wordsInTheAir())
        silence(clock.now());
    }, 5000);
    return () => clearInterval(timer);
  }, [looking]);
  useEffect(() => {
    list.current?.scrollTo({ top: list.current.scrollHeight, behavior: 'smooth' });
  }, [lines.length, scene.thinking, scene.status, scene.bill]);
  // Suggestions and the keyboard take room away below: the last words, or the bill, stay in sight.
  useEffect(() => {
    const box = list.current;
    if (!box) return;
    let height = box.clientHeight;
    const watch = new ResizeObserver(() => {
      if (box.clientHeight < height) box.scrollTo({ top: box.scrollHeight, behavior: 'smooth' });
      height = box.clientHeight;
    });
    watch.observe(box);
    return () => watch.disconnect();
  }, []);
  useEffect(
    () =>
      onBack(() => {
        if (scene.status === 'over') dismiss();
        else if (shut) stepBack();
        else setLeaving(true);
        return true;
      }),
    [scene.status, shut]
  );

  const shownIds = lines.map(({ id }) => id).join();
  const figures = useMemo(
    (): Figure[] =>
      scene.people
        .filter(({ present }) => present)
        .map((one) => ({
          id: one.id,
          name: capital(calledOf(one)),
          look: one.look,
          spotId: one.spotId,
          greets: one.known && !!scene.visitId,
          gesture: lines.some(({ by }) => by === one.id) ? one.gesture : 'none',
          speaking: speaking === one.id
        })),
    // `lines` changes identity on every render; its ids do not.
    // eslint-disable-next-line react-hooks/exhaustive-deps
    [scene.people, scene.visitId, speaking, shownIds]
  );
  const near = useMemo(
    (): StageTarget | undefined =>
      scene.near ? { kind: /^p\d+$/.test(scene.near) ? 'person' : 'spot', id: scene.near } : undefined,
    [scene.near]
  );
  const racks = useMemo(() => racksOf(scene), [scene.place.id, now]); // eslint-disable-line react-hooks/exhaustive-deps
  const sky = skyFrom(weather, now, scene.place);
  const [azimuth, altitude, { clouds }] = [Math.round(sky.azimuth), Math.round(sky.altitude), sky];
  const daylight = useMemo(() => ({ azimuth, altitude, clouds }), [azimuth, altitude, clouds]);

  const say = (words: string): void => {
    const wanted = words.trim();
    if (!wanted || !live || scene.thinking) return;
    setText('');
    void speak(wanted, { to });
  };
  const tapped = useRef(false);
  const selected = (kind: StageTarget['kind'], id: string): void => {
    tapped.current = true;
    if (kind === 'person') setTo((known) => (known === id ? undefined : id));
    const spot = room?.spots.find((one) => one.id === id);
    if (spot?.kind === 'door') setLeaving(true);
  };
  const arrived = ({ kind, id }: StageTarget): void => {
    const label =
      kind === 'person'
        ? `next to ${nameOf(here.find((one) => one.id === id))}`
        : kind === 'rack'
          ? (racks?.find((rack) => rack.id === id)?.label ?? id)
          : room?.spots.find((one) => one.id === id)?.label;
    standAt(label);
    if (tapped.current && kind !== 'person' && label && !text) field.current?.focus();
    tapped.current = false;
  };
  useEffect(() => () => standAt(undefined), []);

  const shownPerson = scene.people.find(({ id }) => id === person);
  const header = (
    <div className='pointer-events-none absolute inset-x-0 top-0 z-10 flex items-start gap-2 bg-linear-to-b from-black/55 to-transparent p-3 pb-10 text-white'>
      <div className='min-w-0 flex-1 px-1.5 pt-1'>
        <h1 className='truncate text-[17px] leading-5 font-medium [text-shadow:0_1px_3px_rgba(0,0,0,.5)]'>
          {(scene.byVideo && visitOf(scene.visitId)?.title) || scene.place.name}
        </h1>
        <p className='truncate text-[13px] text-white/85'>
          {scene.byVideo ? 'Video call' : (scene.place.category ?? KIND_LABEL[scene.place.kind])}
          {here.length > 0 && ` · ${here.length === 1 ? here[0].role : `${here.length} people`}`}
        </p>
      </div>
      {scene.status !== 'over' && (
        <button
          type='button'
          aria-label={voices.sound ? 'Turn the voices off' : 'Turn the voices on'}
          aria-pressed={voices.sound}
          onClick={() => voices.setSound(!voices.sound)}
          className='pointer-events-auto grid size-10 place-items-center rounded-full bg-black/45 outline-none hover:bg-black/60 focus-visible:ring-2 focus-visible:ring-white'
        >
          {voices.sound ? <Volume2 size={18} /> : <VolumeX size={18} />}
        </button>
      )}
      {scene.status !== 'over' && custody && (
        <span className='flex h-10 items-center gap-2 rounded-full bg-black/45 px-4 text-[14px] font-medium'>
          <Lock size={15} /> {scene.place.kind === 'court' ? 'On trial' : 'Held'}
        </span>
      )}
      {scene.status !== 'over' && !custody && (
        <button
          type='button'
          onClick={() => (shut ? stepBack() : setLeaving(true))}
          className='pointer-events-auto flex h-10 items-center gap-2 rounded-full bg-black/45 px-4 text-[14px] font-medium outline-none hover:bg-black/60 focus-visible:ring-2 focus-visible:ring-white'
        >
          {scene.byVideo ? <VideoOff size={17} /> : <LogOut size={17} />}{' '}
          {scene.byVideo ? 'Hang up' : shut ? 'Step away' : lockedUp ? 'Turn away' : 'Leave'}
        </button>
      )}
    </div>
  );

  return (
    <div
      className={cn(
        'absolute inset-0 z-30 flex overflow-hidden font-google',
        SURFACE,
        wide ? 'flex-row' : 'flex-col'
      )}
    >
      <div
        className={cn(
          'relative shrink-0 overflow-hidden bg-[#1d2126]',
          wide ? 'h-full min-w-0 flex-1' : pictures || scene.byVideo || shut ? 'h-[46%]' : 'h-[72px]'
        )}
      >
        {scene.byVideo ? (
          <Call scene={scene} speaking={speaking} />
        ) : shut ? (
          <FrontDoor scene={scene} dark={altitude < -4} />
        ) : pictures ? (
          <Suspense
            fallback={
              <span className='absolute inset-0 grid place-items-center text-white/60'>
                <Spinner size={26} />
              </span>
            }
          >
            <Stage
              className='absolute inset-0 size-full'
              kind={scene.place.kind}
              seed={roomSeed(scene.place)}
              people={figures}
              player={playerLook(style)}
              daylight={daylight}
              racks={racks}
              near={near}
              active={to ? [to] : undefined}
              onSelect={({ kind, id }) => selected(kind, id)}
              onArrive={arrived}
            />
          </Suspense>
        ) : null}
        {header}
      </div>

      <div className={cn('flex min-h-0 flex-col', wide ? cn('w-[420px] shrink-0 border-l', LINE) : 'flex-1')}>
        <div
          ref={list}
          className='thin-scrollbar flex min-h-0 flex-1 flex-col gap-3.5 overflow-y-auto px-4 py-4'
          aria-live='polite'
          aria-label='What is happening'
        >
          {official && (
            <p className={cn('text-[12.5px]', SOFT)}>
              A simulation: these people are invented and nobody real is told.
            </p>
          )}
          {scene.setting && <p className='text-[14.5px] leading-snug'>{scene.setting}</p>}
          {!pictures && room && !scene.byVideo && (
            <p className={cn('text-[13.5px]', SOFT)}>{room.description}</p>
          )}
          {!scene.setting && scene.thinking && (
            <p className={cn('flex items-center gap-2.5 py-2 text-[14px]', SOFT)}>
              <Spinner size={16} /> {scene.byVideo ? 'Connecting' : 'You look around'}
            </p>
          )}
          {lines.map((line) => (
            <Beat
              key={line.id}
              line={line}
              person={scene.people.find(({ id }) => id === line.by)}
              onPerson={setPerson}
            />
          ))}
          {scene.thinking && scene.setting && (
            <span className='flex gap-1 px-2 py-1' role='status' aria-label='They are reacting'>
              {[0, 1, 2].map((i) => (
                <span
                  key={i}
                  className='size-1.5 animate-bounce rounded-full bg-[#9aa0a6]'
                  style={{ animationDelay: `${i * 130}ms` }}
                />
              ))}
            </span>
          )}
          {scene.problem && (
            <div role='alert' className={cn('rounded-2xl border p-4 text-[14px]', LINE)}>
              <p>{scene.problem}</p>
              <Pill className='mt-3' icon={<RotateCw size={16} />} onClick={retry}>
                Try again
              </Pill>
            </div>
          )}
          <BillCard key={scene.bill?.id} scene={scene} />
          {over && scene.end && (
            <section aria-label='How it ended' className={cn('mt-1 rounded-2xl border p-4', LINE)}>
              <h2 className='text-[18px] font-medium'>{ENDS[scene.end.how]}</h2>
              <p className='mt-1 text-[14.5px] leading-snug'>{scene.end.summary}</p>
              {(scene.end.how === 'thrown_out' || scene.end.how === 'taken') &&
                scene.end.why &&
                scene.end.why !== scene.end.summary && (
                  <p className={cn('mt-1.5 text-[13.5px]', SOFT)}>{scene.end.why}</p>
                )}
              <Pill
                tone='primary'
                className='mt-4 w-full'
                icon={scene.byVideo || lockedUp ? undefined : <DoorOpen size={18} />}
                onClick={dismiss}
              >
                {scene.byVideo
                  ? 'Close'
                  : scene.end.how === 'taken'
                    ? 'Go with them'
                    : scene.place.kind === 'home'
                      ? 'Done'
                      : lockedUp
                        ? 'Go on'
                        : scene.passing || scene.place.kind === 'street'
                          ? 'Go on'
                          : 'Go outside'}
              </Pill>
            </section>
          )}
        </div>

        {scene.status !== 'over' && (
          <div className={cn('shrink-0 border-t pt-2.5 pb-4', LINE)}>
            {scene.suggestions.length > 0 && !scene.thinking && lines.length === scene.lines.length && (
              <div className='no-scrollbar mb-2.5 flex gap-2 overflow-x-auto px-4'>
                {scene.suggestions.map((idea) => (
                  <button
                    key={idea}
                    type='button'
                    onClick={() => say(idea)}
                    className={cn(
                      'shrink-0 rounded-full border px-3.5 py-2 text-[13.5px] hover:bg-black/4 dark:hover:bg-white/6',
                      LINE,
                      FOCUS
                    )}
                  >
                    {idea}
                  </button>
                ))}
              </div>
            )}
            {scene.door && live && (
              <div className='mb-2.5 flex gap-2 px-4'>
                <Pill
                  tone={shut ? 'primary' : 'outline'}
                  className='flex-1'
                  icon={<DoorOpen size={18} />}
                  disabled={scene.thinking}
                  onClick={() => moveDoor(shut)}
                >
                  {shut ? 'Open the door' : 'Shut the door'}
                </Pill>
                {shut && (
                  <Pill
                    className='flex-1'
                    icon={<VolumeX size={18} />}
                    disabled={scene.thinking}
                    onClick={keepQuiet}
                  >
                    Keep quiet
                  </Pill>
                )}
              </div>
            )}
            {extra && <extra.Panel visit={extra.visit} />}
            <MicrophoneLine on={voices.microphone && !scene.byVideo} />
            <div className='flex items-center gap-1.5 px-4 pb-1.5'>
              {here.length > 1 && (
                <>
                  <Users size={14} className={cn('shrink-0', SOFT)} aria-hidden />
                  <div
                    role='radiogroup'
                    aria-label='Speak to'
                    className='no-scrollbar flex gap-1 overflow-x-auto'
                  >
                    {[
                      { id: undefined, name: 'Everybody' },
                      ...here.map((one) => ({ id: one.id, name: capital(shut ? one.role : calledOf(one)) }))
                    ].map(({ id, name }) => (
                      <button
                        key={id ?? 'all'}
                        type='button'
                        role='radio'
                        aria-checked={to === id || (!target && !id)}
                        onClick={() => setTo(id)}
                        className={cn(
                          'shrink-0 rounded-full px-2.5 py-1 text-[12.5px]',
                          FOCUS,
                          to === id || (!target && !id)
                            ? 'bg-[#d2f7ff] font-medium text-[#00545f] dark:bg-[#004f59] dark:text-[#b5f1fd]'
                            : SOFT
                        )}
                      >
                        {name}
                      </button>
                    ))}
                  </div>
                </>
              )}
            </div>
            <form
              className='flex items-end gap-2 px-4'
              onSubmit={(event) => {
                event.preventDefault();
                say(text);
              }}
            >
              <textarea
                ref={field}
                value={text}
                rows={1}
                maxLength={600}
                disabled={!live}
                onChange={(event) => setText(event.target.value)}
                onKeyDown={(event) => {
                  event.stopPropagation();
                  if (event.key !== 'Enter' || event.shiftKey || event.nativeEvent.isComposing) return;
                  event.preventDefault();
                  say(text);
                }}
                placeholder={
                  shut
                    ? 'Say something through the door'
                    : target
                      ? `Say something to ${shortOf(target)}`
                      : 'Say or do anything'
                }
                aria-label='What you say or do'
                className='field-sizing-content max-h-28 min-h-12 min-w-0 flex-1 resize-none rounded-[24px] bg-[#eff1f3] px-5 py-3 text-[15px] leading-6 outline-none focus-visible:ring-2 focus-visible:ring-[#007b8b] disabled:opacity-60 dark:bg-[#2a323a]'
              />
              <Round
                flat
                label={voices.microphone ? 'Mute yourself' : 'Talk instead of typing'}
                size={48}
                aria-pressed={voices.microphone}
                disabled={!live}
                onClick={() => {
                  unlockVoices();
                  if (!voices.microphone && !voices.sound) voices.setSound(true);
                  voices.setMicrophone(!voices.microphone);
                }}
                className={voices.microphone ? 'bg-[#d2f7ff]! text-[#00545f]!' : undefined}
              >
                {voices.microphone ? <Mic size={21} /> : <MicOff size={21} />}
              </Round>
              <Round
                flat
                label='Say it'
                type='submit'
                size={48}
                disabled={!text.trim() || !live || scene.thinking}
                className='bg-[#007b8b]! text-white'
              >
                <ArrowUp size={21} />
              </Round>
            </form>
          </div>
        )}
      </div>

      <Dialog
        open={leaving}
        onClose={() => setLeaving(false)}
        label='Leave?'
        className={cn('w-full max-w-[330px] rounded-[28px] p-6 font-google', SURFACE)}
      >
        <h2 className='text-[21px] font-medium'>
          {custody
            ? 'You cannot leave'
            : scene.byVideo
              ? 'Hang up?'
              : lockedUp
                ? 'Turn away from them?'
                : 'Leave now?'}
        </h2>
        <p className={cn('mt-2 text-[14.5px]', SOFT)}>
          {custody
            ? custody
            : lockedUp
              ? 'You stay where you are. You can come back to them whenever you like.'
              : here.length && live
                ? 'They will notice, and draw their own conclusions.'
                : 'There is nobody to say goodbye to.'}
        </p>
        <div className='mt-6 flex justify-end gap-2'>
          <Pill tone='outline' onClick={() => setLeaving(false)}>
            Stay
          </Pill>
          {!custody && (
            <Pill
              tone='primary'
              onClick={() => {
                setLeaving(false);
                void leave();
              }}
            >
              {scene.byVideo ? 'Hang up' : lockedUp ? 'Turn away' : 'Leave'}
            </Pill>
          )}
        </div>
      </Dialog>
      <Dialog
        open={!!shownPerson}
        onClose={() => setPerson(null)}
        label={shownPerson ? calledOf(shownPerson) : ''}
        placement='sheet'
        className={cn('w-full max-w-md rounded-t-[28px] p-6 font-google', SURFACE)}
      >
        {shownPerson && (
          <Person
            person={shownPerson}
            onSpeak={() => (setTo(shownPerson.id), setPerson(null), field.current?.focus())}
          />
        )}
      </Dialog>
    </div>
  );
}

function Person({ person, onSpeak }: { person: ScenePerson; onSpeak: () => void }): React.JSX.Element {
  const actor = person.actorId ? getActor(person.actorId) : person.stranger;
  const notes = actor?.relation.notes.slice(-4).reverse() ?? [];
  return (
    <>
      <div className='flex items-center gap-4'>
        <Avatar name={calledOf(person)} src={actor?.avatarUrl} size={52} />
        <div className='min-w-0'>
          <h2 className='flex items-center gap-2 text-[19px] font-medium'>
            {capital(calledOf(person))} {actor && <SimMark provenance={provenanceOf(actor)} verbose />}
          </h2>
          <p className={cn('text-[14px]', SOFT)}>{actor?.occupation ?? person.role}</p>
        </div>
      </div>
      {person.actorId && actor?.handles.phone && <p className='mt-4 text-[14.5px]'>{actor.handles.phone}</p>}
      {person.actorId && actor?.handles.email && <p className='text-[14.5px]'>{actor.handles.email}</p>}
      {notes.length > 0 && (
        <div className='mt-4'>
          <p className={cn('mb-1 flex items-center gap-2 text-[13px] font-medium', SOFT)}>
            <FileText size={14} /> What happened between you
          </p>
          {notes.map(({ text, at }) => (
            <p key={at + text} className='mb-1 text-[14px] leading-snug'>
              {text}
            </p>
          ))}
        </div>
      )}
      {person.present && (
        <Pill tone='primary' className='mt-5 w-full' onClick={onSpeak}>
          Speak to {shortOf(person)}
        </Pill>
      )}
    </>
  );
}
