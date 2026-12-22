import { useEffect, useRef, useState } from 'react';
import { box } from '../../engine/ask';
import { replaceIn, searchFolder, LIMIT } from '../../engine/search';
import { relative } from '../../engine/folders';
import { code, live } from '../../engine/state';
import { openFile } from '../../engine/tabs';
import { run } from '../../engine/commands';
import { vfs } from '@/kernel/vfs';
import { FileIcon } from '../file-icon';
import { Icon } from '../icon';
import { Badge, Button, Empty, Field, Toggle, Tool } from '../kit';
import { SideTitle } from './section';
import type { Hit, Match, Query } from '../../engine/search';
import type { Folder } from '../../engine/types';

function MatchLine({
  match,
  by,
  onOpen,
  onReplace
}: {
  match: Match;
  by: string | null;
  onOpen: () => void;
  onReplace?: () => void;
}): React.JSX.Element {
  // Long lines are cut so that the match is still visible.
  const from = Math.max(0, match.column - 1 - 26);
  const start = from
    ? `…${match.text.slice(from, match.column - 1)}`
    : match.text.slice(0, match.column - 1).trimStart();
  const found = match.text.slice(match.column - 1, match.column - 1 + match.length);
  return (
    <div className='group/match flex h-[22px] items-center pr-2 hover:bg-(--v-hover) pointer-coarse:h-9'>
      <button
        type='button'
        onClick={onOpen}
        className='h-full min-w-0 flex-1 truncate pl-9 text-left text-[13px] whitespace-pre'
      >
        {start}
        {by === null ? (
          <mark className='bg-(--v-match) text-inherit'>{found}</mark>
        ) : (
          <>
            <del className='bg-(--v-del-word)'>{found}</del>
            <ins className='bg-(--v-add-word) no-underline'>{by}</ins>
          </>
        )}
        {match.text.slice(match.column - 1 + match.length, match.column + 160)}
      </button>
      {onReplace && (
        <Tool
          icon='replace-all'
          label='Replace in this file'
          className='opacity-0 group-hover/match:opacity-100'
          onClick={onReplace}
        />
      )}
    </div>
  );
}

