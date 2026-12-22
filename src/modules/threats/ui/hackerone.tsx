import cn from 'clsx';
import { useAccount } from '@/world/accounts';
import { bounty } from '../engine/bounty';
import { Auth, Launch } from './auth';
import css from './h1.module.css';
import { Inbox } from './inbox';
import { Button } from './kit';
import { Billing, BountyTable, Guidelines, Hacktivity, Metrics, Scope, Submissions, Thanks } from './program';
import { ReportPage } from './report';
import { Shell } from './shell';
import type { SurfaceProps } from '@/contracts/module';

export default function HackerOne({ path, navigate }: SurfaceProps): React.JSX.Element {
  const account = useAccount('hackerone');
  const program = bounty.use((s) => s.program);
  const reports = bounty.use((s) => s.reports);
  const go = (to: string): void => navigate(to);
  const here = path.split(/[?#]/)[0].replace(/\/$/, '') || '/';

  const content = (): React.JSX.Element => {
    if (!account) return <Auth />;
    if (!program) return <Launch />;
    const number = /^\/reports\/(\d+)/.exec(here)?.[1];
    const report = number && Object.values(reports).find((r) => r.number === Number(number));
    const [, handle, page = ''] = here.split('/');
    const pages: Record<string, React.JSX.Element> = {
      '': <Guidelines program={program} />,
      policy_scopes: <Scope program={program} />,
      hacktivity: <Hacktivity go={go} />,
      thanks: <Thanks program={program} />,
      analytics: <Metrics />,
      submissions: <Submissions program={program} />,
      billing: <Billing program={program} />,
      bounty_table: <BountyTable program={program} />
    };
    const inbox = here === '/' || here === '/bugs';
    const own = handle === program.handle ? pages[page] : undefined;
    return (
      <Shell path={inbox ? '/bugs' : here} program={program} go={go} side={!!own}>
        {report ? (
          <ReportPage key={report.id} report={report} program={program} go={go} />
        ) : inbox ? (
          <Inbox go={go} />
        ) : (
          (own ?? (
            <div className='grid justify-items-center gap-3 px-6 py-24 text-center'>
              <h1 className='text-[24px] font-semibold'>Page not found</h1>
              <p className='text-[15px] text-(--soft)'>
                This page does not exist, or you are not allowed to see it.
              </p>
              <Button onClick={() => go('/bugs')}>Go to inbox</Button>
            </div>
          ))
        )}
      </Shell>
    );
  };
  return <div className={cn(css.root, '@container h-full overflow-y-auto')}>{content()}</div>;
}
