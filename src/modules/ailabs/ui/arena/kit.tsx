import cn from 'clsx';
import { Menu } from '@/ui/menu';
import { BrandLogo } from '@/ui/brand-logo';
import { GrokMark, OpenAiMark } from '../marks';
import { SimMark } from '@/ui/sim-mark';
import { os } from '@/os/api';
import { labEntry } from '../../engine/race/labs';
import css from './arena.module.css';
import type { ButtonHTMLAttributes, ReactNode } from 'react';
import type { LabModel } from '@/contracts/race';
import type { MenuEntry } from '@/ui/menu';

export const useSkin = (): string => {
  const dark = os.use((s) => s.theme === 'dark');
  return cn(css.root, dark && css.dark, dark ? 'dark' : 'light');
};
export const RING = 'outline-none focus-visible:ring-2 focus-visible:ring-(--link)/60';

export const Button = ({
  look = 'line',
  className,
  ...props
}: ButtonHTMLAttributes<HTMLButtonElement> & { look?: 'line' | 'full' | 'bare' }): React.JSX.Element => (
  <button
    type='button'
    {...props}
    className={cn(
      'inline-flex h-9 shrink-0 cursor-pointer items-center justify-center gap-2 rounded-lg px-3.5 text-[14px] font-medium disabled:cursor-default disabled:opacity-45',
      RING,
      look === 'line' && 'border border-(--line) bg-(--box) hover:bg-(--hover)',
      look === 'full' && 'bg-(--button) text-(--button-ink) hover:opacity-88',
      look === 'bare' && 'text-(--soft) hover:bg-(--hover) hover:text-(--ink)',
      className
    )}
  />
);

/** Black marks take the colour of the text, so that they can be seen on a dark page. */
export const LabLogo = ({ brand, size }: { brand: string; size: number }): React.JSX.Element =>
  brand === 'openai' ? (
    <OpenAiMark size={size} />
  ) : brand === 'grok' ? (
    <GrokMark size={size} />
  ) : (
    <BrandLogo brand={brand} size={size} mono={brand === 'anthropic'} />
  );

export function ArenaMenu({
  trigger,
  items,
  label,
  side
}: {
  trigger: ReactNode;
  items: MenuEntry[];
  label: string;
  side?: 'top' | 'bottom';
}): React.JSX.Element {
  const skin = useSkin();
  return (
    <Menu
      label={label}
      trigger={trigger}
      items={items}
      align='start'
      side={side}
      className={cn(
        skin,
        'thin-scrollbar max-h-96 min-w-64 overflow-y-auto rounded-xl border border-(--line) bg-(--box)! p-1.5 text-[14px] shadow-[0_10px_34px_rgb(0_0_0/0.16)]'
      )}
      itemClassName='cursor-pointer rounded-lg px-2.5 py-2 focus:bg-(--hover) [&_.opacity-65]:text-(--soft) [&_.opacity-65]:opacity-100'
    />
  );
}

/** A model wherever it is named: logo of its maker, name, and the mark of those that exist here alone. */
export const ModelName = ({ model, size = 18 }: { model: LabModel; size?: number }): React.JSX.Element => (
  <span className='inline-flex min-w-0 items-center gap-2'>
    <LabLogo brand={labEntry(model.labId)?.brand ?? model.labId} size={size} />
    <span className='truncate'>{model.name}</span>
    <SimMark provenance={model.provenance} />
  </span>
);
