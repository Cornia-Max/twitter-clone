import { useEffect, useRef, useState } from 'react';
import cn from 'clsx';
import { toast } from '@/os/api';
import { useLongPress, useSwipe } from '@/ui/gestures';
import { ContextMenu } from '@/ui/menu';
import { CalcError, format, hasMore } from '../../engine/calculator/number';
import { erase, evaluate, fromKeyboard, grouped, press, preview } from '../../engine/calculator/parser';
import { calculator, exactly, remember } from '../../engine/calculator/state';
import { addDays, dayAt, dayText, deviceZone } from '../../engine/time';
import { clock } from '@/kernel/clock';
import { choose, confirmThat, copy, Icon, IconBtn, MENU_LOOK, More, TAP } from '../kit';
import { Root } from '../root';
import type { Num } from '../../engine/calculator/number';
import type { SurfaceProps } from '@/contracts/module';

const PALETTE =
  '[--page:#F7F6FF]! [--past:#E9E7FF]! [--digit:#E3E1FB]! [--op:#C5C2FA]! [--ac:#889AFF]! [--equals:#FFAEE6]! [--result:#A1258A]! [--text:#17143F]! [--sub:#5F5C88]! [--surface:#F7F6FF]! [--high:#E9E7FF]! [--primary:#4B47C6]! [--on-op:#1D1A5E]! ' +
  'dark:[--page:#0A082F]! dark:[--past:#151342]! dark:[--digit:#231E58]! dark:[--op:#3E37A1]! dark:[--result:#FFAEE6]! dark:[--text:#E9E6FF]! dark:[--sub:#8784B4]! dark:[--surface:#151342]! dark:[--high:#231E58]! dark:[--primary:#B9BEFF]! dark:[--on-op:#DCD9FF]!';

const WORDS = {
  zero: "Can't divide by 0",
  real: 'Keep it real',
  format: 'Format error',
  large: 'Value too large'
};
const ROOM = 12;
const problemOf = (error: unknown): string => WORDS[error instanceof CalcError ? error.problem : 'format'];

const BASIC = [
  'AC',
  '()',
  '%',
  '÷',
  '7',
  '8',
  '9',
  '×',
  '4',
  '5',
  '6',
  '−',
  '1',
  '2',
  '3',
  '+',
  '0',
  '.',
  '⌫',
  '='
];
const SPOKEN: Record<string, string> = {
  AC: 'Clear',
  '()': 'Parentheses',
  '%': 'Percent',
  '÷': 'Divide',
  '×': 'Multiply',
  '−': 'Minus',
  '+': 'Plus',
  '.': 'Point',
  '⌫': 'Delete',
  '=': 'Equals',
  '√': 'Square root',
  π: 'Pi',
  '^': 'Power',
  '!': 'Factorial'
};

