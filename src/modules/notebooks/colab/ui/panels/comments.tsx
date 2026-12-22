import { useState } from 'react';
import cn from 'clsx';
import { clock } from '@/kernel/clock';
import { newId } from '@/kernel/ids';
import { useAccount } from '@/world/accounts';
import { Avatar } from '@/ui/avatar';
import { RelativeTime } from '@/ui/format';
import { colab } from '../../engine/store';
import { useDoc, useNotebook, useView } from '../context';
import { FOCUS, IconButton, Note, PanelTitle, Pill } from '../parts';

export function CommentsPanel(): React.JSX.Element {
  const { view, doc } = useNotebook();
  const account = useAccount('google');
  const comments = colab.use((s) => s.comments[doc.key] ?? []);
  const cells = useDoc((s) => s.cells);
  const current = useView((s) => s.commenting ?? s.current);
  const [text, setText] = useState('');
  const [all, setAll] = useState(false);
  const shown = comments.filter((item) => all || !item.resolved);
  const cell = cells.find(({ id }) => id === current);
  const change = (id: string, how: 'delete' | 'resolve'): void =>
    colab.set((s) => {
      const list = s.comments[doc.key] ?? [];
      if (how === 'delete') s.comments[doc.key] = list.filter((item) => item.id !== id);
      else for (const item of list) if (item.id === id) item.resolved = !item.resolved;
    });
  return (
    <>
      <PanelTitle onClose={() => view.set({ right: null, commenting: null })}>Comments</PanelTitle>
      <div className='min-h-0 flex-1 overflow-y-auto px-5 pb-4'>
        {shown.length === 0 && (
          <Note>There are no {comments.length ? 'open ' : ''}comments on this notebook yet.</Note>
        )}
        {shown.map((item) => {
          const target = cells.find(({ id }) => id === item.cellId);
          return (
            <article
              key={item.id}
              className={cn('mb-3 rounded-xl border border-(--c-soft) p-3', item.resolved && 'opacity-60')}
            >
              <div className='flex items-center gap-2 text-sm'>
                <Avatar
                  name={item.author}
                  size={24}
                  src={item.author === account?.displayName ? account?.avatarUrl : undefined}
                />
                <span className='min-w-0 flex-1 truncate font-medium'>{item.author}</span>
                <span className='text-xs text-(--c-quiet)'>
                  <RelativeTime at={item.at} />
                </span>
                <IconButton
                  icon='check'
                  label={item.resolved ? 'Reopen' : 'Mark as resolved'}
                  box={28}
                  size={18}
                  onClick={() => change(item.id, 'resolve')}
                />
                <IconButton
                  icon='delete'
                  label='Delete comment'
                  box={28}
                  size={18}
                  onClick={() => change(item.id, 'delete')}
                />
              </div>
              <button
                type='button'
                disabled={!target}
                onClick={() => view.reveal(item.cellId)}
                className={cn(
                  'mt-1 block w-full truncate rounded border-l-2 border-[#f9ab00] pl-2 text-left font-mono text-xs text-(--c-quiet)',
                  FOCUS
                )}
              >
                {target ? target.source.split('\n')[0] || 'Empty cell' : 'The cell was deleted'}
              </button>
              <p className='mt-2 text-sm whitespace-pre-wrap [overflow-wrap:anywhere]'>{item.text}</p>
            </article>
          );
        })}
        {comments.some((item) => item.resolved) && (
          <Pill tone='text' className='h-8' onClick={() => setAll(!all)}>
            {all ? 'Hide resolved' : 'Show resolved'}
          </Pill>
        )}
      </div>
      {account && cell ? (
        <form
          className='border-t border-(--c-soft) p-4'
          onSubmit={(event) => {
            event.preventDefault();
            if (!text.trim()) return;
            colab.set((s) => {
              (s.comments[doc.key] ??= []).push({
                id: newId('note'),
                cellId: cell.id,
                author: account.displayName,
                text: text.trim(),
                at: clock.now()
              });
            });
            setText('');
          }}
        >
          <p className='mb-2 truncate text-xs text-(--c-quiet)'>
            On: {cell.source.split('\n')[0].replace(/^#+\s*/, '') || 'empty cell'}
          </p>
          <textarea
            aria-label='Comment'
            placeholder='Comment'
            rows={2}
            value={text}
            onChange={(event) => setText(event.target.value)}
            className='w-full resize-none rounded-lg border border-(--c-line) bg-transparent p-2 text-sm outline-none focus:border-(--c-link)'
          />
          <div className='mt-1 flex justify-end'>
            <Pill className='h-8 px-4' type='submit' disabled={!text.trim()}>
              Comment
            </Pill>
          </div>
        </form>
      ) : (
        <Note className='border-t border-(--c-soft) p-4'>
          {account ? 'Select a cell to comment on it.' : 'Sign in to comment.'}
        </Note>
      )}
    </>
  );
}
