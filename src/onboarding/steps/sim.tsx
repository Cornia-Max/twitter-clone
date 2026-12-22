import { useEffect } from 'react';
import { RefreshCw, Signal } from 'lucide-react';
import { simulatedPhoneNumber } from '@/world/player';
import { Button } from '@/modules/settings/shared/controls';
import { Frame } from '../frame';
import { savePlayer } from '../provision';
import { setup } from '../state';
import type { StepProps } from '../frame';

const assign = (): void =>
  setup.set(
    (s) =>
      void (s.phone = simulatedPhoneNumber(`${s.firstName}${s.lastName}${s.phone}`, s.place ?? undefined))
  );

export function Sim({ next, back }: StepProps): React.JSX.Element {
  const { phone, carrier, name } = setup.use((s) => ({
    phone: s.phone,
    carrier: s.carrier,
    name: `${s.firstName} ${s.lastName}`.trim()
  }));
  useEffect(() => {
    if (!setup.get().phone) assign();
  }, []);

  return (
    <Frame
      icon={<Signal size={36} strokeWidth={1.75} />}
      title='Your new number'
      lead='An eSIM is ready on this phone. Apps text their sign-in codes to it.'
      onBack={back}
      primary={{ label: 'Activate', disabled: !phone }}
      onSubmit={() => {
        savePlayer();
        next();
      }}
    >
      <div className='relative overflow-hidden rounded-[28px] bg-(--m-tonal) p-6 text-(--m-on-tonal)'>
        <div className='flex items-start justify-between'>
          <div>
            <p className='text-[16px] font-medium'>{carrier}</p>
            <p className='text-[13px] opacity-75'>Unlimited talk, text and data</p>
          </div>
          <span className='rounded-[8px] border border-current px-2 py-0.5 text-[12px] font-medium opacity-80'>
            eSIM
          </span>
        </div>
        <p className='mt-12 text-[27px] leading-8 tabular-nums' aria-live='polite'>
          {phone || ' '}
        </p>
        <p className='mt-1 text-[14px] opacity-75'>{name}</p>
      </div>
      <div className='mt-3 flex justify-center'>
        <Button look='text' size='s' onClick={assign}>
          <RefreshCw size={16} />
          Get a different number
        </Button>
      </div>
      <p className='mt-4 px-1 text-[14px] leading-5 text-(--m-sub)'>
        Numbers from 555-0100 to 555-0199 are reserved for fiction. This one can never ring a real phone.
      </p>
    </Frame>
  );
}
