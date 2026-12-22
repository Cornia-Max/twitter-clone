import cn from 'clsx';
import { fullDate } from '@/ui/format';
import { activeSubscription, cancelPlan } from '../../engine/billing';
import { PLANS } from '../../engine/plans';
import { unitsLeft } from '../../engine/runtimes';
import { colab } from '../../engine/store';
import { useNotebook, useView } from '../context';
import { Check, FIELD, FOCUS, Note, Pill } from '../parts';
import { Frame } from './frame';
import type { ColabSettings } from '../../engine/store';

const TABS = [
  ['site', 'Site'],
  ['editor', 'Editor'],
  ['subscription', 'Subscription'],
  ['misc', 'Miscellaneous']
] as const;

export function SettingsDialog(): React.JSX.Element {
  const { view, navigate } = useNotebook();
  const tab = useView((s) => s.dialogTab);
  const settings = colab.use((s) => s.settings);
  const tier = colab.use((s) => s.ledger.tier);
  const set = (patch: Partial<ColabSettings>): void =>
    colab.set((s) => void Object.assign(s.settings, patch));
  const close = (): void => view.set({ dialog: null });
  const subscription = activeSubscription();
  const label = 'mt-4 mb-1 block text-sm first:mt-0';
  return (
    <Frame title='Settings' className='h-[560px] w-[700px]' buttons={<Pill onClick={close}>Close</Pill>}>
      <div className='flex flex-col gap-4 @2xl:flex-row @2xl:gap-8'>
        <div
          role='tablist'
          aria-label='Settings'
          className='flex [scrollbar-width:none] gap-1 overflow-x-auto @2xl:w-44 @2xl:shrink-0 @2xl:flex-col'
        >
          {TABS.map(([id, name]) => (
            <button
              key={id}
              type='button'
              role='tab'
              aria-selected={tab === id}
              onClick={() => view.set({ dialogTab: id })}
              className={cn(
                'h-10 shrink-0 rounded-full px-4 text-left text-sm font-medium',
                tab === id ? 'bg-(--c-rail) text-(--c-on-rail)' : 'hover:bg-(--c-hover)',
                FOCUS
              )}
            >
              {name}
            </button>
          ))}
        </div>
        <div className='min-w-0 flex-1'>
          {tab === 'site' && (
            <>
              <label className={label} htmlFor='colab-theme'>
                Theme
              </label>
              <select
                id='colab-theme'
                value={settings.theme}
                onChange={(event) => set({ theme: event.target.value as ColabSettings['theme'] })}
                className={cn(FIELD, 'max-w-60')}
              >
                <option value='adaptive'>adaptive</option>
                <option value='light'>light</option>
                <option value='dark'>dark</option>
              </select>
              <Note className='mt-2 text-xs'>adaptive follows the theme of the phone.</Note>
            </>
          )}
          {tab === 'editor' && (
            <>
              <label className={label} htmlFor='colab-size'>
                Font size (px)
              </label>
              <select
                id='colab-size'
                value={settings.fontSize}
                onChange={(event) => set({ fontSize: Number(event.target.value) })}
                className={cn(FIELD, 'max-w-40')}
              >
                {[8, 10, 11, 12, 13, 14, 16, 18, 20, 24].map((size) => (
                  <option key={size}>{size}</option>
                ))}
              </select>
              <label className={label} htmlFor='colab-indent'>
                Indentation width in spaces
              </label>
              <select
                id='colab-indent'
                value={settings.indent}
                onChange={(event) => set({ indent: Number(event.target.value) as 2 | 4 })}
                className={cn(FIELD, 'max-w-40')}
              >
                <option>2</option>
                <option>4</option>
              </select>
              <Note className='mt-1 text-xs'>For cells opened from now on.</Note>
              <div className='mt-3'>
                <Check checked={settings.autoComplete} onChange={(autoComplete) => set({ autoComplete })}>
                  Automatically trigger code completions
                </Check>
                <Check checked={settings.lineNumbers} onChange={(lineNumbers) => set({ lineNumbers })}>
                  Show line numbers
                </Check>
              </div>
            </>
          )}
          {tab === 'subscription' && (
            <>
              <h3 className='text-base font-medium'>
                {tier === 'free' ? 'Get more done with Colab' : PLANS[tier].name}
              </h3>
              <Note className='mt-2'>
                {tier === 'free'
                  ? 'Compute units give you faster GPUs, more memory and longer sessions.'
                  : subscription?.status === 'canceled'
                    ? `Cancelled. It runs until ${fullDate(subscription.nextAt)}.`
                    : subscription
                      ? `Renews on ${fullDate(subscription.nextAt)}.${subscription.status === 'past_due' ? ' The last payment failed. We will try again.' : ''}`
                      : ''}
              </Note>
              <Note className='mt-2'>{unitsLeft().toFixed(2)} compute units available.</Note>
              <div className='mt-4 flex flex-wrap gap-2'>
                <Pill tone='tonal' onClick={() => navigate('/signup')}>
                  {tier === 'free' ? 'Learn more' : 'Change plan'}
                </Pill>
                {subscription && subscription.status !== 'canceled' && (
                  <Pill tone='outline' onClick={cancelPlan}>
                    Cancel subscription
                  </Pill>
                )}
              </div>
            </>
          )}
          {tab === 'misc' && (
            <>
              <Check checked={settings.corgi} onChange={(corgi) => set({ corgi })}>
                Corgi mode
              </Check>
              <Check checked={settings.kitty} onChange={(kitty) => set({ kitty })}>
                Kitty mode
              </Check>
              <Note className='text-xs'>They walk along the top of the notebook.</Note>
            </>
          )}
        </div>
      </div>
    </Frame>
  );
}
