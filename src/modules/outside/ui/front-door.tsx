import { useEffect, useRef, useState } from 'react';
import cn from 'clsx';
import { Eye, EyeOff } from 'lucide-react';
import { hasWebGl } from '@/ui/map';
import type { Scene } from '../engine/types';

/** The inside of the player's own front door, and what the spyhole shows of whoever stands outside. */
export function FrontDoor({ scene, dark }: { scene: Scene; dark: boolean }): React.JSX.Element {
  const [looking, setLooking] = useState(false);
  const outside = scene.people.filter(({ present }) => present);
  const words = outside.length
    ? outside.map(({ role }) => role.replace(/^the other /, 'another ').replace(/^the /, 'a ')).join(' and ')
    : 'nobody, only the empty step';
  return (
    <div className='absolute inset-0 overflow-hidden bg-[#3a2f28]'>
      <Wood />
      <button
        type='button'
        onClick={() => setLooking(true)}
        aria-label='Look through the spyhole'
        className='absolute top-[34%] left-1/2 size-14 -translate-x-1/2 -translate-y-1/2 rounded-full outline-none focus-visible:ring-3 focus-visible:ring-white'
      >
        <span className='mx-auto block size-7 rounded-full bg-[radial-gradient(circle_at_38%_32%,#fffbe8_0_12%,#4d4a43_16%_44%,#b79a55_48%_70%,#6d5521_74%)] shadow-[0_1px_4px_rgba(0,0,0,.7)]' />
      </button>
      {looking && (
        <div
          className='absolute inset-0 grid place-items-center bg-black'
          role='img'
          aria-label={`You see ${words}.`}
        >
          <Lens scene={scene} dark={dark} />
          <p className='absolute inset-x-6 bottom-16 text-center text-[13px] text-white/80 [text-shadow:0_1px_3px_#000]'>
            You see {words}.
          </p>
        </div>
      )}
      <button
        type='button'
        onClick={() => setLooking(!looking)}
        className='absolute bottom-3 left-1/2 flex h-11 -translate-x-1/2 items-center gap-2 rounded-full bg-black/60 px-4 text-[14px] font-medium whitespace-nowrap text-white outline-none hover:bg-black/75 focus-visible:ring-2 focus-visible:ring-white'
      >
        {looking ? <EyeOff size={17} /> : <Eye size={17} />}
        {looking ? 'Step back from the spyhole' : 'Look through the spyhole'}
      </button>
    </div>
  );
}

/** A panelled door in its frame, lit from the hall. */
function Wood(): React.JSX.Element {
  const panel =
    'rounded-[3px] shadow-[inset_0_2px_5px_rgba(0,0,0,.55),inset_0_-1px_1px_rgba(255,255,255,.12)]';
  return (
    <div
      aria-hidden
      className='absolute inset-x-0 -top-6 bottom-0 mx-auto w-[min(78%,340px)] border-x-[14px] border-[#e6dfd3] shadow-[0_0_60px_rgba(0,0,0,.6)]'
      style={{
        background:
          'repeating-linear-gradient(91deg,rgba(0,0,0,.05) 0 2px,transparent 2px 9px),linear-gradient(100deg,#7b5230,#925f37 45%,#6b4526)'
      }}
    >
      <div className='grid h-full grid-cols-2 grid-rows-[1.35fr_1fr] gap-x-[14%] gap-y-[9%] px-[13%] pt-[19%] pb-[6%]'>
        {[0, 1, 2, 3].map((i) => (
          <span key={i} className={cn(panel, 'bg-black/8')} />
        ))}
      </div>
      <span className='absolute top-[60%] right-[4.5%] h-24 w-5 rounded-full bg-linear-to-b from-[#d9c58c] to-[#8a7236] shadow-[0_2px_5px_rgba(0,0,0,.5)]' />
      <span className='absolute top-[62.5%] right-[4.5%] h-4 w-14 rounded-full bg-linear-to-b from-[#f0dfa9] to-[#957b3b] shadow-[0_3px_5px_rgba(0,0,0,.45)]' />
      <span className='absolute top-[46%] right-[4%] size-6 rounded-full bg-[radial-gradient(circle_at_40%_35%,#f0dfa9,#8a7236)] shadow-[0_2px_4px_rgba(0,0,0,.5)]' />
    </div>
  );
}

function Lens({ scene, dark }: { scene: Scene; dark: boolean }): React.JSX.Element {
  const canvas = useRef<HTMLCanvasElement>(null);
  const looks = scene.people.filter(({ present }) => present).map(({ look }) => look);
  const key = looks.map(({ seed }) => seed).join();
  useEffect(() => {
    if (!hasWebGl() || !looks.length) return;
    let undo: (() => void) | undefined;
    let gone = false;
    void import('../stage/people/studio').then(({ photograph }) => {
      if (gone || !canvas.current) return;
      undo = photograph(canvas.current, {
        count: Math.min(3, looks.length),
        seed: key,
        looks,
        gesture: 'none',
        speaking: false,
        seat: 0,
        top: 0,
        zoom: 2.6,
        y: 1.42,
        turn: 0,
        after: 1.2,
        walk: 0,
        background: '#8d9aa3'
      });
    });
    return () => {
      gone = true;
      undo?.();
    };
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [key]);
  return (
    <div className='relative aspect-square h-[86%] overflow-hidden rounded-full bg-[#59636b] shadow-[0_0_0_10px_#0c0c0c,0_0_40px_14px_#000]'>
      <canvas
        ref={canvas}
        width={640}
        height={640}
        className='size-full scale-105'
        style={{ filter: dark ? 'brightness(.5) saturate(.6) contrast(1.15)' : 'saturate(.85)' }}
      />
      <span
        className='absolute inset-0 rounded-full'
        style={{
          background: `radial-gradient(circle at 50% 46%, transparent 38%, rgba(0,0,0,.55) 66%, #000 78%)${dark ? ',radial-gradient(circle at 50% 8%, rgba(255,220,150,.28), transparent 45%)' : ''}`
        }}
      />
    </div>
  );
}
