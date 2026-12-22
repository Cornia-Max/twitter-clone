import { useMemo, useState } from 'react';
import { RotateCw, Volume2 } from 'lucide-react';
import { clock } from '@/kernel/clock';
import { rng } from '@/kernel/rng';

const LETTERS = 'ABCDEFGHJKLMNPRTUVWXY'.split('');
const WIDTH = 182;
const HEIGHT = 50;

export function useImageCode(): { code: string; renew: () => void } {
  const [seed, setSeed] = useState(clock.now);
  const code = useMemo(() => rng(`image:${seed}`).sample(LETTERS, 5).join(''), [seed]);
  return { code, renew: () => setSeed(seed + 1) };
}

/** Letters a person can read and a simple robot cannot, with the same letters read out. */
export function ImageCode({
  code,
  renew,
  value,
  onChange
}: {
  code: string;
  renew: () => void;
  value: string;
  onChange: (value: string) => void;
}): React.JSX.Element {
  const picture = useMemo(() => {
    const random = rng(`code:${code}`);
    return {
      dots: Array.from({ length: 130 }, () => [random.int(0, WIDTH), random.int(0, HEIGHT)]),
      lines: Array.from({ length: 3 }, () => [random.int(0, HEIGHT), random.int(0, HEIGHT)]),
      letters: code.split('').map((letter) => ({ letter, turn: random.int(-24, 24), y: random.int(30, 40) }))
    };
  }, [code]);
  return (
    <div className='mx-auto mt-8 w-full max-w-[350px] rounded-[3px] border border-[#b8daff] bg-[#cce5ff] p-5'>
      <div className='flex justify-center gap-0.5'>
        <svg
          viewBox={`0 0 ${WIDTH} ${HEIGHT}`}
          width={WIDTH}
          height={HEIGHT}
          role='img'
          aria-label='Code to type'
        >
          <rect width={WIDTH} height={HEIGHT} fill='#00289c' />
          {picture.dots.map(([x, y], i) => (
            <rect key={i} x={x} y={y} width={1.8} height={1.8} fill='#fff' />
          ))}
          {picture.lines.map(([a, b], i) => (
            <path key={i} d={`M0 ${a} Q ${WIDTH / 2} ${b} ${WIDTH} ${a}`} fill='none' stroke='#fff' />
          ))}
          {picture.letters.map(({ letter, turn, y }, i) => (
            <text
              key={i}
              x={24 + i * 31}
              y={y}
              transform={`rotate(${turn} ${30 + i * 31} ${y - 8})`}
              fontSize={29}
              fontFamily='Times New Roman, serif'
              fill='none'
              stroke='#fff'
              strokeWidth={1.4}
            >
              {letter}
            </text>
          ))}
        </svg>
        <div className='flex flex-col gap-px'>
          <button
            type='button'
            aria-label='New code'
            onClick={renew}
            className='grid h-6 w-[30px] place-items-center border border-[#777] bg-[#efefef]'
          >
            <RotateCw size={13} />
          </button>
          <button
            type='button'
            aria-label='Read the code aloud'
            onClick={() =>
              window.speechSynthesis?.speak(new SpeechSynthesisUtterance(code.split('').join(', ')))
            }
            className='grid h-6 w-[30px] place-items-center border border-[#777] bg-[#efefef]'
          >
            <Volume2 size={13} />
          </button>
        </div>
      </div>
      <label className='mt-1.5 flex items-center justify-center gap-2.5 text-[13px] text-red-600'>
        <span className='bg-yellow-300'>Type code from the image:</span>
        <input
          value={value}
          maxLength={5}
          autoCapitalize='characters'
          onChange={(event) => onChange(event.target.value)}
          className='h-[21px] w-[110px] border-2 border-[#767676] bg-white px-1 text-[14px] text-black uppercase'
        />
      </label>
    </div>
  );
}
