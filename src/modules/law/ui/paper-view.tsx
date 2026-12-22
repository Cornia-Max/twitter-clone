import type { Mark, PaperLayout } from '../engine/paper/layout';
import type { Font } from '../engine/paper/metrics';

const FONT: Record<Font, { family: string; weight?: number; style?: string }> = {
  r: { family: "'Times New Roman', 'Liberation Serif', Times, serif" },
  b: { family: "'Times New Roman', 'Liberation Serif', Times, serif", weight: 700 },
  i: { family: "'Times New Roman', 'Liberation Serif', Times, serif", style: 'italic' },
  s: { family: "Helvetica, Arial, 'Liberation Sans', sans-serif" }
};

function draw(mark: Mark, key: number): React.JSX.Element {
  if (mark.kind === 'line')
    return (
      <line
        key={key}
        x1={mark.x1}
        y1={mark.y1}
        x2={mark.x2}
        y2={mark.y2}
        stroke={mark.colour ?? '#000'}
        strokeWidth={mark.width}
      />
    );
  if (mark.kind === 'box')
    return (
      <g key={key} stroke='#000' strokeWidth={0.8} fill='none'>
        <rect x={mark.x} y={mark.y - mark.size} width={mark.size} height={mark.size} />
        {mark.ticked && (
          <path
            d={`M${mark.x + 1.5} ${mark.y - mark.size + 1.5}l${mark.size - 3} ${mark.size - 3}m0 ${3 - mark.size}l${3 - mark.size} ${mark.size - 3}`}
          />
        )}
      </g>
    );
  const { family, weight, style } = FONT[mark.font];
  return (
    <text
      key={key}
      x={mark.x}
      y={mark.y}
      fontFamily={family}
      fontWeight={weight}
      fontStyle={style}
      fontSize={mark.size}
      fill={mark.colour ?? '#000'}
      textLength={mark.text.trim().length > 1 ? mark.width : undefined}
      lengthAdjust='spacingAndGlyphs'
      xmlSpace='preserve'
    >
      {mark.text}
    </text>
  );
}

/** The pages of a paper, exactly as its PDF has them. Text can be selected. */
export const PaperView = ({
  layout,
  className
}: {
  layout: PaperLayout;
  className?: string;
}): React.JSX.Element => (
  <div className={className}>
    {layout.pages.map(({ marks }, i) => (
      <svg
        key={i}
        viewBox={`0 0 ${layout.width} ${layout.height}`}
        role='img'
        aria-label={`${layout.title}, page ${i + 1}`}
        className='mx-auto mb-3 block w-full max-w-[816px] bg-white shadow-[0_1px_4px_rgba(0,0,0,.35)] select-text'
      >
        {marks.map(draw)}
      </svg>
    ))}
  </div>
);
