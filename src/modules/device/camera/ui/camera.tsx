import { useEffect, useEffectEvent, useRef, useState } from 'react';
import cn from 'clsx';
import { openApp, os } from '@/os/api';
import { clock, useNow } from '@/kernel/clock';
import { createSlice } from '@/kernel/slice';
import { duration } from '@/ui/format';
import { useSize } from '@/ui/gestures';
import { useLibrary } from '../../photos/library';
import { Icon, M3, Sheet, Switch, TAP } from '../../shared/kit';
import { Thumb } from '../../shared/thumb';
import {
  frameBox,
  megapixels,
  openLens,
  RATIOS,
  recordingType,
  savePhoto,
  saveVideo,
  Stack,
  troubleOf
} from '../shot';
import type { IconName } from '../../shared/kit';
import type { Ratio, Trouble } from '../shot';

type Mode = 'long' | 'photo' | 'night' | 'video';

const camera = createSlice('device_camera', () => ({
  facing: 'user' as 'user' | 'environment',
  grid: false,
  timer: 0 as 0 | 3 | 10,
  ratio: '4:3' as Ratio,
  /** Selfies are saved the way the viewfinder showed them. */
  mirror: true,
  location: true,
  sound: true
}));

const LOOK = cn(
  M3,
  'dark font-google [--page:#000]! [--text:#fff]! [--sub:#C7C7CC]! [--surface:#1B1B1F]! [--high:#1B1B1F]! [--highest:#333]! [--primary:#C3C6D7]! [--on-primary:#1B1B1F]! [--line:#45464F]! text-white'
);
const DISC = cn('grid place-items-center rounded-full bg-[#333] text-white', TAP);

/** A camera's own capabilities, where the browser tells them. */
type LensTrack = MediaTrackCapabilities & { torch?: boolean; zoom?: { min: number; max: number } };

/** The short double click of a shutter. */
function click(): void {
  try {
    const audio = new AudioContext();
    for (const [at, loud] of [
      [0, 0.25],
      [0.07, 0.16]
    ]) {
      const noise = audio.createBuffer(1, audio.sampleRate * 0.03, audio.sampleRate);
      const data = noise.getChannelData(0);
      for (let i = 0; i < data.length; i++)
        data[i] = (Math.random() * 2 - 1) * loud * (1 - i / data.length) ** 3;
      const source = new AudioBufferSourceNode(audio, { buffer: noise });
      source.connect(audio.destination);
      source.start(audio.currentTime + at);
    }
    setTimeout(() => void audio.close(), 400);
  } catch {
    // A silent shutter is still a shutter.
  }
}

