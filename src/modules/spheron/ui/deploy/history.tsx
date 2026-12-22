import { useState } from 'react';
import { Bell, BellOff } from 'lucide-react';
import { MINUTE, useNow } from '@/kernel/clock';
import { toast } from '@/os/api';
import { LineChart } from '@/ui/charts';
import { Spinner } from '@/ui/spinner';
import { alerts, cancelAlert, subscribe } from '../../engine/alerts';
import { historyOf, regionName } from '../../engine/catalog';
import { useHistory } from '../hooks';
import { Field, Input, Modal, Outline, Primary } from '../kit/controls';
import { Box, Caps } from '../kit/panel';
import { moment, rate } from '../labels';
import type { VmOffer } from '../../engine/catalog';

const usd = (value: number): string => rate(value * 100);

function AlertDialog({
  offer,
  low,
  open,
  onClose
}: {
  offer: VmOffer;
  /** Lowest price of the last 30 days, in cents. */
  low: number | null;
  open: boolean;
  onClose: () => void;
}): React.JSX.Element {
  const today = offer.hourlyCents;
  // The 30-day low when that is below today's price, else 10% under it.
  const start = low !== null && low < today ? low : today * 0.9;
  const [text, setText] = useState(() => (Math.floor(start) / 100).toFixed(2));
  const cents = Math.round(Number(text) * 100);
  const problem =
    !text.trim() || !Number.isFinite(cents) || cents < 1
      ? 'Enter a price above $0.'
      : cents >= today
        ? `It already costs ${rate(today)}/hr. Choose a lower price.`
        : null;
  return (
    <Modal
      open={open}
      onClose={onClose}
      title='Set price alert'
      hint={`We email you once when ${offer.gpuCount}x ${offer.vm.gpuName} (${offer.tier === 'spot' ? 'Spot' : 'Dedicated'}) costs this much or less, at any provider and in any region.`}
      footer={
        <>
          <Outline className='h-9' onClick={onClose}>
            Cancel
          </Outline>
          <Primary
            disabled={!!problem}
            onClick={() => {
              subscribe({
                gpuType: offer.vm.gpuType,
                gpuName: offer.vm.gpuName,
                gpuCount: offer.gpuCount,
                spot: offer.tier === 'spot',
                targetCents: cents
              });
              toast(`Price alert set at ${rate(cents)}/hr`);
              onClose();
            }}
          >
            Set price alert
          </Primary>
        </>
      }
    >
      <Field label='Price per hour, whole instance ($)' error={problem} hint={`Today: ${rate(today)}/hr`}>
        {(props) => (
          <Input
            {...props}
            value={text}
            inputMode='decimal'
            className='font-mono'
            onChange={(event) => setText(event.target.value)}
          />
        )}
      </Field>
    </Modal>
  );
}

export function PriceHistory({ offer }: { offer: VmOffer }): React.JSX.Element {
  const series = useHistory(offer.vm.gpuType);
  const [asking, setAsking] = useState(false);
  const alert = alerts
    .use((s) => s.items)
    .find(
      (a) =>
        a.status === 'pending' &&
        a.gpuType === offer.vm.gpuType &&
        a.gpuCount === offer.gpuCount &&
        a.spot === (offer.tier === 'spot') &&
        a.targetCents !== undefined
    );
  const mine = series && historyOf(series, offer);
  const now = useNow(MINUTE);
  // The record holds changes only: the last price is still the price now.
  const points = mine?.points.length ? [...mine.points, { at: now, usd: mine.current }] : [];
  const low = mine ? mine.low : null;
  return (
    <Box className='p-4'>
      <div className='flex flex-wrap items-center gap-x-5 gap-y-2'>
        <Caps>Price history</Caps>
        {mine && (
          <span className='flex flex-wrap gap-x-4 font-mono text-xs text-(--muted)'>
            <span>
              Low <span className='text-(--good)'>{usd(mine.low)}</span>
            </span>
            <span>
              High <span className='text-(--ink)'>{usd(mine.high)}</span>
            </span>
            {mine.change && <span>{mine.change}</span>}
          </span>
        )}
        {alert ? (
          <Outline className='ml-auto' icon={<BellOff size={13} />} onClick={() => cancelAlert(alert.id)}>
            Remove price alert ({rate(alert.targetCents ?? 0)})
          </Outline>
        ) : (
          <Outline className='ml-auto' icon={<Bell size={13} />} onClick={() => setAsking(true)}>
            Set price alert
          </Outline>
        )}
      </div>
      <div className='mt-3 min-h-[170px]'>
        {series === undefined ? (
          <div className='grid h-[170px] place-items-center'>
            <Spinner size={20} color='var(--accent)' />
          </div>
        ) : points.length > 1 ? (
          <LineChart
            height={170}
            xType='time'
            curve='step'
            area
            yZero={false}
            legend={false}
            label={`Listed price per hour over 30 days, ${offer.vm.operatorName} ${regionName(offer.vm.cluster)}`}
            series={[
              {
                name: 'Price per hour',
                color: 'var(--accent-ink)',
                points: points.map((p) => ({ x: p.at, y: p.usd }))
              }
            ]}
            formatY={usd}
            tooltipX={moment}
            tooltipY={(y) => `${usd(y)}/hr`}
          />
        ) : (
          <p className='grid h-[170px] place-items-center px-6 text-center text-xs leading-5 text-(--muted)'>
            {series === null
              ? "Spheron's price record cannot be reached right now."
              : 'No price was recorded for this exact machine in the last 30 days.'}
          </p>
        )}
      </div>
      {asking && (
        <AlertDialog
          open
          offer={offer}
          low={low === null ? null : low * 100}
          onClose={() => setAsking(false)}
        />
      )}
    </Box>
  );
}
