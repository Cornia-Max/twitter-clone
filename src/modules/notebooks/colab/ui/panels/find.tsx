import { useEffect, useMemo, useRef } from 'react';
import cn from 'clsx';
import { findMatches } from '../../engine/cells';
import { useDoc, useNotebook, useView } from '../context';
import { FIELD, FOCUS, IconButton, PanelTitle, Pill } from '../parts';
import type { Match } from '../../engine/cells';

export function FindPanel(): React.JSX.Element {
  const { view, doc } = useNotebook();
  const cells = useDoc((s) => s.cells);
  const find = useView((s) => s.find);
  const field = useRef<HTMLInputElement>(null);
  const matches = useMemo(() => findMatches(cells, find.query, find), [cells, find]);
  const at = matches.length ? Math.min(find.at, matches.length - 1) : -1;
  useEffect(() => field.current?.select(), []);

  const set = (patch: Partial<typeof find>): void => view.set({ find: { ...find, ...patch } });
  const show = (match: Match): void => {
    view.reveal(match.cellId);
    if (view.doc.cell(match.cellId)?.type === 'code')
      setTimeout(() => {
        const editor = view.editors.get(match.cellId);
        if (editor && match.to <= editor.state.doc.length)
          editor.dispatch({ selection: { anchor: match.from, head: match.to }, scrollIntoView: true });
      }, 60);
  };
  const go = (by: number): void => {
    if (!matches.length) return;
    const next = (at + by + matches.length) % matches.length;
    set({ at: next });
    show(matches[next]);
  };
  const replacement = (source: string, match: Match): string => {
    if (!find.regex) return find.replace;
    const flags = find.matchCase ? '' : 'i';
    return source.slice(match.from, match.to).replace(new RegExp(find.query, flags), find.replace);
  };
  const replace = (chosen: Match[]): void => {
    const sources = new Map<string, string>();
    for (const match of [...chosen].reverse()) {
      const source = sources.get(match.cellId) ?? doc.cell(match.cellId)?.source ?? '';
      sources.set(
        match.cellId,
        source.slice(0, match.from) + replacement(source, match) + source.slice(match.to)
      );
    }
    doc.replaceSources(sources);
    if (chosen.length > 1) view.snack(`Replaced ${chosen.length} occurrences.`);
  };
  const toggle = (on: boolean): string =>
    cn(
      'h-7 min-w-7 rounded px-1.5 font-mono text-sm',
      on ? 'bg-(--c-rail) text-(--c-on-rail)' : 'hover:bg-(--c-hover)',
      FOCUS
    );

  return (
    <>
      <PanelTitle onClose={() => view.set({ left: null })}>Find and replace</PanelTitle>
      <div className='flex flex-col gap-3 px-5'>
        <div className='flex items-center gap-1'>
          <input
            ref={field}
            aria-label='Find'
            placeholder='Find'
            value={find.query}
            onChange={(event) => set({ query: event.target.value, at: 0 })}
            onKeyDown={(event) => event.key === 'Enter' && go(event.shiftKey ? -1 : 1)}
            className={FIELD}
          />
          <button
            type='button'
            title='Match case'
            aria-label='Match case'
            aria-pressed={find.matchCase}
            className={toggle(find.matchCase)}
            onClick={() => set({ matchCase: !find.matchCase, at: 0 })}
          >
            Aa
          </button>
          <button
            type='button'
            title='Regular expression'
            aria-label='Regular expression'
            aria-pressed={find.regex}
            className={toggle(find.regex)}
            onClick={() => set({ regex: !find.regex, at: 0 })}
          >
            .*
          </button>
        </div>
        <input
          aria-label='Replace'
          placeholder='Replace'
          value={find.replace}
          onChange={(event) => set({ replace: event.target.value })}
          className={FIELD}
        />
        <div className='flex items-center'>
          <Pill tone='text' className='h-8' disabled={at < 0} onClick={() => replace([matches[at]])}>
            Replace
          </Pill>
          <Pill tone='text' className='h-8' disabled={at < 0} onClick={() => replace(matches)}>
            Replace all
          </Pill>
          <span className='flex-1' />
          <IconButton icon='up' label='Previous match' disabled={at < 0} onClick={() => go(-1)} />
          <IconButton icon='down' label='Next match' disabled={at < 0} onClick={() => go(1)} />
        </div>
        <p role='status' className='text-sm text-(--c-quiet)'>
          {!find.query ? '' : matches.length ? `${at + 1} of ${matches.length}` : 'No results'}
        </p>
      </div>
      <ul className='mt-1 min-h-0 flex-1 overflow-y-auto px-3 pb-6'>
        {matches.slice(0, 300).map((match, i) => {
          const source = cells.find(({ id }) => id === match.cellId)?.source ?? '';
          const start = source.lastIndexOf('\n', match.from - 1) + 1;
          const end = source.indexOf('\n', match.to);
          return (
            <li key={i}>
              <button
                type='button'
                onClick={() => {
                  set({ at: i });
                  show(match);
                }}
                className={cn(
                  'w-full truncate rounded px-2 py-1.5 text-left font-mono text-xs hover:bg-(--c-hover)',
                  i === at && 'bg-(--c-hover)',
                  FOCUS
                )}
              >
                {match.from - start > 28
                  ? `…${source.slice(match.from - 24, match.from)}`
                  : source.slice(start, match.from)}
                <mark className='rounded-sm bg-[#ffdf99] text-[#1f1f1f]'>
                  {source.slice(match.from, match.to)}
                </mark>
                {source.slice(match.to, end < 0 ? undefined : end)}
              </button>
            </li>
          );
        })}
      </ul>
    </>
  );
}
