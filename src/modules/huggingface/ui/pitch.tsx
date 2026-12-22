import cn from 'clsx';
import { A, Icon, wrap } from './kit';
import type { ReactNode } from 'react';

const ART = 'https://huggingface.co/front/assets/homepage/';

const Art = ({ name, className }: { name: string; className: string }): React.JSX.Element => (
  <>
    <img src={`${ART}${name}.svg`} alt='' loading='lazy' className={cn(className, 'dark:hidden')} />
    <img
      src={`${ART}${name}-dark.svg`}
      alt=''
      loading='lazy'
      className={cn(className, 'hidden dark:block')}
    />
  </>
);

const Heading = ({
  title,
  text,
  icon
}: {
  title: string;
  text: string;
  icon?: boolean;
}): React.JSX.Element => (
  <div className='flex flex-col items-stretch pt-24 pb-10 text-center'>
    {icon && <Icon name='models' className='mb-4 self-center text-3xl text-gray-900 dark:text-gray-500' />}
    <div className='mb-2 flex items-center justify-center'>
      <span className='mr-4 h-px flex-1 bg-linear-to-l from-gray-200 to-transparent dark:from-gray-800' />
      <h2 className='text-3xl font-bold text-balance'>{title}</h2>
      <span className='ml-4 h-px flex-1 bg-linear-to-r from-gray-200 to-transparent dark:from-gray-800' />
    </div>
    <p className='text-lg text-balance text-gray-500'>{text}</p>
  </div>
);

const TILES: { title: string; text: string; art: string; wide?: boolean }[] = [
  {
    title: 'The collaboration platform',
    text: 'Host and collaborate on unlimited public models, datasets and applications.',
    art: 'activity',
    wide: true
  },
  { title: 'Move faster', text: 'With the HF Open source stack.', art: 'snippets' },
  { title: 'Explore all modalities', text: 'Text, image, video, audio or even 3D.', art: 'modalities' },
  {
    title: 'Build your portfolio',
    text: 'Share your work with the world and build your ML profile.',
    art: 'younes',
    wide: true
  }
];

const Offer = ({
  title,
  art,
  children
}: {
  title: string;
  art: string;
  children: ReactNode;
}): React.JSX.Element => (
  <div className='flex flex-col items-center justify-between overflow-hidden rounded-xl border border-gray-200 bg-white px-2 shadow-xs @5xl:col-span-2 dark:border-gray-800 dark:bg-[#0b0f19]'>
    <div className='px-5 py-7 @3xl:px-8 @3xl:py-10'>
      <h3 className='mb-4 text-2xl font-semibold'>{title}</h3>
      {children}
    </div>
    <div className='w-full rounded-t-4xl bg-linear-to-b from-gray-100/70 to-transparent pt-5 dark:from-gray-900'>
      <Art name={art} className='w-full' />
    </div>
  </div>
);

const cta =
  'rounded-lg border border-transparent bg-black px-3.5 py-1 text-base text-white hover:border-black hover:bg-white hover:text-gray-900 dark:bg-white dark:text-black';

/** The lower half of the landing page. */
export function Pitch(): React.JSX.Element {
  return (
    <div className={wrap}>
      <Heading
        icon
        title='The Home of Machine Learning'
        text='Create, discover and collaborate on ML better.'
      />
      <div className='mx-auto grid max-w-5xl gap-4 @3xl:gap-8 @5xl:grid-cols-3'>
        {TILES.map(({ title, text, art, wide }) => (
          <div
            key={title}
            className={cn(
              'relative flex h-[390px] flex-col overflow-hidden rounded-xl border border-gray-200 bg-white shadow-xs @2xl:h-[420px] dark:border-gray-800 dark:bg-[#0b0f19]',
              wide && '@5xl:col-span-2'
            )}
          >
            <div className='flex justify-between p-6 @3xl:p-8'>
              <div>
                <h3 className='text-xl font-semibold'>{title}</h3>
                <p className='text-gray-500'>{text}</p>
              </div>
              {art === 'younes' && (
                <A
                  to='/join'
                  className='self-start rounded-full bg-gray-900 px-2.5 py-1.5 text-[.9rem] leading-none whitespace-nowrap text-white'
                >
                  Sign Up
                </A>
              )}
            </div>
            <Art
              name={art}
              className='min-h-0 w-full flex-1 border-t border-gray-100 object-cover object-left-top dark:border-gray-800'
            />
            <span className='pointer-events-none absolute inset-x-0 bottom-0 h-40 bg-linear-to-t from-white/80 to-transparent dark:from-[#0b0f19]/80' />
          </div>
        ))}
      </div>
      <Heading title='Accelerate your ML' text='We provide paid Compute and Enterprise solutions.' />
      <div className='mx-auto mb-24 grid max-w-5xl gap-8 @5xl:grid-cols-4'>
        <div className='rounded-xl bg-linear-to-b from-gray-900 to-gray-950 p-7 text-gray-200 @3xl:p-10 @5xl:col-span-4'>
          <h3 className='mb-4 text-2xl font-semibold'>Team &amp; Enterprise</h3>
          <p className='mb-6 max-w-lg text-gray-400'>
            Give your team the most advanced platform to build AI with enterprise-grade security, access
            controls and dedicated support.
          </p>
          <p className='flex items-center gap-x-3.5 text-gray-400'>
            <A to='/enterprise' className='rounded-lg bg-gray-200 px-3.5 py-1 text-gray-900 hover:bg-white'>
              Getting started
            </A>
            Starting at $20/user/month
          </p>
        </div>
        <Offer title='Inference Providers' art='providers'>
          <p className='mb-6 text-balance text-gray-500'>
            Access 45,000+ models from leading AI providers through a single, unified API with no service
            fees.
          </p>
          <A to='/models?inference_provider=all' className={cta}>
            Explore Models
          </A>
        </Offer>
        <Offer title='Compute' art='compute'>
          <p className='mb-6 text-balance text-gray-500'>
            Deploy on optimized Inference Endpoints or update your Spaces applications to a GPU in a few
            clicks.
          </p>
          <A to='/pricing' className={cta}>
            View pricing
          </A>
        </Offer>
      </div>
    </div>
  );
}