export default function Calculator({ path }: SurfaceProps): React.JSX.Element {
  const { text, at, angle, history, expanded, memory, theme } = calculator.use();
  const [open, setOpen] = useState(path.startsWith('/history'));
  const [inverse, setInverse] = useState(false);
  const [problem, setProblem] = useState<string | null>(null);
  /** The text is a result: the next digit starts anew. */
  const [done, setDone] = useState(false);
  const root = useRef<HTMLDivElement>(null);
  useEffect(() => void root.current?.focus(), []);

  let result: Num | null = null;
  try {
    result = done || !text ? null : preview(exactly(text), angle);
  } catch {
    result = null;
  }

  const show = (next: { text: string; at: number }): void => {
    setProblem(null);
    setDone(false);
    calculator.set((s) => void Object.assign(s, next));
  };
  const insert = (key: string): void => {
    const fresh = done && !/^[÷×−+^!%]/.test(key);
    show(fresh ? press('', key, 0) : press(text, key, at));
  };
  const solve = (): void => {
    if (!text || done) return;
    const exact = exactly(text);
    try {
      const value = evaluate(exact, angle);
      const shown = format(value, ROOM);
      remember(text, shown);
      calculator.set(
        (s) => void Object.assign(s, { text: shown, at: shown.length, carry: { shown, exact } })
      );
      setProblem(null);
      setDone(true);
    } catch (error) {
      setProblem(problemOf(error));
    }
  };
  const tap = (key: string): void => {
    if (key === 'AC') show({ text: '', at: 0 });
    else if (key === '⌫') show(done ? { text: '', at: 0 } : erase(text, at));
    else if (key === '=') solve();
    else if (key === 'Deg' || key === 'Rad') {
      // The kept value was worked out in the other unit.
      calculator.set((s) => void Object.assign(s, { angle: angle === 'deg' ? 'rad' : 'deg', carry: null }));
      setProblem(null);
    } else if (key === 'Inv') setInverse(!inverse);
    else if (/^(sin|cos|tan)/.test(key) || key === 'ln' || key === 'log') insert(`${key}(`);
    else if (key === 'eˣ') insert('e^');
    else if (key === '10ˣ') insert('10^');
    else if (key === 'x²') insert('^2');
    else insert(key);
  };
  const type = (key: string): void => tap(key === '*' ? '×' : key === '/' ? '÷' : key === '-' ? '−' : key);

  const functions = [
    inverse ? 'x²' : '√',
    'π',
    '^',
    '!',
    angle === 'deg' ? 'Deg' : 'Rad',
    ...(inverse ? ['sin⁻¹', 'cos⁻¹', 'tan⁻¹'] : ['sin', 'cos', 'tan']),
    'Inv',
    'e',
    inverse ? 'eˣ' : 'ln',
    inverse ? '10ˣ' : 'log'
  ];

  const swipe = useSwipe({ onUp: () => setOpen(false), onDown: () => setOpen(true) });
  const past = (
    <History
      onExpression={(old) => {
        show({ text: old, at: old.length });
        setOpen(false);
      }}
      onResult={(value) => insert(value.startsWith('−') && text ? `(${value})` : value)}
    />
  );
  const tall = open
    ? expanded
      ? 'h-[clamp(30px,4.4cqh,44px)]'
      : 'h-[clamp(40px,7.6cqh,70px)]'
    : expanded
      ? 'h-[clamp(34px,6.3cqh,56px)]'
      : 'h-[clamp(44px,10.6cqh,97px)]';
  const key = (name: string): React.JSX.Element => (
    <button
      key={name}
      type='button'
      aria-label={SPOKEN[name] ?? name}
      aria-pressed={name === 'Inv' ? inverse : undefined}
      onClick={() => tap(name)}
      className={cn(
        'flex w-full items-center justify-center rounded-full transition-[border-radius,background-color] duration-150 active:rounded-[1.6rem]',
        tall,
        '@min-[44rem]:h-full!',
        /^\d$|^\.$|⌫/.test(name)
          ? 'bg-(--digit)'
          : name === 'AC'
            ? 'bg-(--ac) text-[#14114A]'
            : name === '='
              ? 'bg-(--equals) text-[#5B1149]'
              : name === 'Inv' && inverse
                ? 'bg-(--ac) text-[#14114A]'
                : 'bg-(--op) text-(--on-op)',
        BASIC.includes(name) ? (expanded ? 'text-xl' : 'text-[32px]') : 'text-lg',
        '@min-[44rem]:text-2xl',
        TAP
      )}
    >
      {name === '⌫' ? <Icon name='backspace' size={expanded ? 20 : 28} /> : name === '()' ? '( )' : name}
    </button>
  );

  return (
    <Root
      palette={PALETTE}
      className={cn('bg-(--page)', theme === 'dark' && 'dark', theme === 'light' && 'light')}
    >
      <div
        ref={root}
        tabIndex={-1}
        onClickCapture={(event) => {
          // Typing goes on after a click; Enter then means "equals", not the button clicked last.
          if (event.detail && root.current?.contains(event.target as Node)) root.current.focus();
        }}
        onKeyDown={(event) => {
          if (event.ctrlKey || event.metaKey) return;
          const { key: k } = event;
          if (/^[\d.+\-*/%^!()]$/.test(k)) type(k);
          else if (k === ',') type('.');
          else if (
            k === 'Enter' &&
            event.target instanceof HTMLButtonElement &&
            event.target.matches(':focus-visible')
          )
            return;
          else if (k === 'Enter' || k === '=') solve();
          else if (k === 'Backspace') tap('⌫');
          else if (k === 'Delete') tap('AC');
          else if (k === 'Escape' && open) setOpen(false);
          else if (k === 'ArrowLeft') calculator.set((s) => void (s.at = Math.max(0, s.at - 1)));
          else if (k === 'ArrowRight') calculator.set((s) => void (s.at = Math.min(s.text.length, s.at + 1)));
          else return;
          event.preventDefault();
          event.stopPropagation();
        }}
        onPaste={(event) => {
          const pasted = fromKeyboard(event.clipboardData.getData('text'));
          try {
            evaluate(pasted);
            show({ text: text.slice(0, at) + pasted + text.slice(at), at: at + pasted.length });
          } catch {
            toast('That is not something to calculate');
          }
        }}
        onCopy={(event) => {
          if (getSelection()?.toString()) return;
          event.clipboardData.setData('text', result ? format(result, ROOM) : text);
          event.preventDefault();
        }}
        className='flex h-full min-w-0 flex-1 flex-col outline-none'
      >
        <div
          className={cn(
            'flex h-14 shrink-0 items-center px-2 transition-colors',
            open && 'bg-(--past) @min-[60rem]:bg-transparent'
          )}
        >
          <IconBtn
            icon='history'
            label={open ? 'Close history' : 'History'}
            onClick={() => setOpen(!open)}
            pressed={open}
            size={40}
            className={cn('text-(--sub) @min-[60rem]:invisible', open && 'bg-(--op) text-(--on-op)!')}
          />
          <span className='flex-1' />
          <More
            className='text-(--sub)'
            items={[
              {
                label: 'Clear history',
                disabled: !history.length,
                onSelect: () =>
                  void confirmThat({
                    title: 'Clear history?',
                    text: 'All calculations and memory are deleted.',
                    yes: 'Clear'
                  }).then(
                    (yes) =>
                      yes && calculator.set((s) => void Object.assign(s, { history: [], memory: null }))
                  )
              },
              {
                label: 'Choose theme',
                onSelect: () =>
                  void choose({
                    title: 'Choose theme',
                    value: theme,
                    options: [
                      { label: 'Light', value: 'light' as const },
                      { label: 'Dark', value: 'dark' as const },
                      { label: 'System default', value: 'system' as const }
                    ]
                  }).then((next) => next && calculator.set((s) => void (s.theme = next)))
              }
            ]}
          />
        </div>
        <div className='flex min-h-0 flex-1'>
          <div className='flex min-h-0 min-w-0 flex-1 flex-col'>
            <div
              className={cn(
                'min-h-0 overflow-hidden bg-(--past) transition-[flex-grow] duration-300 @min-[60rem]:hidden',
                open ? 'grow-3 basis-0' : 'grow-0 basis-0'
              )}
            >
              {open && past}
            </div>
            <div
              {...swipe}
              className={cn(
                'relative flex shrink-0 grow basis-0 flex-col justify-end px-5 pb-1',
                open ? 'min-h-46' : 'min-h-34'
              )}
            >
              {open && (
                <button
                  type='button'
                  aria-label='Close history'
                  onClick={() => setOpen(false)}
                  className='absolute inset-x-0 top-0 pt-2 text-left outline-none @min-[60rem]:hidden'
                >
                  <span className='mx-auto block h-1 w-6 rounded-full bg-(--sub)' />
                  <span className='block px-5 text-xs text-(--text)'>Current expression</span>
                </button>
              )}
              <Expression
                text={text}
                at={at}
                still={done}
                onPlace={(place) => {
                  setDone(false);
                  calculator.set((s) => void (s.at = place));
                }}
              />
              <Result value={result} problem={problem} />
              <div className='flex h-12 items-center justify-between'>
                <IconBtn
                  icon={expanded ? 'unfold_less' : 'unfold_more'}
                  label={expanded ? 'Fewer functions' : 'More functions'}
                  size={40}
                  iconSize={20}
                  onClick={() => calculator.set((s) => void (s.expanded = !s.expanded))}
                  className='-ml-2 text-(--sub) @min-[44rem]:invisible'
                />
                {memory && (
                  <span className='flex items-center gap-1 rounded-full bg-(--digit) pl-1 text-sm'>
                    <button
                      type='button'
                      aria-label={`Insert ${memory} from memory`}
                      onClick={() => insert(memory.startsWith('−') && text ? `(${memory})` : memory)}
                      className={cn('h-8 rounded-full px-3', TAP)}
                    >
                      MR {grouped(memory)}
                    </button>
                    <IconBtn
                      icon='close'
                      label='Clear memory'
                      size={32}
                      iconSize={16}
                      onClick={() => calculator.set((s) => void (s.memory = null))}
                    />
                  </span>
                )}
              </div>
            </div>
            <div className='shrink-0 px-2 pb-4 @min-[44rem]:grid @min-[44rem]:h-[62cqh] @min-[44rem]:grid-cols-[3fr_4fr] @min-[44rem]:gap-3 @min-[44rem]:px-4'>
              <div
                className={cn(
                  'grid grid-cols-4 gap-1 overflow-hidden transition-[max-height] duration-200 @min-[44rem]:grid-cols-3 @min-[44rem]:grid-rows-4 @min-[44rem]:pb-0',
                  expanded ? 'max-h-60 pb-1' : 'max-h-0 @min-[44rem]:max-h-none'
                )}
              >
                {functions.map(key)}
              </div>
              <div className='grid grid-cols-4 gap-1 @min-[44rem]:grid-rows-5'>{BASIC.map(key)}</div>
            </div>
          </div>
          <aside className='hidden w-80 shrink-0 bg-(--past) @min-[60rem]:block'>{past}</aside>
        </div>
      </div>
    </Root>
  );
}

