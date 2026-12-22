import cn from 'clsx';
import { count, timeAgo } from '@/ui/format';
import { dollars, keyName } from '../../engine/dev/orgs';
import { modelById } from '../../engine/race/state';
import { Outline } from '../chat/kit';
import { Empty, PageBody, TH, useConsole } from './kit';

export function Logs(): React.JSX.Element {
  const { org, go } = useConsole();
  return (
    <PageBody title='Logs' text='The newest requests of this organization. Prompts and answers are not kept.'>
      {org.calls.length ? (
        <div className='thin-scrollbar overflow-x-auto'>
          <table className='w-full min-w-[640px] tabular-nums'>
            <thead>
              <tr className='border-b border-(--line)'>
                <th className={TH}>Time</th>
                <th className={TH}>Model</th>
                <th className={TH}>Key</th>
                <th className={TH}>Status</th>
                <th className={cn(TH, 'text-right!')}>Input</th>
                <th className={cn(TH, 'text-right!')}>Output</th>
                <th className={cn(TH, 'text-right!')}>Latency</th>
                <th className={cn(TH, 'text-right!')}>Cost</th>
              </tr>
            </thead>
            <tbody>
              {org.calls.map((call) => (
                <tr key={call.id} className='h-11 border-b border-(--line) last:border-0'>
                  <td className='text-(--soft)' title={new Date(call.at).toUTCString()}>
                    {timeAgo(call.at, { style: 'long' })}
                  </td>
                  <td>{modelById(call.modelId)?.name ?? call.modelId}</td>
                  <td className='max-w-32 truncate text-(--soft)'>{keyName(org, call.keyId)}</td>
                  <td className={call.status < 400 ? 'text-(--good)' : 'text-(--danger)'}>
                    {call.status}{' '}
                    {call.error && <span className='text-[13px]'>{call.error.replace(/_/g, ' ')}</span>}
                  </td>
                  <td className='text-right'>{count(call.tokensIn)}</td>
                  <td className='text-right'>{count(call.tokensOut)}</td>
                  <td className='text-right'>{(call.ms / 1000).toFixed(2)} s</td>
                  <td className='text-right'>{dollars(call.micro)}</td>
                </tr>
              ))}
            </tbody>
          </table>
        </div>
      ) : (
        <Empty
          title='No requests yet'
          text='Every call to the API is listed here with its size, its cost and what came of it.'
        >
          <Outline onClick={() => go('keys')}>Create an API key</Outline>
        </Empty>
      )}
    </PageBody>
  );
}
