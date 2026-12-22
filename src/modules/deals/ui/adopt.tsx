import { useRef, useState } from 'react';
import cn from 'clsx';
import { X } from 'lucide-react';
import { Dialog } from '@/ui/dialog';
import { usePlayer } from '@/world/player';
import { deals } from '../engine/state';
import { Button, Field, ROOT } from './parts';
import { BOX, HANDS, Mark } from './signature';
import type { PointerEvent } from 'react';
import type { SignatureStyle } from '../engine/state';

/** A place to write by hand. Strokes are kept as one SVG path, so they stay sharp on paper. */
function Pad({
  path,
  onChange,
  label
}: {
  path: string;
  onChange: (path: string) => void;
  label: string;
}): React.JSX.Element {
  const writing = useRef(false);
  const point = (event: PointerEvent<SVGSVGElement>): string => {
    const { left, top, width, height } = event.currentTarget.getBoundingClientRect();
    const x = ((event.clientX - left) / width) * BOX.width;
    const y = ((event.clientY - top) / height) * BOX.height;
    return `${x.toFixed(1)} ${y.toFixed(1)}`;
  };
  return (
    <svg
      viewBox={`0 0 ${BOX.width} ${BOX.height}`}
      role='img'
      aria-label={label}
      className='block w-full cursor-crosshair touch-none bg-white'
      onPointerDown={(event) => {
        event.currentTarget.setPointerCapture(event.pointerId);
        writing.current = true;
        onChange(`${path} M${point(event)}`.trim());
      }}
      onPointerMove={(event) => {
        if (writing.current && event.buttons) onChange(`${path} L${point(event)}`);
      }}
      onPointerUp={() => (writing.current = false)}
      onPointerCancel={() => (writing.current = false)}
    >
      <path d='M20 112H440' stroke='#13003240' strokeWidth='1.5' />
      <path
        d={path}
        fill='none'
        stroke='#111'
        strokeWidth='3.2'
        strokeLinecap='round'
        strokeLinejoin='round'
      />
    </svg>
  );
}

const initialsOf = (name: string): string =>
  name
    .split(/\s+/)
    .map((word) => word[0] ?? '')
    .join('')
    .slice(0, 4)
    .toUpperCase();

/** "Adopt Your Signature": the name, then a typeface or the own hand. */
export function AdoptDialog({
  open,
  onClose,
  onAdopt,
  action = 'Adopt and Sign'
}: {
  open: boolean;
  onClose: () => void;
  onAdopt: (style: SignatureStyle) => void;
  action?: string;
}): React.JSX.Element {
  return (
    <Dialog
      open={open}
      onClose={onClose}
      label='Adopt Your Signature'
      fullScreenOnNarrow
      className={cn(ROOT, 'flex w-[640px] flex-col overflow-hidden rounded-[8px] bg-white')}
    >
      <Form onClose={onClose} onAdopt={onAdopt} action={action} />
    </Dialog>
  );
}

