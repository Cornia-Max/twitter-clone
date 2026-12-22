import { NavProvider, useNav } from '../kit/nav';
import { LiveSite } from '../site/live-site';
import { Assistant } from './assistant';
import { BLUE, IrsFrame } from './frame';
import type { SurfaceProps } from '@/contracts/module';

const ASSISTANT = 'https://sa.www4.irs.gov/applyein/';
const route = (url: string): string => (/sa\.www4\.irs\.gov\/(modiein|applyein)/.test(url) ? ASSISTANT : url);

function Offline(): React.JSX.Element {
  const { go, path } = useNav();
  if (!/^\/ein/.test(path))
    return (
      <IrsFrame>
        <h1 className='my-6 text-[32px] leading-tight font-bold'>This page can’t be reached right now</h1>
        <p className='mb-6'>The online EIN application works without it.</p>
        <button type='button' className={BLUE} onClick={() => go(ASSISTANT)}>
          Apply for an EIN
        </button>
      </IrsFrame>
    );
  return (
    <IrsFrame>
      <h1 className='mt-8 mb-6 text-[32px] leading-tight font-bold @3xl:text-[40px]'>
        Get an employer identification number
      </h1>
      <div className='max-w-[560px] space-y-4'>
        <p>
          Use this tool to get an EIN directly from the IRS in minutes for free. Answer questions and submit
          the application. If it’s approved, we’ll issue your EIN immediately online.
        </p>
        <p>Beware of websites that charge for an EIN. You never have to pay a fee for an EIN.</p>
        <h2 className='pt-2 text-[24px] font-bold'>How it works</h2>
        <ul className='list-disc pl-6'>
          <li>Complete the application in one session. You can’t save it for later.</li>
          <li>It expires after 15 minutes of inactivity, and you’ll need to start over.</li>
          <li>Print your EIN confirmation letter for your records.</li>
        </ul>
        <button type='button' className={BLUE} onClick={() => go(ASSISTANT)}>
          Apply for an EIN
        </button>
      </div>
    </IrsFrame>
  );
}

function Pages({ surface }: { surface: SurfaceProps }): React.JSX.Element {
  const { host, path } = useNav();
  if (host.startsWith('sa.') || path.startsWith('/applyein')) return <Assistant />;
  return <LiveSite surface={surface} home='www.irs.gov' route={route} offline={<Offline />} />;
}

export default function Irs(props: SurfaceProps): React.JSX.Element {
  return (
    <NavProvider surface={props}>
      <Pages surface={props} />
    </NavProvider>
  );
}
