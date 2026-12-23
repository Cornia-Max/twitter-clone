import cn from 'clsx';
import { DoorOpen } from 'lucide-react';
import { CompanyLogo } from '@/ui/run-company/logo';
import { RadioMark } from '@/modules/settings/shared/controls';
import { Frame } from '../frame';
import { setup } from '../state';
import type { StepProps } from '../frame';

const CHOICES = [
  {
    role: 'self',
    title: 'Myself',
    text: 'You start with your own money and an empty calendar. Found something, buy something, or do neither.'
  },
  {
    role: 'head',
    title: 'The head of a company that exists',
    text: 'A board puts you at the top of Anthropic, a bank, a club or the shop around the corner. Its people work for you from the first minute. You keep your own money too.'
  }
] as const;
const FACES = [
  { name: 'Anthropic', domain: 'anthropic.com' },
  { name: 'NVIDIA', domain: 'nvidia.com' },
  { name: 'X', domain: 'x.com' },
  { name: 'Tesla', domain: 'tesla.com' },
  { name: 'Netflix', domain: 'netflix.com' }
];

export function Role({ next, back }: StepProps): React.JSX.Element {
  const { role } = setup.use((s) => ({ role: s.role }));
  return (
    <Frame
      icon={<DoorOpen size={36} strokeWidth={1.75} />}
      title='Who do you want to be?'
      lead='You can do both later: found a company of your own and run somebody else’s.'
      onBack={back}
      primary={{ label: 'Next' }}
      onSubmit={next}
    >
      <div role='radiogroup' aria-label='Who do you want to be?' className='flex flex-col gap-0.5'>
        {CHOICES.map((choice) => (
          <label
            key={choice.role}
            className={cn(
              'flex cursor-pointer gap-4 rounded-[4px] p-5 short:px-4 short:py-3 outline-(--m-accent) transition-[background-color,border-radius] first:rounded-t-[24px] last:rounded-b-[24px] has-[:focus-visible]:outline-2',
              role === choice.role ? 'bg-(--m-tonal) text-(--m-on-tonal)' : 'bg-(--m-card)'
            )}
          >
            <input
              type='radio'
              name='role'
              className='sr-only'
              checked={role === choice.role}
              onChange={() => setup.set((s) => void (s.role = choice.role))}
            />
            <span className='mt-1'>
              <RadioMark on={role === choice.role} />
            </span>
            <span className='min-w-0'>
              <span className='block text-[21px] leading-7'>{choice.title}</span>
              <span className='mt-1 block text-[14px] leading-5 opacity-85'>{choice.text}</span>
              {choice.role === 'head' && (
                <span className='mt-3.5 flex gap-2' aria-hidden>
                  {FACES.map((face) => (
                    <CompanyLogo key={face.domain} {...face} size={36} />
                  ))}
                </span>
              )}
            </span>
          </label>
        ))}
      </div>
    </Frame>
  );
}
