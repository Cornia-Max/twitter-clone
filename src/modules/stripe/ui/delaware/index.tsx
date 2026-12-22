import { NavProvider, parsePath, useNav } from '../kit/nav';
import { LiveSite } from '../site/live-site';
import { Fees, GoodStanding, NameReservation, Validate } from './counter';
import { EcorpFrame } from './ecorp-frame';
import { EcorpHome, EcorpServices } from './ecorp-home';
import { FileEntity } from './file-entity';
import { ChangeEntity, FilingPage, MyFilings } from './filings';
import { EntityDetail, EntitySearch } from './search';
import { PayTaxes } from './taxes';
import type { SurfaceProps } from '@/contracts/module';

const SERVICE: Record<string, () => React.JSX.Element> = {
  filing: FileEntity,
  'my-filings': MyFilings,
  'payment-center': MyFilings,
  'good-standing': GoodStanding,
  'name-reservation': NameReservation,
  validate: Validate,
  fees: Fees,
  amendment: () => <ChangeEntity kind='amendment' />,
  dissolution: () => <ChangeEntity kind='dissolution' />
};

function Pages({ surface }: { surface: SurfaceProps }): React.JSX.Element {
  const { path, host } = useNav();
  const { parts, query } = parsePath(path);
  const route = parts.join('/').toLowerCase();
  if (route === 'search' || route.includes('entitysearch')) return <EntitySearch key={path} />;
  if (parts[0] === 'entity') return <EntityDetail key={parts[1]} file={parts[1] ?? ''} />;
  if (route.includes('logintax') || (route === 'paytaxes' && (query.has('file') || host.startsWith('icis'))))
    return <PayTaxes />;
  if (route.includes('namereserv'))
    return (
      <EcorpFrame key={route}>
        <NameReservation />
      </EcorpFrame>
    );
  if (parts[0] === 'filings')
    return (
      <EcorpFrame key={route}>
        <FilingPage key={parts[1]} id={parts[1] ?? ''} />
      </EcorpFrame>
    );
  if (parts[1] === 'services' || parts[0] === 'file') {
    const Service = parts[0] === 'file' ? FileEntity : SERVICE[parts[2]];
    if (!Service) return <EcorpServices />;
    return (
      <EcorpFrame key={route}>
        <Service />
      </EcorpFrame>
    );
  }
  if (host.startsWith('icis')) return <EcorpHome />;
  return <LiveSite surface={surface} home='corp.delaware.gov' offline={<EcorpHome />} />;
}

export default function Delaware(props: SurfaceProps): React.JSX.Element {
  return (
    <NavProvider surface={props}>
      <Pages surface={props} />
    </NavProvider>
  );
}