export default function Camera(): React.JSX.Element {
  const settings = camera.use();
  // Windows stay mounted behind others; the lens must not.
  const inFront = os.use((s) => s.front === 'camera' || !s.tasks.some((task) => task.appId === 'camera'));
  const [allowed, setAllowed] = useState<boolean>();
  const [trouble, setTrouble] = useState<Trouble>();
  const [stream, setStream] = useState<MediaStream>();
  const [frame, setFrame] = useState<{ width: number; height: number }>();
  const [mode, setMode] = useState<Mode>('photo');
  const [zoom, setZoom] = useState(1);
  const [torch, setTorch] = useState(false);
  const [countdown, setCountdown] = useState(0);
  const [hold, setHold] = useState(0);
  const [flash, setFlash] = useState(0);
  const [notice, setNotice] = useState('');
  const [sheet, setSheet] = useState<'settings' | 'controls' | 'help'>();
  const [recording, setRecording] = useState<{ startedAt: number; stop: () => void }>();
  const [hidden, setHidden] = useState(false);
  const root = useRef<HTMLDivElement>(null);
  const video = useRef<HTMLVideoElement>(null);
  const cancel = useRef(0);
  const { width, height } = useSize(root);
  const wide = width > height;
  const aspect = wide ? 1 / RATIOS[settings.ratio] : RATIOS[settings.ratio];
  const last = useLibrary()?.find(({ path }) => path.startsWith('/DCIM/Camera/'));
  const selfie = settings.facing === 'user';
  const track = stream?.getVideoTracks()[0];
  const canTorch = !!(track?.getCapabilities?.() as LensTrack | undefined)?.torch;
  const box = frame && frameBox(frame.width, frame.height, aspect, zoom);

  // Without a question when the browser already knows the answer.
  useEffect(() => {
    let alive = true;
    navigator.permissions
      ?.query({ name: 'camera' as PermissionName })
      .then((status) => alive && setAllowed(status.state === 'granted'))
      .catch(() => alive && setAllowed(false));
    return () => void (alive = false);
  }, []);
  useEffect(() => {
    const look = (): void => setHidden(document.hidden);
    document.addEventListener('visibilitychange', look);
    return () => document.removeEventListener('visibilitychange', look);
  }, []);

  const live = !!allowed && inFront && !hidden;
  const { facing } = settings;
  useEffect(() => {
    if (!live) return;
    let mine: MediaStream | undefined;
    let alive = true;
    openLens(facing).then(
      (opened) => {
        mine = opened;
        if (!alive) return opened.getTracks().forEach((t) => t.stop());
        opened.getVideoTracks()[0].onended = () => setTrouble('missing');
        setTrouble(undefined);
        setStream(opened);
      },
      (error: unknown) => alive && setTrouble(troubleOf(error))
    );
    return () => {
      alive = false;
      mine?.getTracks().forEach((t) => {
        t.onended = null;
        t.stop();
      });
      setStream(undefined);
      setFrame(undefined);
      setTorch(false);
    };
  }, [live, facing]);
  useEffect(() => {
    if (video.current) video.current.srcObject = stream ?? null;
  }, [stream]);

  const stopAll = useEffectEvent(() => {
    recording?.stop();
    cancel.current++;
    setCountdown(0);
  });
  useEffect(() => {
    if (!live) stopAll();
  }, [live]);
  useEffect(() => () => stopAll(), []);

  const say = (text: string): void => {
    setNotice(text);
    setTimeout(() => setNotice((now) => (now === text ? '' : now)), 3000);
  };
  const wait = (ms: number): Promise<void> => new Promise((resolve) => setTimeout(resolve, ms));

  function paint(canvas: HTMLCanvasElement | OffscreenCanvas): void {
    const source = video.current;
    const context = canvas.getContext('2d', {
      willReadFrequently: mode !== 'video'
    }) as CanvasRenderingContext2D | null;
    if (!source || !context || !source.videoWidth) return;
    const cut = frameBox(source.videoWidth, source.videoHeight, aspect, zoom);
    context.setTransform(
      selfie && settings.mirror ? -1 : 1,
      0,
      0,
      1,
      selfie && settings.mirror ? canvas.width : 0,
      0
    );
    context.drawImage(source, cut.x, cut.y, cut.width, cut.height, 0, 0, canvas.width, canvas.height);
  }

  async function shoot(): Promise<void> {
    if (!box || hold) return;
    if (countdown) {
      cancel.current++;
      return setCountdown(0);
    }
    const run = ++cancel.current;
    for (let left = settings.timer; left > 0; left--) {
      setCountdown(left);
      await wait(1000);
      if (run !== cancel.current) return;
    }
    setCountdown(0);
    if (mode === 'video') return record();
    const canvas = new OffscreenCanvas(Math.round(box.width), Math.round(box.height));
    try {
      const context = canvas.getContext('2d', { willReadFrequently: true })!;
      if (mode === 'photo') paint(canvas);
      else {
        const length = mode === 'night' ? 1200 : 2000;
        setHold(length);
        const stack = new Stack(canvas.width * canvas.height * 4);
        const until = performance.now() + length;
        while (performance.now() < until) {
          paint(canvas);
          stack.add(context.getImageData(0, 0, canvas.width, canvas.height).data);
          await wait(30);
          if (run !== cancel.current) return;
        }
        const picture = context.createImageData(canvas.width, canvas.height);
        stack.result(picture.data, mode === 'night' ? stack.gain() : 1);
        context.putImageData(picture, 0, 0);
      }
      setFlash((n) => n + 1);
      if (settings.sound) click();
      const jpeg = await canvas.convertToBlob({ type: 'image/jpeg', quality: 0.93 });
      await savePhoto(
        jpeg,
        settings.location,
        { photo: '', night: '.NIGHT', long: '.LONG_EXPOSURE', video: '' }[mode]
      );
    } catch {
      say('Couldn’t save the photo. The phone may be out of storage.');
    } finally {
      setHold(0);
    }
  }

  async function record(): Promise<void> {
    const type = recordingType();
    if (!box || !type) return say('This browser can’t record video.');
    const canvas = document.createElement('canvas');
    // Even sizes: H.264 has no odd ones.
    canvas.width = Math.round(box.width / 2) * 2;
    canvas.height = Math.round(box.height / 2) * 2;
    let on = true;
    const draw = (): void => {
      if (!on) return;
      paintNow.current(canvas);
      requestAnimationFrame(draw);
    };
    draw();
    const film = canvas.captureStream(30);
    const sound = await navigator.mediaDevices.getUserMedia({ audio: true }).catch(() => null);
    if (sound) sound.getAudioTracks().forEach((t) => film.addTrack(t));
    else say('Recording without sound: the microphone is not allowed.');
    const recorder = new MediaRecorder(film, { mimeType: type, videoBitsPerSecond: 8_000_000 });
    const parts: Blob[] = [];
    const startedAt = clock.now();
    recorder.ondataavailable = ({ data }) => data.size && parts.push(data);
    recorder.onstop = () => {
      on = false;
      sound?.getTracks().forEach((t) => t.stop());
      setRecording(undefined);
      if (parts.length)
        saveVideo(new Blob(parts, { type: type.split(';')[0] }), startedAt).catch(() =>
          say('Couldn’t save the video. The phone may be out of storage.')
        );
    };
    recorder.start(1000);
    setRecording({ startedAt, stop: () => recorder.state !== 'inactive' && recorder.stop() });
  }
  // A recording goes on while the zoom changes.
  const paintNow = useRef(paint);
  useEffect(() => {
    paintNow.current = paint;
  });

  const press = useEffectEvent((event: KeyboardEvent) => {
    if (
      event.key !== ' ' ||
      !inFront ||
      sheet ||
      !box ||
      (event.target as HTMLElement).closest?.('button,input')
    )
      return;
    event.preventDefault();
    if (recording) recording.stop();
    else void shoot();
  });
  useEffect(() => {
    window.addEventListener('keydown', press);
    return () => window.removeEventListener('keydown', press);
  }, []);

  const busy = !!recording || hold > 0;
  const pick = (next: Mode): void => {
    cancel.current++;
    setCountdown(0);
    setMode(next);
  };
  const light = (): void => {
    const on = !torch;
    track?.applyConstraints({ advanced: [{ torch: on } as MediaTrackConstraintSet] }).then(
      () => setTorch(on),
      () => say('The light can’t be switched on right now.')
    );
  };

  return (
    <div
      ref={root}
      className={cn(LOOK, 'relative flex h-full bg-black select-none', wide ? 'flex-row' : 'flex-col')}
    >
      <header
        className={cn(
          'absolute z-10 flex items-center justify-between',
          wide ? 'inset-x-6 top-5' : 'inset-x-7 top-0 h-[60px]'
        )}
      >
        <span className='rounded bg-white px-1 text-[11px] leading-4 font-bold text-black'>
          {box
            ? mode === 'video'
              ? `${Math.round(Math.min(box.width, box.height))}p`
              : megapixels(box)
            : 'CAM'}
        </span>
        {recording ? (
          <Clock since={recording.startedAt} />
        ) : (
          settings.timer > 0 && <Icon name={settings.timer === 3 ? 'timer_3' : 'timer_10'} size={22} />
        )}
        <button
          type='button'
          aria-label='Help'
          onClick={() => setSheet('help')}
          className={cn('rounded-full p-2', TAP)}
        >
          <Icon name='help' size={22} />
        </button>
      </header>

      <div
        className={cn('flex min-h-0 min-w-0 flex-1 items-center justify-center', wide ? 'p-4' : 'pt-[60px]')}
        style={{ containerType: 'size' }}
      >
        <div
          className='relative overflow-hidden bg-[#111]'
          style={{ aspectRatio: aspect, width: `min(100cqw, calc(100cqh * ${aspect}))` }}
        >
          <video
            ref={video}
            autoPlay
            playsInline
            muted
            aria-label='Viewfinder'
            onLoadedMetadata={({ currentTarget: v }) =>
              setFrame({ width: v.videoWidth, height: v.videoHeight })
            }
            onResize={({ currentTarget: v }) =>
              v.videoWidth && setFrame({ width: v.videoWidth, height: v.videoHeight })
            }
            className={cn('h-full w-full object-cover', !stream && 'invisible')}
            style={{ transform: `scale(${selfie ? -zoom : zoom}, ${zoom})` }}
          />
          {settings.grid && box && (
            <div aria-hidden className='pointer-events-none absolute inset-0 grid grid-cols-3 grid-rows-3'>
              {Array.from({ length: 9 }, (_, i) => (
                <span
                  key={i}
                  className={cn('border-white/45', i % 3 < 2 && 'border-r', i < 6 && 'border-b')}
                />
              ))}
            </div>
          )}
          {flash > 0 && (
            <span
              key={flash}
              aria-hidden
              className='pointer-events-none absolute inset-0 animate-[camera-blink_180ms_ease-out_forwards] bg-black'
            />
          )}
          <style>{'@keyframes camera-blink{0%{opacity:1}100%{opacity:0}}'}</style>
          {countdown > 0 && (
            <span
              role='status'
              className='absolute inset-0 grid place-items-center text-[120px] font-medium drop-shadow-[0_2px_12px_rgb(0_0_0/0.6)]'
            >
              {countdown}
            </span>
          )}
          {hold > 0 && (
            <p role='status' className='absolute inset-x-0 top-6 text-center text-sm font-medium drop-shadow'>
              {mode === 'night' ? 'Hold still' : 'Hold still. Whatever moves leaves a trail'}
            </p>
          )}
          {notice && (
            <p
              role='status'
              className='absolute inset-x-8 top-6 mx-auto w-fit rounded-full bg-black/70 px-4 py-2 text-center text-sm'
            >
              {notice}
            </p>
          )}
          {box && !hold && (
            <div className='absolute inset-x-0 bottom-2 flex justify-center'>
              <div className='flex h-12 items-center rounded-full bg-black/55 px-0.5'>
                {[1, 2, 5, 10].map((step) => (
                  <button
                    key={step}
                    type='button'
                    aria-label={`Zoom ${step}×`}
                    aria-pressed={zoom === step}
                    onClick={() => setZoom(step)}
                    className={cn(
                      'm-0.5 grid size-11 place-items-center rounded-full text-sm font-medium transition-colors',
                      zoom === step && 'bg-[#E2E2EA] text-[#1B1B1F]'
                    )}
                  >
                    {zoom === step ? `${step}×` : step}
                  </button>
                ))}
              </div>
            </div>
          )}
          {!box && (
            <Ask
              state={trouble ?? (allowed === false ? 'ask' : 'wait')}
              onAllow={() => {
                setTrouble(undefined);
                setAllowed(false);
                // A fresh attempt: the browser asks, or answers at once when it was refused for good.
                setTimeout(() => setAllowed(true));
              }}
            />
          )}
        </div>
      </div>

      <div
        className={cn(
          'flex shrink-0 items-center',
          wide ? 'w-[210px] flex-col-reverse justify-center gap-7 pr-4' : 'flex-col gap-6 pt-6 pb-5'
        )}
      >
        <div
          className={cn('flex w-full items-center', wide ? 'flex-col-reverse gap-6' : 'justify-evenly px-10')}
        >
          <button
            type='button'
            aria-label={last ? 'Open the last photo' : 'Open Photos'}
            onClick={() => openApp('photos', last ? `/view?path=${encodeURIComponent(last.path)}` : '/')}
            className={cn('size-14 overflow-hidden rounded-xl border border-white/30 bg-[#333]', TAP)}
          >
            {last ? (
              <Thumb volume='phone' path={last.path} version={last.mtime} className='size-full' />
            ) : (
              <Icon name='photo_library' className='mx-auto' />
            )}
          </button>
          <button
            type='button'
            aria-label={
              recording
                ? 'Stop recording'
                : countdown
                  ? 'Cancel the timer'
                  : mode === 'video'
                    ? 'Start recording'
                    : 'Take photo'
            }
            disabled={!box || hold > 0}
            onClick={() => (recording ? recording.stop() : void shoot())}
            className='relative grid size-[86px] place-items-center rounded-full bg-[#333] outline-none focus-visible:ring-2 focus-visible:ring-white disabled:opacity-60'
          >
            <span
              className={cn(
                'grid place-items-center transition-all duration-200 active:scale-90',
                recording ? 'size-8 rounded-lg bg-[#EA4335]' : 'size-[74px] rounded-full bg-white text-black',
                countdown > 0 && 'size-8 rounded-lg'
              )}
            >
              {!recording && !countdown && mode === 'video' && (
                <span className='size-6 rounded-full bg-[#EA4335]' />
              )}
              {!countdown && mode === 'night' && <Icon name='bedtime_fill' size={28} />}
              {!countdown && mode === 'long' && <Icon name='exposure' size={28} />}
            </span>
            {hold > 0 && (
              <svg viewBox='0 0 86 86' className='absolute inset-0 -rotate-90'>
                <circle
                  cx='43'
                  cy='43'
                  r='41'
                  fill='none'
                  stroke='#fff'
                  strokeWidth='3'
                  pathLength='1'
                  strokeDasharray='1'
                  className='animate-[camera-hold_linear_forwards]'
                  style={{ animationDuration: `${hold}ms` }}
                />
                <style>{'@keyframes camera-hold{from{stroke-dashoffset:1}to{stroke-dashoffset:0}}'}</style>
              </svg>
            )}
          </button>
          <button
            type='button'
            aria-label={selfie ? 'Use the back camera' : 'Use the front camera'}
            disabled={busy || !box}
            onClick={() => camera.set((s) => void (s.facing = selfie ? 'environment' : 'user'))}
            className={cn('grid size-14 place-items-center rounded-xl bg-[#333]', TAP)}
          >
            <Icon name='sync' size={28} />
          </button>
        </div>
        <div
          role='tablist'
          className={cn(
            'flex h-8 items-center gap-1 text-sm font-medium',
            wide && 'h-auto flex-col',
            recording && 'invisible'
          )}
        >
          {(mode === 'video'
            ? ([['video', 'Video']] as const)
            : ([
                ['long', 'Long Exposure'],
                ['photo', 'Photo'],
                ['night', 'Night Sight']
              ] as const)
          ).map(([id, label]) => (
            <button
              key={id}
              type='button'
              role='tab'
              aria-selected={mode === id}
              disabled={busy}
              onClick={() => pick(id)}
              className={cn('h-8 rounded-full px-3.5', mode === id && 'bg-[#E2E2EA] text-[#1B1B1F]')}
            >
              {label}
            </button>
          ))}
        </div>
        <div
          className={cn(
            'flex w-full items-center justify-between',
            wide ? 'flex-col-reverse gap-4' : 'px-4',
            recording && 'invisible'
          )}
        >
          <button
            type='button'
            aria-label='Camera settings'
            onClick={() => setSheet('settings')}
            className={cn('size-12', DISC)}
          >
            <Icon name='settings_photo_camera' />
          </button>
          <div className='flex h-12 items-center gap-1 rounded-full bg-[#333] p-0.5'>
            {(
              [
                ['photo', 'Photo', mode === 'video' ? 'photo_camera' : 'photo_camera_fill'],
                ['video', 'Video', mode === 'video' ? 'videocam_fill' : 'videocam']
              ] as [Mode, string, IconName][]
            ).map(([id, label, icon]) => {
              const on = (mode === 'video') === (id === 'video');
              return (
                <button
                  key={id}
                  type='button'
                  aria-label={label}
                  aria-pressed={on}
                  disabled={busy}
                  onClick={() => !on && pick(id)}
                  className={cn(
                    'grid size-11 place-items-center rounded-full',
                    on && 'bg-[#C3C6D7] text-[#1B1B1F]'
                  )}
                >
                  <Icon name={icon} />
                </button>
              );
            })}
          </div>
          <button
            type='button'
            aria-label='Controls'
            onClick={() => setSheet('controls')}
            className={cn('size-12', DISC)}
          >
            <Icon name='tune' />
          </button>
        </div>
      </div>

      <Sheet
        open={sheet === 'controls'}
        onClose={() => setSheet(undefined)}
        label='Controls'
        className={LOOK}
      >
        <div className='flex flex-col gap-5 px-6 pt-1 pb-2'>
          {canTorch && (
            <Choice
              title='Light'
              value={torch}
              options={[
                [false, 'Off', 'flash_off'],
                [true, 'On', 'flash_on']
              ]}
              onPick={(on) => on !== torch && light()}
            />
          )}
          <Choice
            title='Timer'
            value={settings.timer}
            options={[
              [0, 'Off', 'timer_off'],
              [3, '3 s', 'timer_3'],
              [10, '10 s', 'timer_10']
            ]}
            onPick={(value) => camera.set((s) => void (s.timer = value))}
          />
          <Choice
            title='Ratio'
            value={settings.ratio}
            options={[
              ['4:3', 'Full image', 'crop_portrait'],
              ['16:9', 'Wide', 'smartphone'],
              ['1:1', 'Square', 'crop_square']
            ]}
            onPick={(value) => camera.set((s) => void (s.ratio = value))}
          />
        </div>
      </Sheet>
      <Sheet
        open={sheet === 'settings'}
        onClose={() => setSheet(undefined)}
        label='Camera settings'
        className={LOOK}
      >
        <h2 className='px-6 pb-2 text-xl'>Camera settings</h2>
        {(
          [
            ['grid', 'Grid', 'Thirds, to line things up'],
            ['mirror', 'Save selfies as previewed', 'Otherwise the way others see you'],
            [
              'location',
              'Save location',
              'Where you are in this world, not the real position of this device'
            ],
            ['sound', 'Camera sounds', 'The shutter']
          ] as const
        ).map(([key, title, detail]) => (
          <div key={key} className='flex items-center gap-4 px-6 py-3'>
            <span className='flex-1'>
              <span className='block text-base'>{title}</span>
              <span className='block text-sm text-(--sub)'>{detail}</span>
            </span>
            <Switch
              label={title}
              on={settings[key]}
              onChange={(on) => camera.set((s) => void (s[key] = on))}
            />
          </div>
        ))}
        <p className='px-6 pt-3 text-sm text-(--sub)'>
          Photos and videos are saved to DCIM/Camera on this phone.
        </p>
      </Sheet>
      <Sheet
        open={sheet === 'help'}
        onClose={() => setSheet(undefined)}
        label='About the camera'
        className={LOOK}
      >
        <div className='flex flex-col gap-3 px-6 pb-3 text-[15px] leading-6'>
          <h2 className='text-xl'>This is your real camera</h2>
          <p>
            The picture comes from the camera of the device you are using. It is on only while this app is in
            front.
          </p>
          <p>
            Photos and videos are stored in this browser. Nothing is uploaded, unless you share one with
            somebody in this world.
          </p>
          <p>
            Night Sight takes many frames and adds them up, so hold still. Long Exposure lets moving things
            leave a trail. Zoom enlarges the middle of the picture. The space bar works as the shutter.
          </p>
        </div>
      </Sheet>
    </div>
  );
}

