import dynamic from 'next/dynamic';
import type { ModuleDef } from '@/contracts/module';

/** The phone fetches its modules in a list or by a call, whichever this version of it has. */
interface Shelf {
  MODULES?: ModuleDef[];
  loadModules?: () => Promise<ModuleDef[]>;
}

/** What somebody else's browser shows, see src/world/hands/eyes. Opened by itself this page stays empty. */
const Eyes = dynamic(
  async () => {
    if (window.parent !== window && window.parent.__eyesGiven) {
      const [{ blind, useAgent }, { frameAgent }] = await Promise.all([
        import('@/world/hands/eyes/blind'),
        import('@/world/hands/eyes/agent')
      ]);
      useAgent(frameAgent());
      blind(window);
      const [{ openGuest }, shelf] = await Promise.all([
        import('@/world/hands/eyes/guest'),
        import('@/modules') as Promise<Shelf>
      ]);
      const given = window.parent.__eyesGiven;
      window.__eyesGuest = openGuest(shelf.MODULES ?? (await shelf.loadModules?.()) ?? [], given);
    }
    return () => null;
  },
  { ssr: false }
);

export default function Page(): React.JSX.Element {
  return <Eyes />;
}
