import { useRef, useState } from 'react';
import cn from 'clsx';
import { Camera, Images, PenTool, Plus, Smartphone, Trash2 } from 'lucide-react';
import { vfs } from '@/kernel/vfs';
import { pickFile } from '@/ui/file-picker';
import { Spinner } from '@/ui/spinner';
import { decode, keepLogo } from '../engine/logo';
import { studio } from '../engine/state';
import { CropDialog } from './crop';
import { FOCUS } from './look';
import { Mark } from './mark';
import { Row, Sheet } from './parts';
import type { Id } from '@/contracts/common';
import type { Logo } from '../engine/state';

const ICON = {
  size: 22,
  strokeWidth: 1.8,
  className: 'shrink-0 text-(--co-text)',
  'aria-hidden': true
} as const;

/** Where a logo can come from. Everything ends in the same square. Stands in a row that wraps, for what may go wrong. */
export function LogoButton({
  id,
  name,
  logo,
  src,
  size = 92,
  onLogo,
  onDraw
}: {
  /** Draft or company, for a drawing that is under way. */
  id: Id;
  name: string;
  logo: Logo | null | undefined;
  src?: string;
  size?: number;
  onLogo: (logo: Logo | null) => void;
  /** Null as long as there is nothing to draw from. */
  onDraw: (() => void) | null;
}): React.JSX.Element {
  const [open, setOpen] = useState(false);
  const [picture, setPicture] = useState<HTMLCanvasElement>();
  const [trouble, setTrouble] = useState('');
  const [busy, setBusy] = useState(false);
  const device = useRef<HTMLInputElement>(null);
  const camera = useRef<HTMLInputElement>(null);
  const { drawing, word } = studio.use((s) => ({ drawing: !!s.drawing[id], word: s.trouble[id] }));
  const has = !!logo || !!src;

  const take = async (file: Blob | null | undefined): Promise<void> => {
    if (!file) return;
    setOpen(false);
    setTrouble('');
    setBusy(true);
    const decoded = await decode(file);
    setBusy(false);
    if (decoded) setPicture(decoded);
    else setTrouble('This picture can’t be read here. Try a PNG or a JPG.');
  };
  const fromInput = (event: React.ChangeEvent<HTMLInputElement>): void => {
    const file = event.target.files?.[0];
    event.target.value = '';
    void take(file);
  };
  const fromPhone = async (): Promise<void> => {
    setOpen(false);
    const file = await pickFile({ accept: 'image/*', title: 'Choose a logo' });
    if (file)
      void take(
        new Blob([(await vfs.read(file.volume, file.path)) as Uint8Array<ArrayBuffer>], { type: file.mime })
      );
  };
  const note = trouble || word;
  return (
    <>
      <button
        type='button'
        aria-label={has ? 'Change the logo' : 'Add a logo'}
        onClick={() => (setTrouble(''), setOpen(true))}
        className={cn('relative shrink-0 transition-transform active:scale-95', FOCUS, 'rounded-[28%]')}
      >
        {has ? (
          <Mark
            logo={logo}
            src={src}
            name={name}
            size={size}
            className='rounded-[28%] shadow-[0_0_0_1px_rgb(120_130_145/.25)]'
          />
        ) : (
          <span
            className='grid place-items-center rounded-[28%] border-2 border-dashed border-[#b3bac6] text-[#5a616d] dark:border-[#59606c] dark:text-[#a2a9b5]'
            style={{ width: size, height: size }}
          >
            <span
              className={cn(
                'flex flex-col items-center gap-0.5 text-[14px] font-medium',
                (drawing || busy) && 'invisible'
              )}
            >
              <Plus size={24} strokeWidth={2} aria-hidden /> Logo
            </span>
          </span>
        )}
        {(drawing || busy) && (
          <span className='absolute inset-0 grid place-items-center rounded-[28%] bg-black/45 text-white'>
            <Spinner size={26} />
          </span>
        )}
      </button>
      <span role='status' className='sr-only'>
        {drawing ? 'A logo is being drawn' : ''}
      </span>
      <input
        ref={device}
        type='file'
        accept='image/*,.heic,.heif,.svg'
        hidden
        onChange={fromInput}
        data-logo-file
      />
      <input ref={camera} type='file' accept='image/*' capture='environment' hidden onChange={fromInput} />
      {note && (
        <p
          role='alert'
          className='order-last w-full text-[14px] leading-5 text-[#b3261e] dark:text-[#ffb4ab]'
        >
          {note}
        </p>
      )}
      {open && (
        <Sheet title='Logo' onClose={() => setOpen(false)}>
          <Row
            icon={<Smartphone {...ICON} />}
            title='From this device'
            detail='A picture from your own phone or computer'
            onClick={() => device.current?.click()}
          />
          <Row
            icon={<Images {...ICON} />}
            title='Photos and Files'
            detail='What is already on this phone'
            onClick={() => void fromPhone()}
          />
          <Row icon={<Camera {...ICON} />} title='Camera' onClick={() => camera.current?.click()} />
          <Row
            icon={<PenTool {...ICON} />}
            title={drawing ? 'Drawing one now' : 'Make one for me'}
            detail={onDraw ? 'Drawn from the name and what you do' : 'Type a name first'}
            onClick={
              onDraw && !drawing
                ? () => {
                    setOpen(false);
                    onDraw();
                  }
                : undefined
            }
          />
          {logo && logo.made !== 'letter' && (
            <Row
              icon={<Trash2 {...ICON} />}
              title='Remove'
              detail='The first letter takes its place'
              onClick={() => {
                setOpen(false);
                onLogo(null);
              }}
            />
          )}
        </Sheet>
      )}
      {picture && (
        <CropDialog
          picture={picture}
          onClose={() => setPicture(undefined)}
          onDone={(square) => {
            setPicture(undefined);
            setBusy(true);
            void keepLogo(square, 'picture')
              .then(onLogo, () => setTrouble('There is no room to save this picture.'))
              .finally(() => setBusy(false));
          }}
        />
      )}
    </>
  );
}
