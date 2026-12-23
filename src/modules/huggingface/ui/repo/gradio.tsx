import { useEffect, useRef, useState } from 'react';
import cn from 'clsx';
import { CodeBlock } from '@/ui/code-block';
import { Markdown } from '@/ui/markdown';
import { Spinner } from '@/ui/spinner';
import { act, setField } from '../../engine/running';
import type { App, Box, Field } from '../../engine/running';
import type { RepoKey } from '../../engine/types';

/* Gradio's own default theme: zinc greys, orange for the main button, labels in a tinted corner of their block. */
const block =
  'relative min-w-0 rounded-lg border border-[#e4e4e7] bg-white p-3 dark:border-[#3f3f46] dark:bg-[#27272a]';
const field =
  'w-full min-w-0 rounded-lg border border-[#e4e4e7] bg-white px-3 py-2 text-base outline-none focus:border-[#fdba74] focus:ring-2 focus:ring-[#ffedd5] dark:border-[#3f3f46] dark:bg-[#18181b] dark:focus:ring-[#7c2d12]';
const caption = 'mb-2 block text-sm text-[#52525b] dark:text-[#d4d4d8]';

interface Tools {
  space: RepoKey;
  app: App;
}

function TextField({ one, space, app }: Tools & { one: Field }): React.JSX.Element {
  const lines = Number(one.lines ?? 1);
  const listens = app.page?.listeners ?? [];
  const typed = listens.some(({ source }) => source === one.id);
  const written = listens.some(({ outputs }) => outputs.includes(one.id)) && !typed;
  const given = listens.some(({ inputs }) => inputs.includes(one.id));
  const readOnly = one.interactive === false || (one.interactive !== true && written && !given);
  const area = useRef<HTMLTextAreaElement>(null);
  const value = String(one.value ?? '');
  // Grows with its text, as the real one does.
  useEffect(() => {
    const node = area.current;
    if (!node) return;
    node.style.height = 'auto';
    node.style.height = `${Math.min(node.scrollHeight + 2, Math.max(lines, Number(one.max_lines ?? 20)) * 24 + 18)}px`;
  }, [value, lines, one.max_lines]);
  return (
    <textarea
      ref={area}
      id={`gradio-${one.id}`}
      aria-label={one.label ?? String(one.placeholder ?? 'Textbox')}
      rows={lines}
      readOnly={readOnly}
      value={value}
      placeholder={String(one.placeholder ?? '')}
      className={cn(field, 'resize-none')}
      onChange={(event) => {
        setField(space, one.id, event.target.value);
        act(space, one.id, 'input');
        act(space, one.id, 'change');
      }}
      onKeyDown={(event) => {
        if (event.key !== 'Enter' || event.nativeEvent.isComposing || event.shiftKey !== lines > 1) return;
        event.preventDefault();
        act(space, one.id, 'submit');
      }}
    />
  );
}

function Chat({ one, busy }: { one: Field; busy: boolean }): React.JSX.Element {
  const said = (one.value ?? []) as { role: string; content: string }[];
  const box = useRef<HTMLDivElement>(null);
  const last = said.at(-1)?.content;
  // New browsers return a promise here, which React would take for a clean-up.
  useEffect(() => void box.current?.scrollTo({ top: box.current.scrollHeight }), [last, busy]);
  return (
    <div
      ref={box}
      role='log'
      aria-label={one.label ?? 'Chatbot'}
      className='flex h-88 flex-col gap-3 overflow-y-auto p-1 pt-7'
    >
      {!said.length && !busy && (
        <p className='m-auto max-w-xs text-center text-sm text-[#a1a1aa]'>{String(one.placeholder ?? '')}</p>
      )}
      {said.map(({ role, content }, i) => (
        <div
          key={i}
          className={cn(
            'max-w-[88%] rounded-xl px-3 py-2 text-base break-words',
            role === 'user'
              ? 'self-end rounded-br-none border border-[#fed7aa] bg-[#fff7ed] dark:border-[#7c2d12] dark:bg-[#431407]'
              : 'self-start rounded-bl-none border border-[#e4e4e7] bg-[#fafafa] dark:border-[#3f3f46] dark:bg-[#18181b]'
          )}
        >
          {role === 'user' ? <p className='whitespace-pre-wrap'>{content}</p> : <Markdown text={content} />}
        </div>
      ))}
      {busy && said.at(-1)?.role === 'user' && (
        <p className='self-start rounded-xl rounded-bl-none border border-[#e4e4e7] bg-[#fafafa] px-3 py-2 text-[#a1a1aa] dark:border-[#3f3f46] dark:bg-[#18181b]'>
          <span className='animate-pulse'>. . .</span>
        </p>
      )}
    </div>
  );
}

