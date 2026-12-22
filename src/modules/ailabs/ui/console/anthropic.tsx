import { Console } from './index';
import type { SurfaceProps } from '@/contracts/module';

export default function Page(props: SurfaceProps): React.JSX.Element {
  return <Console {...props} vendor='anthropic' />;
}
