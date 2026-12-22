import { useEffect, useLayoutEffect, useRef, useState } from 'react';
import cn from 'clsx';
import { FileText, X } from 'lucide-react';
import { createSlice } from '@/kernel/slice';
import { bytes } from '@/ui/format';
import { Media } from '@/ui/media';
import { has } from '../../engine/chat/rules';
import { say, startChat, stopByHand } from '../../engine/chat/send';
import { live } from '../../engine/chat/store';
import { useApp } from './app';
import { useDictation } from './dictation';
import { chooseFiles, MAX_FILES, takeFiles } from './files';
import type { ClipboardEvent, DragEvent, KeyboardEvent, RefObject } from 'react';
import type { Id } from '@/contracts/common';
import type { ChatFile } from '../../engine/chat/store';

/** What was typed and not sent, by chat. Survives going to another chat and back. */
const drafts = createSlice('ailabs_drafts', () => ({ text: {} as Record<string, string> }), {
  persist: false
});

export interface Draft {
  text: string;
  setText: (text: string) => void;
  files: ChatFile[];
  addFiles: () => Promise<void>;
  /** The maker can switch file uploads off for everybody. */
  takesFiles: boolean;
  removeFile: (id: Id) => void;
  /** An answer is being written in this chat. */
  busy: boolean;
  ready: boolean;
  send: (text?: string) => void;
  stop: () => void;
  dropping: boolean;
  dropArea: {
    onDragOver: (event: DragEvent) => void;
    onDragLeave: () => void;
    onDrop: (event: DragEvent) => void;
  };
  field: RefObject<HTMLTextAreaElement | null>;
  keys: (event: KeyboardEvent<HTMLTextAreaElement>) => void;
  paste: (event: ClipboardEvent<HTMLTextAreaElement>) => void;
  dictation: ReturnType<typeof useDictation>;
}

/** `before` turns what was typed into what is sent, for pages that only make pictures. */
export function useDraft({
  projectId,
  temporary,
  before
}: {
  projectId?: Id;
  temporary?: boolean;
  before?: (text: string) => string;
} = {}): Draft {
  const { product, desk, chat, go } = useApp();
  const key = `${desk.key}:${chat?.id ?? projectId ?? 'new'}`;
  const text = drafts.use((s) => s.text[key] ?? '');
  const [files, setFiles] = useState<ChatFile[]>([]);
  const [dropping, setDropping] = useState(false);
  const busy = live.use((s) => Boolean(chat && s.byChat[chat.id]));
  const field = useRef<HTMLTextAreaElement>(null);
  const setText = (value: string): void => drafts.set((s) => void (s.text[key] = value));
  const takesFiles = has(product.id, 'files');
  const room = takesFiles ? MAX_FILES - files.length : 0;
  const add = (more: ChatFile[]): void => {
    setFiles((now) => [...now, ...more].slice(0, MAX_FILES));
    field.current?.focus();
  };
  const ready = Boolean(text.trim() || files.length) && !busy;
  const send = (given?: string): void => {
    const typed = given ?? text;
    if ((!typed.trim() && !files.length) || busy) return;
    const draft = { text: before ? before(typed.trim()) : typed, files };
    drafts.set((s) => void delete s.text[key]);
    setFiles([]);
    if (chat) say(product.id, chat.id, draft);
    else go('chat', startChat(product.id, draft, { modelId: desk.prefs.modelId, projectId, temporary }));
  };
  const dictation = useDictation((words) => {
    const now = drafts.get().text[key] ?? '';
    setText(now ? `${now.trimEnd()} ${words}` : words);
  });

  return {
    text,
    setText,
    files,
    takesFiles,
    addFiles: async () => add(await chooseFiles(room)),
    removeFile: (id) => setFiles((now) => now.filter((file) => file.id !== id)),
    busy,
    ready,
    send,
    stop: () => chat && stopByHand(chat.id),
    dropping,
    dropArea: {
      onDragOver: (event) => {
        if (!takesFiles) return;
        event.preventDefault();
        setDropping(true);
      },
      onDragLeave: () => setDropping(false),
      onDrop: (event) => {
        event.preventDefault();
        setDropping(false);
        if (takesFiles && event.dataTransfer.items.length) void takeFiles(event.dataTransfer, room).then(add);
      }
    },
    field,
    keys: (event) => {
      if (event.key !== 'Enter' || event.shiftKey || event.nativeEvent.isComposing) return;
      event.preventDefault();
      send();
    },
    paste: (event) => {
      if (!takesFiles || !event.clipboardData.files.length) return;
      event.preventDefault();
      void takeFiles(event.clipboardData, room).then(add);
    },
    dictation
  };
}

