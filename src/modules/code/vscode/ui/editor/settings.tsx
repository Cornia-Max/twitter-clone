import { useState } from 'react';
import cn from 'clsx';
import { endPro, isPro, left } from '../../engine/copilot';
import { code, DEFAULTS } from '../../engine/state';
import { Button, Field } from '../kit';
import { Icon } from '../icon';
import { LOOKS } from '../theme';
import { useNow } from '@/kernel/clock';
import type { Settings } from '../../engine/types';

type Row = {
  id: keyof Settings;
  section: string;
  path: string;
  name: string;
  about: string;
} & (
  | { kind: 'switch' }
  | { kind: 'number'; min: number; max: number }
  | { kind: 'choice'; choices: [string | number, string][] }
);

const ROWS: Row[] = [
  {
    id: 'autoSave',
    section: 'Commonly Used',
    path: 'Files',
    name: 'Auto Save',
    about: 'Controls when editors with unsaved changes are saved by themselves.',
    kind: 'choice',
    choices: [
      ['off', 'off'],
      ['afterDelay', 'afterDelay'],
      ['onFocusChange', 'onFocusChange']
    ]
  },
  {
    id: 'fontSize',
    section: 'Commonly Used',
    path: 'Editor',
    name: 'Font Size',
    about: 'Controls the font size in pixels.',
    kind: 'number',
    min: 8,
    max: 28
  },
  {
    id: 'theme',
    section: 'Commonly Used',
    path: 'Workbench',
    name: 'Color Theme',
    about: 'Specifies the colors of the whole window.',
    kind: 'choice',
    choices: [
      ['auto', 'Same as the device'],
      ...Object.entries(LOOKS).map(([id, { name }]): [string, string] => [id, name])
    ]
  },
  {
    id: 'tabSize',
    section: 'Text Editor',
    path: 'Editor',
    name: 'Tab Size',
    about:
      'The number of spaces a tab is equal to. New files and tabs use it; an open file keeps its own until it is opened again.',
    kind: 'choice',
    choices: [
      [2, '2'],
      [4, '4'],
      [8, '8']
    ]
  },
  {
    id: 'wordWrap',
    section: 'Text Editor',
    path: 'Editor',
    name: 'Word Wrap',
    about: 'Lines that are too long go on in the next one.',
    kind: 'switch'
  },
  {
    id: 'lineNumbers',
    section: 'Text Editor',
    path: 'Editor',
    name: 'Line Numbers',
    about: 'Shows line numbers at the left.',
    kind: 'switch'
  },
  {
    id: 'minimap',
    section: 'Text Editor',
    path: 'Editor › Minimap',
    name: 'Enabled',
    about: 'Shows the whole file as a small map at the right. Hidden on narrow windows.',
    kind: 'switch'
  },
  {
    id: 'inlineSuggest',
    section: 'Text Editor',
    path: 'Editor › Inline Suggest',
    name: 'Enabled',
    about:
      'Copilot suggests code in grey while you type. Every suggestion is a request to Claude with your key.',
    kind: 'switch'
  },
  {
    id: 'trimOnSave',
    section: 'Files',
    path: 'Files',
    name: 'Trim Trailing Whitespace',
    about: 'Removes spaces at the ends of lines and extra blank lines at the end when a file is saved.',
    kind: 'switch'
  },
  {
    id: 'confirmDelete',
    section: 'Files',
    path: 'Explorer',
    name: 'Confirm Delete',
    about: 'Asks before a file is deleted in the explorer.',
    kind: 'switch'
  },
  {
    id: 'welcome',
    section: 'Workbench',
    path: 'Workbench',
    name: 'Startup Editor',
    about: 'Shows the welcome page in a window without a folder.',
    kind: 'switch'
  },
  {
    id: 'terminalFontSize',
    section: 'Terminal',
    path: 'Terminal › Integrated',
    name: 'Font Size',
    about: 'Controls the font size of the terminal.',
    kind: 'number',
    min: 8,
    max: 24
  },
  {
    id: 'confirmSync',
    section: 'Extensions',
    path: 'Git',
    name: 'Confirm Sync',
    about: 'Asks before commits are pulled and pushed together.',
    kind: 'switch'
  }
];