export function Search({ folder }: { folder: Folder | null }): React.JSX.Element {
  const { query, replaceOpen, focus } = live.use((s) => ({
    query: s.search,
    replaceOpen: s.replaceOpen,
    focus: s.searchFocus
  }));
  const [by, setBy] = useState('');
  const [details, setDetails] = useState(!!(query.include || query.exclude));
  const [hits, setHits] = useState<Hit[] | null>(null);
  const [problem, setProblem] = useState('');
  const [closed, setClosed] = useState<string[]>([]);
  const [round, setRound] = useState(0);
  const { drafts } = code.use((s) => ({ drafts: s.drafts }));
  const latest = useRef(0);
  const change = (patch: Partial<Query>): void => live.set((s) => void Object.assign(s.search, patch));

  useEffect(() => {
    if (!folder) return;
    const id = ++latest.current;
    const timer = setTimeout(() => {
      searchFolder(folder, query, () => latest.current !== id)
        .then((found) => {
          if (latest.current !== id) return;
          setProblem('');
          setHits(query.text ? found : null);
        })
        .catch((error: unknown) => {
          if (latest.current !== id) return;
          setHits(null);
          setProblem(error instanceof Error ? error.message : 'Invalid search');
        });
    }, 250);
    return () => clearTimeout(timer);
  }, [folder, query, round, drafts]);
  useEffect(() => (folder ? vfs.watch(folder.volume, () => setRound((n) => n + 1)) : undefined), [folder]);

  const places = hits?.reduce((sum, { matches }) => sum + matches.length, 0) ?? 0;
  const counted = `${places}${places >= LIMIT ? '+' : ''} ${places === 1 ? 'result' : 'results'} in ${hits?.length ?? 0} ${hits?.length === 1 ? 'file' : 'files'}`;
  const replace = async (only?: string[]): Promise<void> => {
    if (!folder || !hits) return;
    if (!only) {
      const button = await box(
        `Replace ${places} ${places === 1 ? 'occurrence' : 'occurrences'} across ${hits.length} ${hits.length === 1 ? 'file' : 'files'} with ‘${by}’?`,
        { severity: 'info', buttons: ['Replace'] }
      );
      if (!button) return;
    }
    await replaceIn(folder, query, by, only);
    setRound((n) => n + 1);
  };
  return (
    <>
      <SideTitle
        tools={
          <>
            <Tool
              icon='refresh'
              label='Refresh'
              disabled={!query.text}
              onClick={() => setRound((n) => n + 1)}
            />
            <Tool
              icon='clear-all'
              label='Clear Search Results'
              disabled={!query.text}
              onClick={() => change({ text: '' })}
            />
            <Tool
              icon='collapse-all'
              label='Collapse All'
              disabled={!hits?.length}
              onClick={() => setClosed(closed.length ? [] : (hits ?? []).map(({ path }) => path))}
            />
          </>
        }
      >
        Search
      </SideTitle>
      <div className='shrink-0 space-y-1 pr-3 pl-0.5'>
        <div className='flex gap-0.5'>
          <button
            type='button'
            aria-label='Toggle Replace'
            aria-expanded={replaceOpen}
            onClick={() => live.set((s) => void (s.replaceOpen = !replaceOpen))}
            className='grid w-4 shrink-0 place-items-center rounded hover:bg-(--v-hover) pointer-coarse:w-7'
          >
            <Icon name={replaceOpen ? 'chevron-down' : 'chevron-right'} />
          </button>
          <div className='min-w-0 flex-1 space-y-1'>
            <Field
              value={query.text}
              onChange={(text) => change({ text })}
              placeholder='Search'
              aria-label='Search'
              focusKey={focus}
              bad={!!problem}
            >
              <Toggle
                icon='case-sensitive'
                label='Match Case'
                on={query.caseSensitive}
                onClick={() => change({ caseSensitive: !query.caseSensitive })}
              />
              <Toggle
                icon='whole-word'
                label='Match Whole Word'
                on={query.word}
                onClick={() => change({ word: !query.word })}
              />
              <Toggle
                icon='regex'
                label='Use Regular Expression'
                on={query.regex}
                onClick={() => change({ regex: !query.regex })}
              />
            </Field>
            {problem && <p className='text-xs text-(--v-error)'>{problem}</p>}
            {replaceOpen && (
              <div className='flex items-center gap-1'>
                <Field
                  value={by}
                  onChange={setBy}
                  placeholder='Replace'
                  aria-label='Replace'
                  boxClassName='flex-1'
                />
                <Tool
                  icon='replace-all'
                  label='Replace All'
                  disabled={!places}
                  onClick={() => void replace()}
                />
              </div>
            )}
          </div>
        </div>
        <div className='flex justify-end'>
          <Tool
            icon='ellipsis'
            label='Toggle Search Details'
            on={details}
            onClick={() => setDetails(!details)}
          />
        </div>
        {details && (
          <div className='space-y-1 pl-4 text-xs'>
            <p>files to include</p>
            <Field
              value={query.include}
              onChange={(include) => change({ include })}
              placeholder='e.g. *.py, src/'
              aria-label='files to include'
            />
            <p>files to exclude</p>
            <Field
              value={query.exclude}
              onChange={(exclude) => change({ exclude })}
              placeholder='e.g. *.test.ts'
              aria-label='files to exclude'
            />
          </div>
        )}
      </div>
      {!folder && (
        <Empty
          action={
            <Button className='w-full' onClick={() => run('file.openFolder')}>
              Open Folder
            </Button>
          }
        >
          You have not opened a folder. Nothing can be searched.
        </Empty>
      )}
      {hits && (
        <p role='status' className='shrink-0 px-5 py-2 text-xs text-(--v-dim)'>
          {places ? counted : 'No results found. Review your settings for configured exclusions.'}
        </p>
      )}
      <div className='thin-scrollbar min-h-0 flex-1 overflow-y-auto pb-4'>
        {folder &&
          hits?.map(({ path, matches }) => {
            const inner = relative(folder, path);
            const name = inner.slice(inner.lastIndexOf('/') + 1);
            const open = !closed.includes(path);
            return (
              <div key={path}>
                <div className='group/file flex h-[22px] items-center gap-1 pr-2 pl-2 hover:bg-(--v-hover) pointer-coarse:h-9'>
                  <button
                    type='button'
                    aria-expanded={open}
                    onClick={() => setClosed(open ? [...closed, path] : closed.filter((one) => one !== path))}
                    className='flex h-full min-w-0 flex-1 items-center gap-1 text-left text-[13px]'
                  >
                    <Icon name={open ? 'chevron-down' : 'chevron-right'} />
                    <FileIcon name={name} />
                    <span className='shrink-0'>{name}</span>
                    <span className='truncate text-xs text-(--v-dim)'>
                      {inner.slice(0, -name.length - 1)}
                    </span>
                  </button>
                  {replaceOpen && (
                    <Tool
                      icon='replace-all'
                      label={`Replace All in ${name}`}
                      className='opacity-0 group-hover/file:opacity-100 pointer-coarse:opacity-100'
                      onClick={() => void replace([path])}
                    />
                  )}
                  <Badge className='bg-(--v-button)! text-(--v-fg)!'>{matches.length}</Badge>
                </div>
                {open &&
                  matches.map((match, i) => (
                    <MatchLine
                      key={i}
                      match={match}
                      by={replaceOpen && by ? by : null}
                      onOpen={() =>
                        openFile(path, {
                          preview: true,
                          line: match.line,
                          column: match.column,
                          endColumn: match.column + match.length
                        })
                      }
                    />
                  ))}
              </div>
            );
          })}
      </div>
    </>
  );
}