function Clock({ since }: { since: number }): React.JSX.Element {
  return (
    <span role='timer' className='rounded-full bg-[#EA4335] px-3 py-0.5 text-sm font-medium tabular-nums'>
      {duration(Math.max(0, useNow(500) - since), 'clock')}
    </span>
  );
}

function Choice<T extends string | number | boolean>({
  title,
  value,
  options,
  onPick
}: {
  title: string;
  value: T;
  options: [T, string, IconName][];
  onPick: (value: T) => void;
}): React.JSX.Element {
  return (
    <div className='flex items-center justify-between gap-4'>
      <span>
        <span className='block text-base'>{title}</span>
        <span className='block text-sm text-(--sub)'>{options.find(([id]) => id === value)?.[1]}</span>
      </span>
      <span className='flex rounded-full bg-[#333] p-0.5'>
        {options.map(([id, label, icon]) => (
          <button
            key={String(id)}
            type='button'
            aria-label={`${title}: ${label}`}
            aria-pressed={id === value}
            onClick={() => onPick(id)}
            className={cn(
              'grid h-11 w-14 place-items-center rounded-full',
              id === value && 'bg-[#C3C6D7] text-[#1B1B1F]'
            )}
          >
            <Icon name={icon} size={22} />
          </button>
        ))}
      </span>
    </div>
  );
}

