import { useCallback, useEffect, useState } from 'react';
import cn from 'clsx';
import { OverlayHost } from '@/os/surface';
import { continueWithGoogle, openUrl } from '@/os/api';
import { restrictionOf, useAccount } from '@/world/accounts';
import { Spinner } from '@/ui/spinner';
import { NotebookFormatError, emptyNotebook } from './engine/nbformat';
import { storeNotebook } from './engine/document';
import { NotFoundError, openByKey, placeOf } from './engine/library';
import { driveKey, HOME, routeOf } from './engine/store';
import styles from './ui/colab.module.css';
import { NotebookScreen, Trouble } from './ui/notebook';
import { Signup } from './ui/signup';
import { themeStyle, useColabTheme } from './ui/theme';
import type { SurfaceProps } from '@/contracts/module';
import type { NotebookDocument } from './engine/document';

type Loaded =
  { key: string; doc: NotebookDocument } | { key: string; error: { title: string; text: string } };

const explain = (error: unknown): { title: string; text: string } => ({
  title:
    error instanceof NotFoundError
      ? 'Notebook not found'
      : error instanceof NotebookFormatError
        ? 'This notebook cannot be read'
        : 'Notebook loading error',
  text: error instanceof Error ? error.message : 'There was an error loading this notebook.'
});

function Opened({
  notebook,
  theme,
  navigate,
  greet
}: {
  notebook: string;
  theme: 'light' | 'dark';
  navigate: SurfaceProps['navigate'];
  /** The front door: whoever has notebooks is asked which one to open. */
  greet: boolean;
}): React.JSX.Element {
  const [loaded, setLoaded] = useState<Loaded | null>(null);
  const [attempt, setAttempt] = useState(0);
  useEffect(() => {
    let alive = true;
    openByKey(notebook).then(
      (doc) => alive && setLoaded({ key: notebook, doc }),
      (error: unknown) => alive && setLoaded({ key: notebook, error: explain(error) })
    );
    return () => {
      alive = false;
    };
  }, [notebook, attempt]);
  if (loaded?.key !== notebook)
    return (
      <div className='grid h-full place-items-center bg-(--c-page) text-(--c-link)'>
        <Spinner size={36} label='Loading notebook' />
      </div>
    );
  if ('error' in loaded)
    return (
      <div className='relative h-full'>
        <Trouble
          {...loaded.error}
          action={{
            label: 'Try again',
            run: () => {
              setLoaded(null);
              setAttempt(attempt + 1);
            }
          }}
        />
        <button
          type='button'
          className='absolute top-4 left-4 text-sm text-(--c-link) underline'
          onClick={() => navigate('/')}
        >
          Welcome to Colab
        </button>
      </div>
    );
  return <NotebookScreen key={notebook} doc={loaded.doc} theme={theme} navigate={navigate} greet={greet} />;
}

let creating: Promise<string> | null = null;
/** Two windows that ask at the same moment get the same file. */
const createNotebook = (): Promise<string> =>
  (creating ??= storeNotebook(emptyNotebook(), HOME).finally(() => (creating = null)));

function NewNotebook({ navigate }: { navigate: SurfaceProps['navigate'] }): React.JSX.Element {
  const account = useAccount('google');
  const [error, setError] = useState('');
  const signedIn = Boolean(account);
  useEffect(() => {
    if (!signedIn) return;
    let alive = true;
    void (async () => {
      try {
        const path = await createNotebook();
        if (alive) navigate(routeOf(driveKey(path)), { replace: true });
      } catch (problem) {
        if (alive)
          setError(problem instanceof Error ? problem.message : 'The notebook could not be created.');
      }
    })();
    return () => {
      alive = false;
    };
  }, [signedIn, navigate]);
  if (!signedIn)
    return (
      <Trouble
        title='Google sign-in required'
        text='You must be logged in with a Google Account to continue.'
        action={{
          label: 'Sign in',
          run: () => void continueWithGoogle({ service: 'google', appName: 'Google Colab' })
        }}
      />
    );
  if (error) return <Trouble title='The notebook could not be created' text={error} />;
  return (
    <div className='grid h-full place-items-center bg-(--c-page) text-(--c-link)'>
      <Spinner size={36} label='Creating notebook' />
    </div>
  );
}

export default function Colab({ path, host, navigate, back }: SurfaceProps): React.JSX.Element {
  const theme = useColabTheme();
  const account = useAccount('google');
  const place = placeOf(host === 'colab.new' && path === '/' ? '/new' : path);
  const restriction = account && restrictionOf('google');
  const go = useCallback<SurfaceProps['navigate']>((to, options) => navigate(to, options), [navigate]);
  return (
    <div
      data-colab
      className={cn(
        theme,
        styles.root,
        'relative h-full overflow-hidden bg-(--c-page) font-google text-(--c-text)'
      )}
      style={themeStyle(theme)}
    >
      <OverlayHost>
        {restriction && restriction.kind !== 'limited' ? (
          <Trouble
            title='Your Google Account is not available'
            text={`${restriction.reason} Your notebooks are still in your Drive.`}
            action={{ label: 'Go to Google Account', run: () => openUrl('https://myaccount.google.com/') }}
          />
        ) : place.kind === 'signup' ? (
          <Signup back={back} navigate={go} />
        ) : place.kind === 'new' ? (
          <NewNotebook navigate={go} />
        ) : place.kind === 'notebook' ? (
          <Opened notebook={place.key} theme={theme} navigate={go} greet={!!account && /^\/?$/.test(path)} />
        ) : (
          <Trouble
            title='Page not found'
            text='There is nothing at this address in Colab.'
            action={{ label: 'Go to Colab', run: () => go('/', { replace: true }) }}
          />
        )}
      </OverlayHost>
    </div>
  );
}