function Control({ one, space, app }: Tools & { one: Field }): React.JSX.Element | null {
  const change = (value: string | number | boolean | null): void => {
    setField(space, one.id, value);
    act(space, one.id, 'input');
    act(space, one.id, 'change');
  };
  const busy = app.busy.includes(one.id);
  switch (one.kind) {
    case 'state':
      return null;
    case 'button':
      return (
        <button
          type='button'
          disabled={one.interactive === false}
          className={cn(
            'min-w-24 flex-1 cursor-pointer rounded-lg px-4 py-2.5 font-semibold transition-colors disabled:cursor-default disabled:opacity-50',
            one.variant === 'primary'
              ? 'bg-[#f97316] text-white hover:bg-[#ea580c]'
              : one.variant === 'stop'
                ? 'bg-[#ef4444] text-white hover:bg-[#dc2626]'
                : 'bg-[#e4e4e7] text-[#18181b] hover:bg-[#d4d4d8] dark:bg-[#52525b] dark:text-white'
          )}
          onClick={() => act(space, one.id, 'click')}
        >
          {String(one.value ?? 'Run')}
        </button>
      );
    case 'markdown':
      return <Markdown text={String(one.value ?? '')} />;
    case 'textbox': {
      // The field below a chat sends with a button on its right side.
      const sends = app.page?.listeners.some(
        ({ source, trigger }) => source === one.id && trigger === 'submit'
      );
      const plain = one.show_label === false || !one.label;
      const input = <TextField one={one} space={space} app={app} />;
      return plain ? (
        <div className={cn(block, 'flex items-end gap-2 p-2')}>
          {input}
          {sends && (
            <button
              type='button'
              aria-label='Submit'
              disabled={app.busy.length > 0 || !String(one.value ?? '').trim()}
              className='size-10 shrink-0 cursor-pointer rounded-lg bg-[#f97316] text-lg text-white disabled:cursor-default disabled:opacity-40'
              onClick={() => act(space, one.id, 'submit')}
            >
              ↑
            </button>
          )}
        </div>
      ) : (
        <div className={cn(block, busy && 'border-[#fdba74]')}>
          <label className={caption} htmlFor={`gradio-${one.id}`}>
            {one.label}
          </label>
          {input}
          {busy && <Spinner size={18} label='Computing' className='absolute top-3 right-3 text-[#f97316]' />}
        </div>
      );
    }
    case 'chatbot':
      return (
        <div className={cn(block, busy && 'border-[#fdba74]')}>
          <span className='absolute top-0 left-0 z-1 rounded-tl-lg rounded-br-lg border-r border-b border-[#e4e4e7] bg-white px-2 py-0.5 text-xs text-[#71717a] dark:border-[#3f3f46] dark:bg-[#27272a]'>
            {one.label}
          </span>
          <Chat one={one} busy={busy} />
        </div>
      );
    case 'number':
    case 'slider': {
      const range = {
        min: Number(one.minimum ?? 0),
        max: Number(one.maximum ?? 100),
        step: Number(one.step ?? 1)
      };
      const number = (
        <input
          type='number'
          inputMode='decimal'
          aria-label={one.label ?? 'Number'}
          value={one.value === null ? '' : String(one.value)}
          {...(one.kind === 'slider' && range)}
          className={cn(field, one.kind === 'slider' && 'ml-3 w-20! shrink-0 px-2! py-1! text-sm')}
          onChange={(event) => change(event.target.value === '' ? null : Number(event.target.value))}
        />
      );
      return (
        <div className={block}>
          {one.kind === 'number' ? (
            <>
              <span className={caption}>{one.label}</span>
              {number}
            </>
          ) : (
            <>
              <span className='mb-2 flex items-center justify-between text-sm text-[#52525b] dark:text-[#d4d4d8]'>
                {one.label}
                {number}
              </span>
              <input
                type='range'
                aria-label={one.label ?? 'Slider'}
                {...range}
                value={Number(one.value ?? range.min)}
                className='w-full accent-[#f97316]'
                onChange={(event) => change(Number(event.target.value))}
              />
            </>
          )}
        </div>
      );
    }
    case 'checkbox':
      return (
        <label className={cn(block, 'flex cursor-pointer items-center gap-2')}>
          <input
            type='checkbox'
            checked={one.value === true}
            className='size-4 accent-[#f97316]'
            onChange={(event) => change(event.target.checked)}
          />
          {one.label}
        </label>
      );
    case 'dropdown':
    case 'radio': {
      const choices = (one.choices ?? []) as string[];
      return (
        <div className={block}>
          <span className={caption}>{one.label}</span>
          {one.kind === 'dropdown' ? (
            <select
              aria-label={one.label ?? 'Dropdown'}
              value={String(one.value ?? '')}
              className={field}
              onChange={(event) => change(event.target.value)}
            >
              {choices.map((name) => (
                <option key={name}>{name}</option>
              ))}
            </select>
          ) : (
            <span className='flex flex-wrap gap-2'>
              {choices.map((name) => (
                <label key={name} className={cn(field, 'flex w-auto! cursor-pointer items-center gap-2')}>
                  <input
                    type='radio'
                    name={`gradio-${one.id}`}
                    checked={one.value === name}
                    className='accent-[#f97316]'
                    onChange={() => change(name)}
                  />
                  {name}
                </label>
              ))}
            </span>
          )}
        </div>
      );
    }
    case 'label': {
      const scores = one.value && typeof one.value === 'object' ? Object.entries(one.value) : null;
      return (
        <div className={block}>
          <span className={caption}>{one.label}</span>
          {scores ? (
            scores
              .sort((a, b) => Number(b[1]) - Number(a[1]))
              .slice(0, Number(one.num_top_classes ?? 10))
              .map(([name, share]) => (
                <p key={name} className='mb-1.5 text-sm'>
                  <span className='flex justify-between'>
                    <span>{name}</span>
                    <span>{Math.round(Number(share) * 100)}%</span>
                  </span>
                  <span
                    className='block h-1.5 rounded-full bg-[#fdba74]'
                    style={{ width: `${Number(share) * 100}%` }}
                  />
                </p>
              ))
          ) : (
            <p className='py-4 text-center text-2xl font-bold'>{String(one.value ?? '')}</p>
          )}
        </div>
      );
    }
    default:
      return (
        <div className={block}>
          <span className={caption}>{one.label}</span>
          <CodeBlock code={JSON.stringify(one.value, null, 2)} language='json' className='text-sm' />
        </div>
      );
  }
}

