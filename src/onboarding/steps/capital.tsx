import cn from 'clsx';
import { ArrowDownLeft, Landmark } from 'lucide-react';
import { mirror, useMirror } from '@/mirror';
import { usd } from '@/world/money';
import { BrandLogo } from '@/ui/brand-logo';
import { RadioMark } from '@/modules/settings/shared/controls';
import { Frame } from '../frame';
import { setup } from '../state';
import type { StepProps } from '../frame';
import type { Cents } from '@/contracts/common';

const CHOICES: { cents: Cents; title: string; text: string }[] = [
  {
    cents: 100_000_000,
    title: '$1,000,000',
    text: 'Room for one good idea and a small team. You will need customers or investors before it runs out.'
  },
  {
    cents: 400_000_000,
    title: '$4,000,000',
    text: 'Room for a real team, or for one serious training run. Hardly for both, and money hides mistakes for longer.'
  },
  {
    cents: 14_000_000_000,
    title: '$140,000,000',
    text: 'Enough for thousands of GPUs, a data center of your own, or to buy a smaller rival. It can still run out.'
  }
];
const HOURS_A_MONTH = 730;

export function Capital({ next, back }: StepProps): React.JSX.Element {
  const { chosen, head } = setup.use((s) => ({ chosen: s.capitalCents, head: s.role === 'head' }));
  const { data: prices } = useMirror(() => mirror.gpuPrices(), []);
  const h100 = prices?.find((gpu) => /H100/.test(gpu.name) && gpu.secureUsd);
  const monthly = h100?.secureUsd ? h100.secureUsd * 8 * HOURS_A_MONTH : null;
  const months = monthly && Math.floor(chosen / 100 / monthly);

  return (
    <Frame
      icon={<Landmark size={36} strokeWidth={1.75} />}
      title={head ? 'How much money of your own?' : 'How much do you start with?'}
      lead={
        head
          ? 'The company has its own money, and that is not yours. This is what you bring along, in a new Chase account.'
          : 'The money arrives by wire in a new Chase account. After that, nobody gives you any for free.'
      }
      onBack={back}
      primary={{ label: 'Next' }}
      onSubmit={next}
    >
      <div role='radiogroup' aria-label='Starting capital' className='flex flex-col gap-0.5'>
        {CHOICES.map(({ cents, title, text }) => (
          <label
            key={cents}
            className={cn(
              'flex cursor-pointer gap-4 rounded-[4px] p-5 short:px-4 short:py-2.5 outline-(--m-accent) transition-[background-color,border-radius] first:rounded-t-[24px] last:rounded-b-[24px] has-[:focus-visible]:outline-2',
              chosen === cents ? 'bg-(--m-tonal) text-(--m-on-tonal)' : 'bg-(--m-card)'
            )}
          >
            <input
              type='radio'
              name='capital'
              className='sr-only'
              checked={chosen === cents}
              onChange={() => setup.set((s) => void (s.capitalCents = cents))}
            />
            <span className='mt-1.5'>
              <RadioMark on={chosen === cents} />
            </span>
            <span>
              <span className='block text-[24px] leading-8 tabular-nums short:text-[20px] short:leading-7'>
                {title}
              </span>
              <span className='mt-1 block text-[14px] leading-5 opacity-85 short:mt-0 short:text-[13px] short:leading-4'>
                {text}
              </span>
            </span>
          </label>
        ))}
      </div>
      <div className='mt-5 flex items-center gap-3 rounded-[24px] bg-(--m-card) p-4'>
        <BrandLogo brand='chase' size={40} variant='tile' className='rounded-full!' />
        <div className='min-w-0 flex-1'>
          <p className='flex items-center gap-1 text-[15px]'>
            <ArrowDownLeft size={16} className='text-[#1a8a4a] dark:text-[#6dd58c]' />
            Incoming wire
          </p>
          <p className='text-[13px] text-(--m-sub)'>Total Checking</p>
        </div>
        <p className='text-[16px] font-medium tabular-nums'>{usd(chosen, { sign: true })}</p>
      </div>
      <p className='mt-4 px-1 text-[14px] leading-5 text-(--m-sub)'>
        {monthly && months
          ? `At today’s real price of $${h100?.secureUsd?.toFixed(2)} an hour per ${h100?.name}, a server with eight of them costs about ${usd(Math.round(monthly / 100) * 10_000).replace('.00', '')} a month. This would pay for ${months} months of it, and nothing else. `
          : ''}
        Bills keep coming when the account is empty. You can go bankrupt.
      </p>
    </Frame>
  );
}
