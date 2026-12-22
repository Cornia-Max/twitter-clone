import cn from 'clsx';
import { openUrl } from '@/os/api';
import { A, btn, btnBlack, Icon, line, link, wrap } from './kit';

/** endpoints.huggingface.co. Serving models needs an engine this world does not have, and the page says so. */
export function Endpoints(): React.JSX.Element {
  return (
    <main className={cn(wrap, 'max-w-3xl! flex-1 py-16')}>
      <Icon name='endpoints' className='text-5xl text-indigo-500' />
      <h1 className='mt-5 text-3xl font-bold'>Inference Endpoints</h1>
      <p className='mt-2 text-lg text-gray-600 dark:text-gray-400'>
        Machine learning models on dedicated infrastructure.
      </p>
      <div className={cn('mt-8 rounded-xl border p-5', line)}>
        <h2 className='text-lg font-semibold'>No endpoint can be started in this world</h2>
        <p className='mt-1 text-gray-600 dark:text-gray-400'>
          An endpoint would have to run your model, and nothing here does that yet. Instead of pretending with
          made-up answers or traffic, this page sells nothing. What works: rent a machine, install vLLM or
          llama.cpp on it and serve the model from there.
        </p>
        <div className='mt-5 flex flex-wrap gap-2'>
          <button
            type='button'
            className={cn(btnBlack, 'text-base')}
            onClick={() => openUrl('https://www.runpod.io/')}
          >
            Rent a GPU
          </button>
          <A to='/models?sort=trending' className={btn}>
            Browse models
          </A>
          <A to='/docs/inference-endpoints/index' className={btn}>
            Read the documentation
          </A>
        </div>
      </div>
      <p className='mt-6 text-gray-500'>
        Prices of the real service are on the{' '}
        <A to='/pricing' className={link}>
          pricing page
        </A>
        .
      </p>
    </main>
  );
}
