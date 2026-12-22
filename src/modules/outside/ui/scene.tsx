import { lazy, Suspense, useEffect, useMemo, useRef, useState } from 'react';
import cn from 'clsx';
import {
  ArrowUp,
  DoorOpen,
  FileText,
  LogOut,
  MicOff,
  RotateCw,
  Users,
  VideoOff,
  VolumeX
} from 'lucide-react';
import { clock, MINUTE, useNow } from '@/kernel/clock';
import { tryService } from '@/kernel/services';
import { onBack } from '@/os/api';
import { Avatar } from '@/ui/avatar';
import { Dialog } from '@/ui/dialog';
import { hasWebGl } from '@/ui/map';
import { PayWith } from '@/ui/pay-with';
import { SimMark } from '@/ui/sim-mark';
import { Spinner } from '@/ui/spinner';
import { getActor } from '@/world/actors';
import { usd } from '@/world/money';
import { getPlayer, playerName } from '@/world/player';
import { playerLook } from '../engine/cast';
import { KIND_LABEL } from '../engine/kinds';
import {
  dismiss,
  keepQuiet,
  leave,
  loadRoom,
  moveDoor,
  payBill,
  refuseBill,
  retry,
  silence,
  speak,
  standAt,
  stepBack
} from '../engine/scene';
import { looks } from '../engine/state';
import { visitOf } from '../engine/visits';
import { skyFrom } from '../engine/weather';
import { FrontDoor } from './front-door';
import { FOCUS, LINE, Pill, Round, SOFT, SURFACE, provenanceOf } from './kit';
import { useSkyAt } from './use-sky';
import type { OwnedNode } from '@/contracts/compute';
import type { PaySource } from '@/contracts/money';
import type { Figure, Rack, Room, StageTarget } from '../stage/types';
import type { Scene, SceneLine, ScenePerson } from '../engine/types';

const Stage = lazy(() => import('../stage/stage'));

