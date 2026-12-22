import { ChartLine } from 'lucide-react';
import { mirror } from '@/mirror';
import { useMirror } from '@/mirror/use-mirror';
import { isInstalled, openApp } from '@/os/api';
import { BrandLogo } from '@/ui/brand-logo';
import { useHoldings } from '@/world/holdings';
import { usd } from '@/world/money';
import { brandOf } from '../../engine/merchant';
import { Button, Card, Empty, Row } from './kit';

/** Shares are held at a broker; the bank shows them next to the accounts like any linked account. */
export function Investments(): React.JSX.Element {
  const holdings = useHoldings().filter(({ share }) => share > 0);
  const listed = holdings.filter((h) => h.ticker && h.shares);
  const symbols = listed.map((h) => h.ticker!).slice(0, 25);
  const { data: quotes, failed } = useMirror(
    () => (symbols.length ? mirror.quotes(symbols) : null),
    [symbols.join()]
  );
  const valueOf = (ticker: string, shares: number): number | undefined => {
    const quote = quotes?.find((q) => q.symbol === ticker);
    return quote ? Math.round(quote.price * shares * 100) : undefined;
  };
  const total = listed.reduce((s, h) => s + (valueOf(h.ticker!, h.shares!) ?? h.costCents), 0);
  const cost = listed.reduce((s, h) => s + h.costCents, 0);
  const others = holdings.filter((h) => !listed.includes(h));
  return (
    <div className='h-full overflow-y-auto bg-[#f5f7f8]'>
      <div className='mx-auto max-w-[620px] px-4 pb-8'>
        <h1 className='py-4 text-[21px] font-semibold'>Investments</h1>
        {holdings.length ? (
          <>
            <Card>
              <div className='p-4'>
                <p className='text-[13px] text-[#5c5f61]'>Linked investments</p>
                <p className='text-[34px] leading-tight font-light'>{usd(total)}</p>
                <p className={total >= cost ? 'text-[14px] text-[#128842]' : 'text-[14px] text-[#bf2155]'}>
                  {usd(total - cost, { sign: true })} since you bought
                </p>
              </div>
              {listed.map((h) => {
                const value = valueOf(h.ticker!, h.shares!);
                return (
                  <Row
                    key={h.companyId}
                    icon={<BrandLogo brand={brandOf(h.name) ?? h.domain ?? h.name} size={24} />}
                    value={value === undefined ? usd(h.costCents) : usd(value)}
                    detail={`${h.shares!.toLocaleString('en-US', { maximumFractionDigits: 4 })} shares${value === undefined ? ', at cost' : ''}`}
                  >
                    {h.name} ({h.ticker})
                  </Row>
                );
              })}
              {others.map((h) => (
                <Row
                  key={h.companyId}
                  icon={<BrandLogo brand={brandOf(h.name) ?? h.domain ?? h.name} size={24} />}
                  value={usd(h.costCents)}
                  detail={`${(h.share * 100).toFixed(1)}% of the company, at cost`}
                >
                  {h.name}
                </Row>
              ))}
            </Card>
            {failed && (
              <p className='pt-3 text-[13px] text-[#5c5f61]'>
                Prices cannot be loaded right now. You see what you paid.
              </p>
            )}
          </>
        ) : (
          <Card>
            <Empty title='No investments yet'>
              <ChartLine className='mx-auto my-3 size-10 text-[#0060f0]' strokeWidth={1.2} />
              Shares you buy at a broker and companies you own appear here with their value of today.
            </Empty>
          </Card>
        )}
        <Button
          kind='secondary'
          className='mt-4'
          onClick={() =>
            isInstalled('robinhood') ? openApp('robinhood') : openApp('play', '/details/robinhood')
          }
        >
          Trade shares
        </Button>
        <p className='pt-4 text-[12px] text-[#5c5f61]'>
          Investment products are not deposits, are not insured and may lose value.
        </p>
      </div>
    </div>
  );
}
