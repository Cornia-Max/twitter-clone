import cn from 'clsx';
import { bytes, fullDate, timeAgo } from '@/ui/format';
import { clock, DAY } from '@/kernel/clock';
import { extensionOf } from '@/ui/mime';
import { Icon } from '../../shared/kit';
import { Thumb } from '../../shared/thumb';
import { categoryOf } from '../ops';
import type { VStat } from '@/kernel/vfs';
import type { IconName } from '../../shared/kit';

export function iconOf(entry: Pick<VStat, 'path' | 'type'>): IconName {
  if (entry.type === 'dir') return 'folder';
  const by: Record<ReturnType<typeof categoryOf>, IconName> = {
    images: 'image',
    videos: 'movie',
    audio: 'music_note',
    documents: 'description',
    archives: 'folder_zip',
    code: 'code',
    other: 'draft'
  };
  return by[categoryOf(entry.path)];
}

/** What Google's apps paint their file icons with. */
export const TINT: Record<ReturnType<typeof categoryOf>, string> = {
  images: 'text-[#D93025] dark:text-[#F28B82]',
  videos: 'text-[#D93025] dark:text-[#F28B82]',
  audio: 'text-[#D93025] dark:text-[#F28B82]',
  documents: 'text-[#1A73E8] dark:text-[#8AB4F8]',
  archives: 'text-[#5F6368] dark:text-[#9AA0A6]',
  code: 'text-[#188038] dark:text-[#81C995]',
  other: 'text-[#5F6368] dark:text-[#9AA0A6]'
};

export const isPicture = (path: string): boolean => /^(images|videos)$/.test(categoryOf(path));

/** The square at the start of a row. */
export function FileTile({
  volume,
  entry,
  size = 48,
  className
}: {
  volume: string;
  entry: VStat;
  size?: number;
  className?: string;
}): React.JSX.Element {
  const box = { width: size, height: size };
  if (entry.type === 'file' && isPicture(entry.path))
    return (
      <Thumb
        volume={volume}
        path={entry.path}
        version={entry.mtime}
        className={cn('shrink-0 rounded-md', className)}
        style={box}
      />
    );
  return (
    <span className={cn('grid shrink-0 place-items-center text-(--sub)', className)} style={box}>
      <Icon name={iconOf(entry)} />
    </span>
  );
}

export const when = (at: number): string => {
  const now = clock.now();
  return now - at < 7 * DAY ? timeAgo(at, { style: 'long', now }) : timeAgo(at, { style: 'short', now });
};
export const detailOf = (entry: VStat): string =>
  entry.type === 'dir' ? when(entry.mtime) : `${bytes(entry.size)}, ${when(entry.mtime)}`;
export const exactly = (at: number): string => fullDate(at);
export const kindOf = (entry: VStat): string =>
  entry.type === 'dir'
    ? 'Folder'
    : extensionOf(entry.path)
      ? `${extensionOf(entry.path).toUpperCase()} file`
      : 'File';
