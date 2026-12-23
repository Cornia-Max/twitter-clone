import cn from 'clsx';
import { SimMark } from '@/ui/sim-mark';
import { holdOn } from '../engine/held';
import { Icon, wrap } from './kit';

/** Hugging Face has locked an organisation: nobody gets at anything of it. */
export function Locked({ namespace, what }: { namespace: string; what: string }): React.JSX.Element {
  return (
    <main className={cn(wrap, 'flex-1 py-20 text-center')}>
      <Icon name='support' className='mx-auto mb-4 text-5xl text-gray-300 dark:text-gray-700' />
      <h1 className='text-2xl font-semibold'>Access to {what} has been disabled</h1>
      <p className='mx-auto mt-2 max-w-lg text-gray-500'>
        Hugging Face: “{holdOn(namespace)?.said}” <SimMark provenance='simulated' />
      </p>
    </main>
  );
}
