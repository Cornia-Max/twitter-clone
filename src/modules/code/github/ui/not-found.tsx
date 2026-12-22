import { A } from './context';
import { Icon } from './icon';

export function NotFound(): React.JSX.Element {
  return (
    <div className='mx-auto max-w-md px-6 py-20 text-center'>
      <p className='text-8xl font-bold text-(--c-fg2)'>404</p>
      <Icon name='mark-github' size={48} className='mx-auto mt-6' />
      <h1 className='mt-6 text-xl font-semibold'>This is not the web page you are looking for.</h1>
      <p className='mt-2 text-sm text-(--c-fg2)'>
        It may be private, renamed or never have existed. Try{' '}
        <A to='/search' className='text-(--c-link) underline'>
          searching GitHub
        </A>
        .
      </p>
    </div>
  );
}