export function SettingsEditor(): React.JSX.Element {
  const [text, setText] = useState('');
  const { saved, copilot } = code.use((s) => ({ saved: s.settings, copilot: s.copilot }));
  const now = useNow(60_000);
  const settings = { ...DEFAULTS, ...saved };
  const set = (id: keyof Settings, value: unknown): void =>
    code.set((s) => void (s.settings = { ...DEFAULTS, ...s.settings, [id]: value }));
  const words = text.toLowerCase().split(/\s+/).filter(Boolean);
  const rows = ROWS.filter((row) =>
    words.every((word) => `${row.path} ${row.name} ${row.about} ${row.section}`.toLowerCase().includes(word))
  );
  /** The Copilot plan is no setting, but is looked for here. */
  const plan = words.every((word) => 'github copilot pro plan subscription cancel'.includes(word));
  const found = rows.length + (words.length && plan ? 1 : 0);
  const sections = [...new Set(rows.map(({ section }) => section))];
  const changed = (Object.keys(DEFAULTS) as (keyof Settings)[]).filter(
    (id) => settings[id] !== DEFAULTS[id]
  ).length;
  const control =
    'min-h-[26px] rounded border border-(--v-input-line) bg-(--v-input) px-2 text-[13px] pointer-coarse:min-h-9';
  return (
    <div className='thin-scrollbar h-full overflow-y-auto [container-type:inline-size]'>
      <div className='mx-auto max-w-3xl px-5 py-4'>
        <Field value={text} onChange={setText} placeholder='Search settings' aria-label='Search settings' />
        <div className='mt-2 flex items-center justify-between text-xs text-(--v-dim)'>
          <span>
            {text ? `${found} ${found === 1 ? 'Setting' : 'Settings'} Found` : `${changed} changed`}
          </span>
          {changed > 0 && (
            <button
              type='button'
              className='text-(--v-link) hover:underline'
              onClick={() => code.set((s) => void (s.settings = { ...DEFAULTS }))}
            >
              Reset all
            </button>
          )}
        </div>
        {!found && <p className='py-10 text-center text-[13px]'>No Settings Found</p>}
        {sections.map((section) => (
          <section key={section} className='mt-5'>
            <h2 className='mb-1 text-[22px] font-semibold'>{section}</h2>
            {rows
              .filter((row) => row.section === section)
              .map((row) => {
                const value = settings[row.id];
                return (
                  <div
                    key={row.id}
                    className={cn(
                      'border-l-2 py-2.5 pl-3',
                      value === DEFAULTS[row.id] ? 'border-transparent' : 'border-(--v-accent)'
                    )}
                  >
                    <p className='text-[13px] font-semibold'>
                      <span className='text-(--v-dim)'>{row.path}: </span>
                      {row.name}
                    </p>
                    {row.kind === 'switch' ? (
                      <label className='mt-1 flex min-h-6 items-start gap-2 text-[13px]'>
                        <input
                          type='checkbox'
                          checked={!!value}
                          onChange={() => set(row.id, !value)}
                          className='mt-0.5 size-[18px] shrink-0 accent-(--v-accent)'
                        />
                        <span>{row.about}</span>
                      </label>
                    ) : (
                      <>
                        <p className='mt-0.5 mb-1.5 text-[13px]'>{row.about}</p>
                        {row.kind === 'number' ? (
                          <input
                            type='number'
                            aria-label={`${row.path}: ${row.name}`}
                            min={row.min}
                            max={row.max}
                            defaultValue={Number(value)}
                            key={String(value)}
                            onBlur={({ target }) => {
                              const next = Math.round(Number(target.value));
                              if (next >= row.min && next <= row.max) set(row.id, next);
                              else target.value = String(value);
                            }}
                            onKeyDown={(event) => event.key === 'Enter' && event.currentTarget.blur()}
                            className={cn(control, 'w-24')}
                          />
                        ) : (
                          <select
                            aria-label={`${row.path}: ${row.name}`}
                            value={String(value)}
                            onChange={({ target }) =>
                              set(row.id, row.choices.find(([one]) => String(one) === target.value)?.[0])
                            }
                            className={cn(control, 'w-64 max-w-full')}
                          >
                            {row.choices.map(([one, label]) => (
                              <option key={one} value={one} className='bg-(--v-widget)'>
                                {label}
                              </option>
                            ))}
                          </select>
                        )}
                      </>
                    )}
                  </div>
                );
              })}
          </section>
        ))}
        {plan && (
          <section className='mt-5 pb-8'>
            <h2 className='mb-2 text-[22px] font-semibold'>GitHub Copilot</h2>
            <div className='flex flex-wrap items-center gap-3 rounded-md bg-(--v-card) p-3 text-[13px]'>
              <Icon name='copilot' size={22} />
              <p className='min-w-48 flex-1'>
                <b>{isPro(copilot, now) ? 'Copilot Pro' : copilot.on ? 'Copilot Free' : 'Copilot is off'}</b>
                <span className='block text-xs text-(--v-dim)'>
                  {isPro(copilot, now)
                    ? copilot.proId
                      ? `Renews on ${new Date(copilot.proUntil ?? 0).toLocaleDateString('en-US', { month: 'long', day: 'numeric' })}. No limits.`
                      : `Canceled. Yours until ${new Date(copilot.proUntil ?? 0).toLocaleDateString('en-US', { month: 'long', day: 'numeric' })}.`
                    : `${left(copilot, 'chats')} chat messages and ${left(copilot, 'completions')?.toLocaleString('en-US')} suggestions left this month.`}
                </span>
              </p>
              {isPro(copilot, now) && copilot.proId && (
                <Button quiet onClick={endPro}>
                  Cancel plan
                </Button>
              )}
              <Button
                quiet={copilot.on}
                onClick={() =>
                  code.set((s) => (copilot.on ? void (s.copilot.on = false) : void (s.chatOpen = true)))
                }
              >
                {copilot.on ? 'Turn off' : 'Set up'}
              </Button>
            </div>
          </section>
        )}
      </div>
    </div>
  );
}