const WORDS: Record<Trouble | 'ask', [string, string, string]> = {
  ask: [
    'Use your camera?',
    'Your browser will ask for permission. Pictures stay in this browser.',
    'Turn on camera'
  ],
  refused: [
    'Camera is blocked',
    'The browser does not let this page use the camera. Allow it with the icon next to the address, then try again.',
    'Try again'
  ],
  missing: [
    'No camera found',
    'This device has no camera that the browser can reach. Connect one and try again. You can also add pictures from this device in Photos.',
    'Try again'
  ],
  busy: ['Camera is in use', 'Another program is using the camera. Close it and try again.', 'Try again'],
  unsupported: [
    'No camera here',
    'This browser gives this page no access to a camera. You can add pictures from this device in Photos.',
    'Try again'
  ]
};

function Ask({
  state,
  onAllow
}: {
  state: Trouble | 'ask' | 'wait';
  onAllow: () => void;
}): React.JSX.Element | null {
  if (state === 'wait') return null;
  const [title, text, action] = WORDS[state];
  return (
    <div className='absolute inset-0 flex flex-col items-center justify-center gap-3 px-10 text-center'>
      <Icon name={state === 'ask' ? 'photo_camera' : 'no_photography'} size={44} className='text-[#C3C6D7]' />
      <h1 className='text-xl'>{title}</h1>
      <p className='max-w-xs text-sm leading-5 text-(--sub)'>{text}</p>
      <button
        type='button'
        onClick={onAllow}
        className={cn('mt-3 h-10 rounded-full bg-[#E2E2EA] px-6 text-sm font-medium text-[#1B1B1F]', TAP)}
      >
        {action}
      </button>
      {state !== 'ask' && (
        <button
          type='button'
          onClick={() => openApp('photos', '/')}
          className={cn('h-10 rounded-full px-6 text-sm font-medium text-[#C3C6D7]', TAP)}
        >
          Open Photos
        </button>
      )}
    </div>
  );
}
