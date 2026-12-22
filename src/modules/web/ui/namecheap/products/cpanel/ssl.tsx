import { useNow } from '@/kernel/clock';
import { openUrl } from '@/os/api';
import { Clock, Lock, LockOpen } from 'lucide-react';
import { certificateOf } from '../../../../engine/hosted/state';
import { Alert, Button, Card, Page, stamp } from './kit';
import type { PageProps } from './kit';

export default function TlsStatus({ account, open }: PageProps): React.JSX.Element {
  const now = useNow(2000);
  const hosts = account.domains.flatMap((d) => [d.name, `www.${d.name}`]);
  return (
    <Page
      title='SSL/TLS Status'
      open={open}
      text='Every domain on this account gets a free certificate by itself, about a minute after its name leads to this server. It is renewed for as long as the domain stays here.'
    >
      <Card title='Domains' flush>
        <ul className='divide-y divide-[#e3e7ef]'>
          {hosts.map((host) => {
            const state = certificateOf(account, host, now);
            const good = state.kind === 'valid';
            const Icon = good ? Lock : state.kind === 'pending' ? Clock : LockOpen;
            return (
              <li key={host} className='flex gap-3 px-4 py-3.5 text-sm @3xl:px-6'>
                <Icon
                  size={19}
                  className={good ? 'mt-0.5 shrink-0 text-[#138a50]' : 'mt-0.5 shrink-0 text-[#a56a00]'}
                />
                <span className='min-w-0 flex-1'>
                  <span className='block font-semibold break-all'>{host}</span>
                  <span className='block leading-6 text-[#4a5568]'>
                    {state.kind === 'valid'
                      ? `Domain validated. ${state.certificate.issuer}. Expires on ${stamp(state.certificate.expiresAt)}.`
                      : state.kind === 'expired'
                        ? `The certificate expired on ${stamp(state.certificate.expiresAt)}.`
                        : state.kind === 'pending'
                          ? `The certificate is being issued, about ${Math.max(1, Math.ceil((state.readyAt - now) / 1000))} seconds left.`
                          : 'No certificate: the name does not lead to this server.'}
                  </span>
                </span>
                {good && (
                  <Button look='plain' className='min-h-9' onClick={() => openUrl(`https://${host}/`)}>
                    Open
                  </Button>
                )}
              </li>
            );
          })}
        </ul>
      </Card>
      {hosts.some((h) => certificateOf(account, h, now).kind === 'none') && (
        <Alert>
          A certificate proves that a name belongs to you, so the name has to lead here first. Look under
          Domains what is missing.
        </Alert>
      )}
    </Page>
  );
}
