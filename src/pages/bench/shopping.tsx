import { Bench } from '@/os/bench';
import shopping from '@/modules/shopping/module';

const modules = [shopping];

export default function Page(): React.JSX.Element {
  return <Bench modules={modules} />;
}