/** People take turns: lines that arrive together appear one after the other, at the pace of speech. */
function useReveal(lines: SceneLine[], skip: boolean): SceneLine[] {
  const [shown, setShown] = useState(lines.length);
  const next = lines[shown];
  const last = lines[shown - 1];
  useEffect(() => {
    if (!next) {
      if (shown > lines.length) setShown(lines.length);
      return;
    }
    const mine = next.by === 'player';
    const wait =
      skip || mine || last?.by === 'player'
        ? 0
        : Math.min(4200, 700 + ((last?.say?.length ?? 0) + (last?.do?.length ?? 0) * 0.6) * 38);
    const timer = setTimeout(() => setShown((n) => n + 1), wait);
    return () => clearTimeout(timer);
  }, [next, last, shown, lines.length, skip]);
  return lines.slice(0, shown);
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
    return <p className={cn('px-6 text-center text-[13.5px] leading-snug', SOFT)}>{line.do}</p>;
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
  return (
    <div className='pr-8'>
      <button
        type='button'
        onClick={() => onPerson(line.by)}
        className={cn('flex max-w-full items-center gap-1.5 text-[12.5px] font-medium', SOFT, FOCUS)}
      >
        <span className='truncate first-letter:uppercase'>{line.name}</span>
        {provenance && <SimMark provenance={provenance} />}
      </button>
      {line.say && (
        <p className='mt-0.5 w-fit rounded-[20px] rounded-tl-md bg-[#eff1f3] px-3.5 py-2 text-[15px] leading-snug whitespace-pre-wrap dark:bg-[#2a323a]'>
          {line.say}
        </p>
      )}
      {line.do && <p className={cn('mt-1 pl-1 text-[13.5px] leading-snug italic', SOFT)}>{line.do}</p>}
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
        <p className='text-[15px] font-medium'>{bill.item}</p>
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
  const lines = useReveal(scene.lines, style.textOnly);
  const live = scene.status === 'live';
  const shut = scene.door === 'shut' && scene.status !== 'over';
  const over = scene.status === 'over' && lines.length === scene.lines.length;
  const last = lines.at(-1);
  const speaking = last?.say && last.by !== 'player' && scene.status !== 'over' ? last.by : undefined;
  const here = scene.people.filter(({ present }) => present);
  const target = here.find(({ id }) => id === to);

  useEffect(() => {
    let gone = false;
    void loadRoom(scene.place.kind, scene.place.id).then((found) => !gone && setRoom(found));
    return () => void (gone = true);
  }, [scene.place.kind, scene.place.id]);
  useEffect(() => {
    const timer = setInterval(() => document.visibilityState === 'visible' && silence(clock.now()), 5000);
    return () => clearInterval(timer);
  }, []);
  useEffect(() => {
    list.current?.scrollTo({ top: list.current.scrollHeight, behavior: 'smooth' });
  }, [lines.length, scene.thinking, scene.status, scene.bill]);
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
        .map(({ id, name, look, spotId, gesture }) => ({
          id,
          name,
          look,
          spotId,
          gesture: lines.some(({ by }) => by === id) ? gesture : 'none',
          speaking: speaking === id
        })),
    // `lines` changes identity on every render; its ids do not.
    // eslint-disable-next-line react-hooks/exhaustive-deps
    [scene.people, speaking, shownIds]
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
  const selected = (kind: StageTarget['kind'], id: string): void => {
    if (kind === 'person') setTo((known) => (known === id ? undefined : id));
    const spot = room?.spots.find((one) => one.id === id);
    if (spot?.kind === 'door') setLeaving(true);
  };
  const arrived = ({ kind, id }: StageTarget): void => {
    const label =
      kind === 'person'
        ? `next to ${here.find((one) => one.id === id)?.name ?? 'them'}`
        : kind === 'rack'
          ? (racks?.find((rack) => rack.id === id)?.label ?? id)
          : room?.spots.find((one) => one.id === id)?.label;
    standAt(label);
    if (kind !== 'person' && label && !text) {
      field.current?.focus();
    }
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
          onClick={() => (shut ? stepBack() : setLeaving(true))}
          className='pointer-events-auto flex h-10 items-center gap-2 rounded-full bg-black/45 px-4 text-[14px] font-medium outline-none hover:bg-black/60 focus-visible:ring-2 focus-visible:ring-white'
        >
          {scene.byVideo ? <VideoOff size={17} /> : <LogOut size={17} />}{' '}
          {scene.byVideo ? 'Hang up' : shut ? 'Step away' : 'Leave'}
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
              seed={scene.place.id}
              people={figures}
              player={playerLook(style)}
              daylight={daylight}
              racks={racks}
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
              {scene.end.why && scene.end.why !== scene.end.summary && (
                <p className={cn('mt-1.5 text-[13.5px]', SOFT)}>{scene.end.why}</p>
              )}
              <Pill
                tone='primary'
                className='mt-4 w-full'
                icon={scene.byVideo ? undefined : <DoorOpen size={18} />}
                onClick={dismiss}
              >
                {scene.byVideo
                  ? 'Close'
                  : scene.end.how === 'taken'
                    ? 'Go with them'
                    : scene.place.kind === 'home'
                      ? 'Done'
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
                      ...here.map(({ id, name, role }) => ({ id, name: shut ? role : name }))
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
                      ? `Say something to ${target.name.split(' ')[0]}`
                      : 'Say or do anything'
                }
                aria-label='What you say or do'
                className='field-sizing-content max-h-28 min-h-12 min-w-0 flex-1 resize-none rounded-[24px] bg-[#eff1f3] px-5 py-3 text-[15px] leading-6 outline-none focus-visible:ring-2 focus-visible:ring-[#007b8b] disabled:opacity-60 dark:bg-[#2a323a]'
              />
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
        <h2 className='text-[21px] font-medium'>{scene.byVideo ? 'Hang up?' : 'Leave now?'}</h2>
        <p className={cn('mt-2 text-[14.5px]', SOFT)}>
          {here.length && live
            ? 'They will notice, and draw their own conclusions.'
            : 'There is nobody to say goodbye to.'}
        </p>
        <div className='mt-6 flex justify-end gap-2'>
          <Pill tone='outline' onClick={() => setLeaving(false)}>
            Stay
          </Pill>
          <Pill
            tone='primary'
            onClick={() => {
              setLeaving(false);
              void leave();
            }}
          >
            {scene.byVideo ? 'Hang up' : 'Leave'}
          </Pill>
        </div>
      </Dialog>
      <Dialog
        open={!!shownPerson}
        onClose={() => setPerson(null)}
        label={shownPerson?.name ?? ''}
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
        <Avatar name={person.name} src={actor?.avatarUrl} size={52} />
        <div className='min-w-0'>
          <h2 className='flex items-center gap-2 text-[19px] font-medium'>
            {person.name} {actor && <SimMark provenance={provenanceOf(actor)} verbose />}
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
          Speak to {person.name.split(' ')[0]}
        </Pill>
      )}
    </>
  );
}