function Form({
  onClose,
  onAdopt,
  action
}: {
  onClose: () => void;
  onAdopt: (style: SignatureStyle) => void;
  action: string;
}): React.JSX.Element {
  const me = usePlayer();
  const known = deals.get().signature;
  const [fullName, setFullName] = useState(known?.fullName ?? (me ? `${me.firstName} ${me.lastName}` : ''));
  const [initials, setInitials] = useState(known?.initials ?? initialsOf(fullName));
  const [tab, setTab] = useState<'style' | 'draw'>(known?.mark.kind === 'drawn' ? 'draw' : 'style');
  const [font, setFont] = useState(known?.mark.kind === 'typed' ? known.mark.font : 0);
  const [changing, setChanging] = useState(false);
  const [drawn, setDrawn] = useState(
    known?.mark.kind === 'drawn'
      ? { path: known.mark.path, initialsPath: known.mark.initialsPath }
      : { path: '', initialsPath: '' }
  );
  const names = fullName.trim().length > 1 && initials.trim().length > 0;
  const ready = names && (tab === 'style' || (drawn.path.includes('L') && drawn.initialsPath.includes('L')));
  const typed = (index: number): SignatureStyle => ({
    fullName: fullName.trim(),
    initials: initials.trim(),
    mark: { kind: 'typed', font: index }
  });

  const preview = (index: number): React.JSX.Element => (
    <span className='flex min-w-0 items-center gap-3 overflow-hidden px-4 py-3 @lg:gap-6'>
      <span className='relative min-w-0 flex-[5] border-l-2 border-[#4c00ff] pl-2'>
        <span className='block text-[9px] font-semibold'>Signed by:</span>
        <Mark style={typed(index)} height={32} />
      </span>
      <span className='relative min-w-0 flex-[2] border-l-2 border-[#4c00ff] pl-2'>
        <span className='block text-[9px] font-semibold'>Initial</span>
        <Mark style={typed(index)} initials height={26} />
      </span>
    </span>
  );

  return (
    <>
      <header className='flex items-center justify-between px-6 pt-6 pb-2'>
        <h2 className='text-[22px] leading-7'>Adopt Your Signature</h2>
        <button
          type='button'
          aria-label='Close'
          onClick={onClose}
          className='-mr-2 rounded p-2 hover:bg-[#1300320d]'
        >
          <X size={20} />
        </button>
      </header>
      <div className='min-h-0 flex-1 overflow-y-auto px-6 pb-4'>
        <p className='text-[14px]'>Confirm your name, initials, and signature.</p>
        <p className='mt-3 text-[12px] text-[#c70547]'>* Required</p>
        <div className='mt-2 grid grid-cols-[1fr_96px] gap-4'>
          <Field
            label='Full Name'
            required
            value={fullName}
            maxLength={60}
            onChange={({ target }) => {
              setFullName(target.value);
              setInitials(initialsOf(target.value));
            }}
          />
          <Field
            label='Initials'
            required
            value={initials}
            maxLength={5}
            onChange={({ target }) => setInitials(target.value)}
          />
        </div>
        <div role='tablist' className='mt-5 flex border-b border-[#19182326]'>
          {(['style', 'draw'] as const).map((key) => (
            <button
              key={key}
              type='button'
              role='tab'
              aria-selected={tab === key}
              onClick={() => setTab(key)}
              className={cn(
                '-mb-px border-b-[3px] px-4 py-2.5 text-[14px] font-medium',
                tab === key ? 'border-[#4c00ff] text-[#4100ca]' : 'border-transparent hover:bg-[#1300320d]'
              )}
            >
              {key === 'style' ? 'Select Style' : 'Draw'}
            </button>
          ))}
        </div>
        {tab === 'style' ? (
          <div className='mt-4'>
            <div className='mb-2 flex items-center justify-between text-[13px] font-medium'>
              <span>Preview</span>
              <button
                type='button'
                onClick={() => setChanging(!changing)}
                className='text-[#4100ca] hover:underline'
              >
                {changing ? 'Done' : 'Change Style'}
              </button>
            </div>
            {changing ? (
              <div role='radiogroup' aria-label='Style' className='rounded-[4px] border border-[#19182326]'>
                {HANDS.map(({ family }, index) => (
                  <button
                    key={family}
                    type='button'
                    role='radio'
                    aria-checked={font === index}
                    aria-label={`Style ${index + 1}`}
                    onClick={() => {
                      setFont(index);
                      setChanging(false);
                    }}
                    className={cn(
                      'block w-full border-b border-[#19182326] text-left last:border-0 hover:bg-[#4c00ff0a]',
                      font === index && 'bg-[#4c00ff14]'
                    )}
                  >
                    {preview(index)}
                  </button>
                ))}
              </div>
            ) : (
              <div className='rounded-[4px] border border-[#19182326] bg-[#f7f6f7]'>{preview(font)}</div>
            )}
          </div>
        ) : (
          <div className='mt-4 grid gap-4 @lg:grid-cols-[2fr_1fr]'>
            {(['path', 'initialsPath'] as const).map((key) => (
              <div key={key}>
                <div className='mb-2 flex items-center justify-between text-[13px] font-medium'>
                  <span>{key === 'path' ? 'Draw your signature' : 'Draw your initials'}</span>
                  <button
                    type='button'
                    onClick={() => setDrawn({ ...drawn, [key]: '' })}
                    className='text-[#4100ca] hover:underline'
                  >
                    Clear
                  </button>
                </div>
                <div className='overflow-hidden rounded-[4px] border border-[#130032a6]'>
                  <Pad
                    path={drawn[key]}
                    onChange={(path) => setDrawn({ ...drawn, [key]: path })}
                    label={key === 'path' ? 'Signature' : 'Initials'}
                  />
                </div>
              </div>
            ))}
          </div>
        )}
        <p className='mt-5 text-[12px] leading-[18px] text-[#130032b3]'>
          By selecting {action}, I agree that the signature and initials will be the electronic representation
          of my signature and initials for all purposes when I (or my agent) use them on documents, including
          legally binding contracts.
        </p>
      </div>
      <footer className='flex gap-3 border-t border-[#19182326] px-6 py-4'>
        <Button
          disabled={!ready}
          onClick={() =>
            onAdopt(
              tab === 'style'
                ? typed(font)
                : { fullName: fullName.trim(), initials: initials.trim(), mark: { kind: 'drawn', ...drawn } }
            )
          }
        >
          {action}
        </Button>
        <Button look='soft' onClick={onClose}>
          Cancel
        </Button>
      </footer>
    </>
  );
}
