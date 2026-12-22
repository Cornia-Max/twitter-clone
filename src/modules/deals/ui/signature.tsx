import { hash } from '@/kernel/rng';
import type { SignatureStyle } from '../engine/state';

/** Typefaces of the "Select style" tab. The size makes them look equally large. */
export const HANDS: { family: string; size: number }[] = [
  { family: 'ds-mrs-saint-delafield', size: 1.35 },
  { family: 'ds-herr-von-muellerhoff', size: 1.2 },
  { family: 'ds-homemade-apple', size: 0.72 },
  { family: 'ds-la-belle-aurore', size: 0.95 },
  { family: 'ds-reenie-beanie', size: 1.1 },
  { family: 'ds-sacramento', size: 1.05 },
  { family: 'ds-mr-de-haviland', size: 1.3 }
];
export const BOX = { width: 460, height: 140 };

/** A signature or initials as they appear on paper. `height` in px. */
export function Mark({
  style,
  initials,
  height = 34
}: {
  style: SignatureStyle;
  initials?: boolean;
  height?: number;
}): React.JSX.Element {
  const { mark, fullName } = style;
  const text = initials ? style.initials : fullName;
  if (mark.kind === 'drawn')
    return (
      <svg
        viewBox={`0 0 ${BOX.width} ${BOX.height}`}
        height={height * 1.25}
        className='max-w-full'
        role='img'
        aria-label={text}
      >
        <path
          d={initials ? mark.initialsPath : mark.path}
          fill='none'
          stroke='#111'
          strokeWidth='3.2'
          strokeLinecap='round'
          strokeLinejoin='round'
        />
      </svg>
    );
  const hand = HANDS[mark.font] ?? HANDS[0];
  return (
    <span
      className='block overflow-x-clip overflow-y-visible pr-1 pl-0.5 whitespace-nowrap text-[#111]'
      style={{
        fontFamily: `'${hand.family}', cursive`,
        fontSize: height * hand.size,
        lineHeight: `${height * 1.25}px`
      }}
    >
      {text}
    </span>
  );
}

/** Somebody else's hand: the same name always writes the same way. */
export const handOf = (name: string): SignatureStyle => ({
  fullName: name,
  initials: name
    .split(/\s+/)
    .map((word) => word[0])
    .join('')
    .slice(0, 3)
    .toUpperCase(),
  mark: { kind: 'typed', font: hash(name) % HANDS.length }
});

/** The frame Docusign puts around a finished signature. */
export function SignedBlock({
  style,
  id,
  initials
}: {
  style: SignatureStyle;
  id: string;
  initials?: boolean;
}): React.JSX.Element {
  return (
    <span className='relative inline-block max-w-full pt-[5px] pr-2 pb-[6px] pl-[10px] align-top font-[Arial]'>
      <span
        aria-hidden
        className='absolute top-[9px] bottom-[9px] left-0 w-[10px] rounded-l-[7px] border-[1.5px] border-r-0 border-[#4c00ff]'
      />
      <span className='absolute top-[3px] left-[12px] text-[8px] leading-none font-bold text-[#111]'>
        {initials ? 'Initial' : 'Signed by:'}
      </span>
      <span className='mt-[6px] block max-w-full'>
        <Mark style={style} initials={initials} height={initials ? 24 : 32} />
      </span>
      {!initials && (
        <span className='absolute bottom-[3px] left-[12px] text-[8px] leading-none whitespace-nowrap text-[#111]'>
          {id}...
        </span>
      )}
    </span>
  );
}