/** The field that grows with what is in it. */
export function Field({
  draft,
  placeholder,
  autoFocus,
  className
}: {
  draft: Draft;
  placeholder: string;
  autoFocus?: boolean;
  className?: string;
}): React.JSX.Element {
  const { text, field } = draft;
  useLayoutEffect(() => {
    const area = field.current;
    if (!area) return;
    area.style.height = '0';
    area.style.height = `${Math.min(area.scrollHeight, 260)}px`;
  }, [text, field]);
  useEffect(() => {
    // Touch keyboards should come up when the field is tapped, not when a page opens.
    if (autoFocus && matchMedia('(pointer: fine)').matches) field.current?.focus({ preventScroll: true });
  }, [autoFocus, field]);
  return (
    <textarea
      ref={field}
      rows={1}
      value={text}
      aria-label={placeholder}
      placeholder={placeholder}
      onChange={(event) => draft.setText(event.target.value)}
      onKeyDown={draft.keys}
      onPaste={draft.paste}
      className={cn(
        'thin-scrollbar block w-full resize-none bg-transparent text-[16px] leading-6 text-(--ink) outline-none placeholder:overflow-hidden placeholder:text-ellipsis placeholder:whitespace-nowrap placeholder:text-(--faint)',
        className
      )}
    />
  );
}

export const FileChip = ({
  file,
  onRemove
}: {
  file: ChatFile;
  onRemove?: () => void;
}): React.JSX.Element => (
  <div className='relative flex h-16 max-w-56 min-w-0 items-center gap-2.5 overflow-hidden rounded-xl border border-(--line) bg-(--box) pr-3 text-left text-(--ink)'>
    {/^image\//.test(file.mime) ? (
      <div className='size-16 shrink-0 overflow-hidden'>
        <Media
          item={{ id: file.id, kind: 'image', url: file.url, alt: file.name, provenance: 'player' }}
          className='size-full object-cover'
        />
      </div>
    ) : (
      <span className='ml-2.5 grid size-10 shrink-0 place-items-center rounded-lg bg-(--hover) text-(--soft)'>
        <FileText size={20} strokeWidth={1.6} />
      </span>
    )}
    <span className={cn('min-w-0', onRemove && 'pr-4')}>
      <span className='block truncate text-[13px] leading-4.5 font-medium'>{file.name}</span>
      <span className='block text-xs text-(--soft)'>{bytes(file.sizeBytes)}</span>
    </span>
    {onRemove && (
      <button
        type='button'
        aria-label={`Remove ${file.name}`}
        onClick={onRemove}
        className='absolute top-1 right-1 grid size-5 cursor-pointer place-items-center rounded-full bg-(--ink) text-(--page)'
      >
        <X size={12} />
      </button>
    )}
  </div>
);

export const Files = ({
  draft,
  className
}: {
  draft: Draft;
  className?: string;
}): React.JSX.Element | null =>
  draft.files.length ? (
    <div className={cn('flex flex-wrap gap-2', className)}>
      {draft.files.map((file) => (
        <FileChip key={file.id} file={file} onRemove={() => draft.removeFile(file.id)} />
      ))}
    </div>
  ) : null;
