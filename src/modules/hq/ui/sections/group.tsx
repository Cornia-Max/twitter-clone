import cn from 'clsx';
import { ChevronRight } from 'lucide-react';
import { openApp, openUrl } from '@/os/api';
import { usd } from '@/world/money';
import { useHoldings } from '@/world/holdings';
import { groupOf, useBooks } from '../../engine/books';
import { appPath, consoleUrl, hq } from '../../engine/state';
import { FirmLogo } from '../logo';
import { Block, Button, LINE, QUIET, Row, useConsole } from '../kit';
import type { Firm } from '../../engine/state';

const big = (cents: number): string => usd(cents, { compact: true });
const open = (firm: Firm): void =>
  firm.domain ? openUrl(consoleUrl(firm)) : openApp('admin', appPath(firm));

/** What belongs to this company, and what they earn and have together with it. */
export function Group(): React.JSX.Element | null {
  const { firm } = useConsole();
  useBooks(firm);
  hq.use((s) => s.firms);
  const owned = useHoldings().filter(({ parent, control }) => control && parent?.companyId === firm.id);
  if (!owned.length) return null;
  const group = groupOf(firm);
  const quiet = owned.filter(({ companyId }) => !group?.parts.some((part) => part.firm.id === companyId));
  const cell = 'py-1.5 pl-2 text-right tabular-nums';
  return (
    <Block title={`Companies of ${firm.name}`} flush>
      {group && (
        <table className='w-full text-[13px]'>
          <thead>
            <tr className={cn('border-b text-[12px]', LINE, QUIET)}>
              <th className='py-1.5 pl-3.5 text-left font-medium'>A month</th>
              <th className='py-1.5 pl-2 text-right font-medium'>Revenue</th>
              <th className='py-1.5 pl-2 text-right font-medium'>Result</th>
              <th className='py-1.5 pr-3.5 pl-2 text-right font-medium'>Cash now</th>
            </tr>
          </thead>
          <tbody>
            {group.parts.map((part) => (
              <tr key={part.firm.id} className={cn('border-b', LINE)}>
                <th scope='row' className='py-1.5 pl-3.5 text-left font-medium'>
                  <button
                    type='button'
                    onClick={() => open(part.firm)}
                    className='flex min-h-8 items-center gap-2 text-left hover:underline'
                  >
                    <FirmLogo firm={part.firm} size={20} />
                    <span className='min-w-0 break-words'>
                      {part.firm.name}
                      {part.share < 0.999 && (
                        <span className={cn('font-normal', QUIET)}> {Math.round(part.share * 100)}%</span>
                      )}
                    </span>
                  </button>
                </th>
                <td className={cell}>{big(part.revenueCents)}</td>
                <td className={cell}>{big(part.resultCents)}</td>
                <td className={cn(cell, 'pr-3.5')}>{big(part.cashCents)}</td>
              </tr>
            ))}
            <tr className='font-semibold'>
              <th scope='row' className='py-2 pl-3.5 text-left [font-weight:inherit]'>
                Together with {firm.name}
              </th>
              <td className={cell}>{big(group.total.revenueCents)}</td>
              <td className={cell}>{big(group.total.resultCents)}</td>
              <td className={cn(cell, 'pr-3.5')}>{big(group.total.cashCents)}</td>
            </tr>
          </tbody>
        </table>
      )}
      {quiet.map((holding) => {
        const one = hq.get().firms[holding.companyId];
        return (
          <Row key={holding.companyId}>
            <span className='min-w-0 flex-1'>
              <span className='block font-medium'>{holding.name}</span>
              <span className={cn('block text-[12px]', QUIET)}>
                Its books are here as soon as you have opened its console once.
              </span>
            </span>
            {one && (
              <Button onClick={() => open(one)}>
                Open <ChevronRight size={14} />
              </Button>
            )}
          </Row>
        );
      })}
    </Block>
  );
}