function Expression({
  text,
  at,
  still,
  onPlace
}: {
  text: string;
  at: number;
  /** Shows a result: there is no cursor. */
  still: boolean;
  onPlace: (at: number) => void;
}): React.JSX.Element {
  const shown = grouped(text);
  const cursor = useRef<HTMLSpanElement>(null);
  useEffect(() => void cursor.current?.scrollIntoView({ block: 'nearest', inline: 'nearest' }), [text, at]);
  const size = shown.length > 16 ? 'text-[38px]' : shown.length > 11 ? 'text-[48px]' : 'text-[62px]';
  // Position of every shown character in the text without separators.
  const places = [...shown].reduce<number[]>(
    (all, c) => [...all, (all.at(-1) ?? 0) + (c === ',' ? 0 : 1)],
    []
  );
  const caret = (
    <span
      key='caret'
      ref={cursor}
      aria-hidden
      className={cn('relative inline-block w-0 align-baseline', still && 'invisible')}
    >
      <span className='absolute -top-[0.82em] -left-px h-[1.05em] w-0.5 animate-[pulse_1s_steps(2)_infinite] bg-(--ac)' />
    </span>
  );
  return (
    <div
      role='textbox'
      aria-readonly
      aria-label='Expression'
      onClick={(event) => event.target === event.currentTarget && onPlace(text.length)}
      className='flex justify-end overflow-x-auto overflow-y-hidden [scrollbar-width:none]'
    >
      <span
        className={cn(
          'ml-auto block origin-right scale-x-86 cursor-text leading-20 whitespace-nowrap transition-[font-size] duration-100',
          size
        )}
      >
        {at === 0 && caret}
        {[...shown].map((c, i) => [
          <span
            key={i}
            onClick={(event) => {
              const box = event.currentTarget.getBoundingClientRect();
              onPlace(event.clientX < box.x + box.width / 2 ? (places[i - 1] ?? 0) : places[i]);
            }}
          >
            {c}
          </span>,
          places[i] === at && places[i + 1] !== at && caret
        ])}
      </span>
    </div>
  );
}

