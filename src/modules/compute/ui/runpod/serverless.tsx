import { Zap } from 'lucide-react';
import { Button, Empty, Page } from './kit';

/** Endpoints need an engine that runs models. This world has none, and the page says so instead of pretending. */
export function Serverless({ go }: { go: (to: string) => void }): React.JSX.Element {
  return (
    <Page title='Serverless'>
      <Empty
        icon={<Zap size={30} />}
        title='Serverless endpoints are not available in this simulation'
        action={
          <Button tone='primary' onClick={() => go('/deploy')}>
            Deploy a Pod instead
          </Button>
        }
      >
        Nothing here can serve a model behind an endpoint, so there is nothing to create, scale or bill. On a
        Pod you get the machine itself, with a terminal and exposed HTTP ports.
      </Empty>
    </Page>
  );
}
