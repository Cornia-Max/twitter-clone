import { lazy } from 'react';
import type { SurfaceProps } from '@/contracts/module';

const Forms = lazy(() => import('./form'));
const Notices = lazy(() => import('./notices'));

export default function GitHubPages(props: SurfaceProps): React.JSX.Element {
  return props.path.startsWith('/contact') ? <Forms {...props} /> : <Notices {...props} />;
}