/** Tap a result that goes on to see more of its digits. */
function Result({ value, problem }: { value: Num | null; problem: string | null }): React.JSX.Element {
  const [long, setLong] = useState(false);
  const more = !!value && hasMore(value, ROOM);
  const text = value ? format(value, long && more ? 60 : ROOM) : '';
  return (
    <button
      type='button'
      aria-label={problem ?? (text ? `Result ${text}` : 'Result')}
      aria-live='polite'
      disabled={!text}
      onClick={() => (more ? setLong(!long) : void copy(text))}
      onContextMenu={(event) => {
        event.preventDefault();
        void copy(text);
      }}
      title={more ? (long ? 'Fewer digits' : 'More digits') : text ? 'Copy' : undefined}
      className={cn(
        'mt-1 min-h-11 w-full text-right break-all text-(--result) outline-none focus-visible:underline',
        long && more ? 'text-lg leading-6' : 'text-[34px] leading-11'
      )}
    >
      {problem ?? grouped(text)}
      {more && !long && !text.includes('E') && '…'}
    </button>
  );
}

function History({
  onExpression,
  onResult
}: {
  onExpression: (text: string) => void;
  onResult: (result: string) => void;
}): React.JSX.Element {
  const { history } = calculator.use();
  const end = useRef<HTMLDivElement>(null);
  useEffect(() => void end.current?.scrollIntoView({ block: 'end' }), [history.length]);
  const zone = deviceZone();
  const today = dayAt(clock.now(), zone);
  const dayOf = (at: number): string => {
    const day = dayAt(at, zone);
    return day === today
      ? 'Today'
      : day === addDays(today, -1)
        ? 'Yesterday'
        : dayText(day, { month: 'long', day: 'numeric', year: 'numeric' });
  };
  const list = [...history].reverse();
  if (!list.length) return <p className='grid h-full place-items-center text-sm text-(--sub)'>No history</p>;
  return (
    <div className='h-full overflow-y-auto px-5 pb-3'>
      {list.map((entry, i) => {
        const head = dayOf(entry.at);
        const first = !i || dayOf(list[i - 1].at) !== head;
        return (
          <div key={entry.id} className={cn('py-3 text-right', first && i && 'border-t border-(--digit)')}>
            {first && <p className='text-left text-xs text-(--sub)'>{head}</p>}
            <Value value={entry.text} look='text-lg leading-6 text-(--sub)' onUse={onExpression} />
            <Value value={entry.result} look='text-[26px] leading-8 opacity-80' onUse={onResult} memory />
          </div>
        );
      })}
      <div ref={end} />
    </div>
  );
}

function Value({
  value,
  look,
  onUse,
  memory
}: {
  value: string;
  look: string;
  onUse: (value: string) => void;
  /** Can be kept for later. */
  memory?: boolean;
}): React.JSX.Element {
  const [at, setAt] = useState<{ x: number; y: number } | null>(null);
  const hold = useLongPress(setAt);
  return (
    <>
      <button
        type='button'
        {...hold}
        onClick={() => onUse(value)}
        className={cn(
          'block w-full text-right break-all outline-none hover:opacity-100 focus-visible:underline',
          look
        )}
      >
        {grouped(value)}
      </button>
      <ContextMenu
        at={at}
        onClose={() => setAt(null)}
        {...MENU_LOOK}
        className={cn(MENU_LOOK.className, PALETTE)}
        items={[
          memory && {
            label: 'Store in memory (MS)',
            onSelect: () => calculator.set((s) => void (s.memory = value))
          },
          { label: 'Copy', onSelect: () => void copy(value) }
        ]}
      />
    </>
  );
}