function Layout({ box, ...tools }: Tools & { box: Box }): React.JSX.Element {
  const [tab, setTab] = useState(0);
  const children = box.children.map((child, i) => {
    if (!('id' in child)) return <Layout key={`box${i}`} box={child} {...tools} />;
    const one = tools.app.page?.components.find(({ id }) => id === child.id);
    return one?.visible ? <Control key={child.id} one={one} {...tools} /> : null;
  });
  if (box.kind === 'accordion')
    return (
      <details className={block}>
        <summary className='cursor-pointer'>{box.label ?? 'More'}</summary>
        <div className='mt-3 grid gap-3'>{children}</div>
      </details>
    );
  if (box.kind === 'tabs')
    return (
      <div>
        <div role='tablist' className='mb-3 flex gap-4 border-b border-[#e4e4e7] dark:border-[#3f3f46]'>
          {box.children.map((child, i) => (
            <button
              key={i}
              type='button'
              role='tab'
              aria-selected={i === tab}
              className={cn(
                '-mb-px cursor-pointer border-b-2 py-2',
                i === tab ? 'border-[#f97316] text-[#f97316]' : 'border-transparent'
              )}
              onClick={() => setTab(i)}
            >
              {('label' in child && child.label) || `Tab ${i + 1}`}
            </button>
          ))}
        </div>
        {children[tab]}
      </div>
    );
  return (
    <div
      className={cn(
        'flex flex-1 gap-4',
        // The widths at which Gradio wraps: 320 for a column, 160 for anything else in a row.
        box.kind === 'row'
          ? 'min-w-0 flex-wrap *:min-w-[min(100%,10rem)]'
          : 'min-w-[min(100%,20rem)]! flex-col'
      )}
    >
      {children}
    </div>
  );
}

export function GradioPage({ space, app }: Tools): React.JSX.Element | null {
  const { page } = app;
  if (!page) return null;
  return (
    <div className='flex flex-1 flex-col bg-white px-4 py-5 text-[#27272a] dark:bg-[#18181b] dark:text-[#f4f4f5]'>
      <div className='mx-auto flex w-full max-w-5xl flex-1 flex-col gap-4'>
        {page.heading && <h1 className='text-center text-2xl font-bold'>{page.heading}</h1>}
        {page.description && <Markdown text={page.description} />}
        <Layout box={page.layout} space={space} app={app} />
        {app.error && (
          <p role='alert' className='rounded-lg border border-red-300 bg-red-50 p-3 text-sm text-red-800'>
            <b>Error</b> {app.error}
          </p>
        )}
        {page.examples.length > 0 && (
          <div>
            <p className='mb-2 text-sm text-[#71717a]'>Examples</p>
            <div className='flex flex-wrap gap-2'>
              {page.examples.map((one, i) => (
                <button
                  key={i}
                  type='button'
                  className='max-w-full cursor-pointer truncate rounded-lg border border-[#e4e4e7] px-3 py-1.5 text-sm hover:border-[#fdba74] dark:border-[#3f3f46]'
                  onClick={() => {
                    one.inputs.forEach((id, at) => setField(space, id, one.values[at] ?? null));
                    if (one.submit) act(space, one.inputs[0], 'submit');
                  }}
                >
                  {one.values.map(String).join(' | ')}
                </button>
              ))}
            </div>
          </div>
        )}
        <p className='mt-auto pt-6 text-center text-sm text-[#a1a1aa]'>Built with Gradio</p>
      </div>
    </div>
  );
}
