import { useState } from 'react';
import { ImagePlus } from 'lucide-react';
import { vfs } from '@/kernel/vfs';
import { pickFile } from '@/ui/file-picker';
import { Button } from './controls';

/** Small enough to live in the world's state. */
async function shrink(blob: Blob, side: number): Promise<string> {
  const bitmap = await createImageBitmap(blob);
  const scale = Math.min(1, side / Math.max(bitmap.width, bitmap.height));
  const canvas = Object.assign(document.createElement('canvas'), {
    width: Math.max(1, Math.round(bitmap.width * scale)),
    height: Math.max(1, Math.round(bitmap.height * scale))
  });
  canvas.getContext('2d')?.drawImage(bitmap, 0, 0, canvas.width, canvas.height);
  return canvas.toDataURL('image/webp', 0.86);
}

export function ImagePicker({
  url,
  onChange,
  side = 640
}: {
  url?: string;
  onChange: (url: string | undefined) => void;
  side?: number;
}): React.JSX.Element {
  const [error, setError] = useState('');
  const choose = async (): Promise<void> => {
    const file = await pickFile({ accept: 'image/*', title: 'Choose an image' });
    if (!file) return;
    try {
      const bytes = await vfs.read(file.volume, file.path);
      if (!bytes) throw new Error('gone');
      onChange(await shrink(new Blob([bytes as BlobPart], { type: file.mime }), side));
      setError('');
    } catch {
      setError('This file isn’t an image we can read. Use a JPEG, PNG or WEBP.');
    }
  };
  return (
    <div>
      <div className='flex items-center gap-3'>
        {url ? (
          <img src={url} alt='' className='size-14 rounded-md object-cover shadow-[0_0_0_1px_#d8dee4]' />
        ) : (
          <span className='grid size-14 place-items-center rounded-md bg-[#f5f6f8] text-[#818da0]'>
            <ImagePlus size={20} />
          </span>
        )}
        <Button onClick={() => void choose()}>{url ? 'Replace' : 'Upload'}</Button>
        {url && (
          <Button kind='plain' onClick={() => onChange(undefined)}>
            Remove
          </Button>
        )}
      </div>
      {error && <p className='mt-1.5 text-[13px] text-[#c0123c]'>{error}</p>}
    </div>
  );
}
