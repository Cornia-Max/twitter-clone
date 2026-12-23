import { useState } from 'react';
import { Minus, Plus } from 'lucide-react';
import { MINUTE, useNow } from '@/kernel/clock';
import { toast } from '@/os/api';
import { usd } from '@/world/money';
import { datacenter, useHardwareOrders, useQuotes, useStock } from '../../engine';
import { SKUS } from '../../engine/catalog';
import { salesTaxAt } from '../../engine/datacenter/supply';
import { dateOnly, dateTime, skuName } from '../shared/labels';
import { Badge, Button, Cell, Empty, Field, Input, Modal, Note, Panel, Select, Table } from './kit';
import { freeHostname, kw } from './logic';
import { Pay, PayoutSelect } from './pay';
import { CrewPicker } from './work';
import type { Crew, HardwareOrder, HardwareQuote, ServerModel, Site, StockItem } from '@/contracts/compute';
import type { PaySource } from '@/contracts/money';

const ORDER: Record<HardwareOrder['status'], { label: string; colour: string }> = {
  in_production: { label: 'In production', colour: '#5794f2' },
  awaiting_payment: { label: 'Balance not paid', colour: '#f2495c' },
  shipped: { label: 'Shipped', colour: '#5794f2' },
  delivered: { label: 'Delivered', colour: '#73bf69' },
  canceled: { label: 'Canceled', colour: '#6e7079' }
};

function Basket({
  count,
  onChange,
  name
}: {
  count: number;
  onChange: (count: number) => void;
  name: string;
}): React.JSX.Element {
  return (
    <span className='inline-flex items-center gap-1'>
      <Button
        small
        className='px-1.5!'
        disabled={!count}
        aria-label={`Fewer ${name}`}
        onClick={() => onChange(count - 1)}
      >
        <Minus size={13} />
      </Button>
      <span className='w-7 text-center'>{count}</span>
      <Button small className='px-1.5!' aria-label={`More ${name}`} onClick={() => onChange(count + 1)}>
        <Plus size={13} />
      </Button>
    </span>
  );
}

function Catalogue({ site }: { site: Site }): React.JSX.Element {
  const [gpu, setGpu] = useState('');
  const [basket, setBasket] = useState<Record<string, number>>({});
  const all = datacenter.catalogue().filter((m) => site.kind !== 'home' || !m.datacenterOnly);
  const shown = all.filter((m) => !gpu || m.skuId === gpu);
  const picked = Object.entries(basket).filter(([, n]) => n > 0);
  const goods = picked.reduce((sum, [id, n]) => sum + (all.find((m) => m.id === id)?.priceCents ?? 0) * n, 0);
  const fits = (m: ServerModel): string | null =>
    m.watts > site.rackKw * 1000 ? `Too much for a ${kw(site.rackKw)} rack` : null;
  const request = (): void => {
    const quote = datacenter.requestQuote({
      siteId: site.id,
      items: picked.map(([modelId, quantity]) => ({ modelId, quantity }))
    });
    setBasket({});
    toast(`${quote.number} requested. The answer comes by email.`);
  };
  return (
    <Panel
      title='Catalogue'
      flush
      actions={
        <>
          <Select
            aria-label='GPU'
            className='h-7! w-40!'
            value={gpu}
            onChange={(e) => setGpu(e.target.value)}
          >
            <option value=''>All GPUs</option>
            {[...new Set(all.map((m) => m.skuId))].filter(Boolean).map((id) => (
              <option key={id} value={id}>
                {skuName(id)}
              </option>
            ))}
          </Select>
          <Button small tone='primary' disabled={!picked.length} onClick={request}>
            Request quote{goods ? ` (about ${usd(goods, { compact: goods > 1e8 })})` : ''}
          </Button>
        </>
      }
    >
      <Table
        head={['System', 'GPUs', 'Size and power', 'Lead time', 'List price', 'Quantity']}
        right={[4, 5]}
      >
        {shown.map((m) => (
          <tr key={m.id} className='hover:bg-white/3'>
            <Cell className='max-w-72'>
              <span className='block truncate text-[#e6e6f0]'>{m.name}</span>
              <span className='block truncate text-xs text-[#8e8f9a]' title={`${m.description}. ${m.cpu}`}>
                {m.cpu}, {m.ramGb} GB, {m.storageTb} TB
              </span>
            </Cell>
            <Cell>
              {m.gpuCount ? `${m.gpuCount}x ${skuName(m.skuId)}` : `Up to ${m.slots}, not included`}
            </Cell>
            <Cell>
              {m.units}U, {kw(m.watts / 1000)}
              {fits(m) && <span className='block text-xs text-[#ff9830]'>{fits(m)}</span>}
            </Cell>
            <Cell>
              {m.leadDays[0]}-{m.leadDays[1]} days
            </Cell>
            <Cell right>{usd(m.priceCents)}</Cell>
            <Cell right className='sticky right-0 bg-[#181b1f]'>
              <Basket
                name={m.name}
                count={basket[m.id] ?? 0}
                onChange={(n) => setBasket({ ...basket, [m.id]: n })}
              />
            </Cell>
          </tr>
        ))}
      </Table>
    </Panel>
  );
}

function OrderDialog({
  quote: q,
  onClose
}: {
  quote: HardwareQuote;
  onClose: () => void;
}): React.JSX.Element {
  const [source, setSource] = useState<PaySource | null>(datacenter.site(q.siteId)?.payWith ?? null);
  const [error, setError] = useState<string | null>(null);
  const due = Math.round(q.totalCents * q.depositShare);
  const place = (): void => {
    if (!source) return setError('Choose how to pay.');
    const result = datacenter.order(q.id, source);
    if (!result.ok) return setError(result.message);
    toast(`${result.order.number} placed`);
    onClose();
  };
  return (
    <Modal
      open
      onClose={onClose}
      title={`Quote ${q.number}`}
      wide
      footer={
        <>
          <Button onClick={onClose}>Close</Button>
          <Button tone='primary' onClick={place}>
            Order and pay {usd(due)}
          </Button>
        </>
      }
    >
      <div className='grid grid-cols-1 gap-4 text-[13px]'>
        <Table head={['Item', 'Quantity', 'Unit', 'Amount']} right={[1, 2, 3]}>
          {q.lines.map((l) => (
            <tr key={l.modelId}>
              <Cell>{l.name}</Cell>
              <Cell right>{l.quantity}</Cell>
              <Cell right>{usd(l.unitCents)}</Cell>
              <Cell right>{usd(l.amountCents)}</Cell>
            </tr>
          ))}
          {(
            [
              ['Freight', q.shippingCents],
              [salesTaxAt(datacenter.site(q.siteId)?.regionId ?? 'home').name, q.taxCents],
              ['Total', q.totalCents]
            ] as const
          ).map(([label, cents]) => (
            <tr key={label} className={label === 'Total' ? 'font-medium' : undefined}>
              <Cell className='text-[#e6e6f0]!'>{label}</Cell>
              <Cell />
              <Cell />
              <Cell right className='text-[#e6e6f0]!'>
                {usd(cents)}
              </Cell>
            </tr>
          ))}
        </Table>
        <p className='text-[#9fa0ab]'>
          {q.vendor}. {q.leadDays} days until delivery. Valid until {dateOnly(q.validUntil)}.{' '}
          {q.depositShare < 1
            ? `${usd(due)} now, ${usd(q.totalCents - due)} before it ships. If that payment fails for 12 days the order is canceled with a 20% restocking fee.`
            : 'Paid in full now.'}
        </p>
        <Pay value={source} onChange={(next) => (setSource(next), setError(null))} />
        {error && <Note tone='error'>{error}</Note>}
      </div>
    </Modal>
  );
}

function InstallDialog({
  site,
  item,
  onClose
}: {
  site: Site;
  item: StockItem;
  onClose: () => void;
}): React.JSX.Element {
  const frames = useStock().filter((s) => s.kind === 'chassis');
  const slotsOf = (id: string): number =>
    datacenter.catalogue().find((m) => m.id === frames.find((f) => f.id === id)?.modelId)?.slots ?? 0;
  const [chassisId, setChassisId] = useState(frames[0]?.id ?? '');
  const [gpuCount, setGpuCount] = useState(
    String(Math.min(item.quantity, slotsOf(frames[0]?.id ?? '') || 1))
  );
  const [name, setName] = useState(() =>
    freeHostname([
      ...datacenter.nodes().map((n) => n.name),
      ...datacenter.workOrders({ open: true }).map((w) => w.title)
    ])
  );
  const [crew, setCrew] = useState<Crew>(site.kind === 'home' ? 'self' : 'contractor');
  const [source, setSource] = useState<PaySource | null>(site.payWith);
  const [error, setError] = useState<string | null>(null);
  const loose = item.kind === 'gpu';
  const install = (): void => {
    const result = datacenter.install({
      siteId: site.id,
      stockId: item.id,
      chassisId: loose ? chassisId || undefined : undefined,
      gpuCount: loose ? Number(gpuCount) : undefined,
      name,
      crew,
      source: source ?? undefined
    });
    if (!result.ok) return setError(result.message);
    toast(`${result.order.title}: ${dateTime(result.order.startsAt ?? result.order.createdAt)}`);
    onClose();
  };
  return (
    <Modal
      open
      onClose={onClose}
      title={`Install ${item.title}`}
      footer={
        <>
          <Button onClick={onClose}>Cancel</Button>
          <Button tone='primary' onClick={install}>
            Schedule installation
          </Button>
        </>
      }
    >
      <div className='grid grid-cols-1 gap-4'>
        {item.location !== site.id && (
          <Note>
            This is not at {site.name} yet. Shipping it there takes two days and is added to the bill.
          </Note>
        )}
        {loose && (
          <div className='grid grid-cols-[1fr_110px] gap-3'>
            <Field label='Into' hint={frames.length ? undefined : 'Buy a barebone server first.'}>
              <Select value={chassisId} onChange={(e) => setChassisId(e.target.value)}>
                {frames.length === 0 && <option value=''>No barebone in stock</option>}
                {frames.map((f) => (
                  <option key={f.id} value={f.id}>
                    {f.title} ({slotsOf(f.id)} slots)
                  </option>
                ))}
              </Select>
            </Field>
            <Field label='Cards'>
              <Input
                inputMode='numeric'
                value={gpuCount}
                onChange={(e) => setGpuCount(e.target.value.replace(/\D/g, ''))}
              />
            </Field>
          </div>
        )}
        <Field label='Hostname'>
          <Input
            name='hostname'
            value={name}
            maxLength={30}
            onChange={(e) => setName(e.target.value.replace(/[^\w.-]/g, '-'))}
          />
        </Field>
        <CrewPicker siteId={site.id} value={crew} onChange={setCrew} />
        <Pay value={source} onChange={(next) => (setSource(next), setError(null))} />
        {error && <Note tone='error'>{error}</Note>}
      </div>
    </Modal>
  );
}

function SellDialog({ item, onClose }: { item: StockItem; onClose: () => void }): React.JSX.Element {
  const [quantity, setQuantity] = useState(String(item.quantity));
  const [to, setTo] = useState('');
  const [error, setError] = useState<string | null>(null);
  const unit = datacenter.resaleCents(item.id);
  const sell = (): void => {
    const result = datacenter.sell(item.id, Number(quantity), to);
    if (!result.ok) return setError(result.message ?? 'The sale did not go through.');
    toast(result.message ?? 'Sold');
    onClose();
  };
  return (
    <Modal
      open
      onClose={onClose}
      title={`Sell ${item.title}`}
      footer={
        <>
          <Button onClick={onClose}>Keep it</Button>
          <Button tone='danger' onClick={sell}>
            Sell for {usd(unit * (Number(quantity) || 0))}
          </Button>
        </>
      }
    >
      <div className='grid grid-cols-1 gap-4 text-[13px]'>
        <p>
          The broker offers {usd(unit)} per unit. It cost you {usd(item.unitCostCents)}.
        </p>
        <Field label={`Quantity (of ${item.quantity})`}>
          <Input
            inputMode='numeric'
            value={quantity}
            onChange={(e) => setQuantity(e.target.value.replace(/\D/g, ''))}
          />
        </Field>
        <PayoutSelect value={to} onChange={setTo} />
        {error && <Note tone='error'>{error}</Note>}
      </div>
    </Modal>
  );
}

function SparesDialog({ site, onClose }: { site: Site; onClose: () => void }): React.JSX.Element {
  const parts = datacenter.spareParts();
  const cards = SKUS.filter((s) => s.usedUsd > 0);
  const [part, setPart] = useState<string>(parts[0]?.kind ?? 'gpu');
  const [skuId, setSkuId] = useState(cards[0]?.id ?? '');
  const [quantity, setQuantity] = useState('1');
  const [source, setSource] = useState<PaySource | null>(site.payWith);
  const [error, setError] = useState<string | null>(null);
  const chosen = parts.find((p) => p.kind === part);
  const unit = chosen?.unitCents;
  const buy = (): void => {
    if (!source) return setError('Choose how to pay.');
    const result = datacenter.buySpares({
      siteId: site.id,
      kind: part as StockItem['kind'],
      skuId: part === 'gpu' ? skuId : undefined,
      quantity: Number(quantity),
      source
    });
    if (!result.ok) return setError(result.message ?? 'The order did not go through.');
    toast('Ordered. Delivery in two to three days.');
    onClose();
  };
  return (
    <Modal
      open
      onClose={onClose}
      title='Buy spare parts'
      footer={
        <>
          <Button onClick={onClose}>Cancel</Button>
          <Button tone='primary' disabled={!Number(quantity)} onClick={buy}>
            Buy{unit ? ` for ${usd(unit * (Number(quantity) || 0))}` : ''}
          </Button>
        </>
      }
    >
      <div className='grid grid-cols-1 gap-4'>
        <div className='grid grid-cols-[1fr_90px] gap-3'>
          <Field label='Part'>
            <Select value={part} onChange={(e) => setPart(e.target.value)}>
              {parts.map((p) => (
                <option key={p.kind} value={p.kind}>
                  {p.title}, {usd(p.unitCents)}
                </option>
              ))}
              <option value='gpu'>Graphics card</option>
            </Select>
          </Field>
          <Field label='Quantity'>
            <Input
              inputMode='numeric'
              value={quantity}
              onChange={(e) => setQuantity(e.target.value.replace(/\D/g, ''))}
            />
          </Field>
        </div>
        {part === 'gpu' && (
          <Field label='Model' hint='Charged at the list or street price, whichever is higher.'>
            <Select value={skuId} onChange={(e) => setSkuId(e.target.value)}>
              {cards.map((s) => (
                <option key={s.id} value={s.id}>
                  {s.name}
                </option>
              ))}
            </Select>
          </Field>
        )}
        <Pay value={source} onChange={(next) => (setSource(next), setError(null))} />
        {error && <Note tone='error'>{error}</Note>}
      </div>
    </Modal>
  );
}

function Stock({ site }: { site: Site }): React.JSX.Element {
  const items = useStock().filter((s) => s.location === site.id || s.location === 'home');
  const [installing, setInstalling] = useState<StockItem | null>(null);
  const [selling, setSelling] = useState<StockItem | null>(null);
  const [buying, setBuying] = useState(false);
  return (
    <Panel
      title='Stock and spares'
      flush
      actions={
        <Button small disabled={site.status !== 'active'} onClick={() => setBuying(true)}>
          Buy spares
        </Button>
      }
    >
      {items.length ? (
        <Table head={['Item', 'Where', 'Condition', 'Warranty', 'Cost', 'Quantity', '']} right={[4, 5, 6]}>
          {items.map((s) => (
            <tr key={s.id}>
              <Cell className='text-[#e6e6f0]!'>{s.title}</Cell>
              <Cell>{s.location === 'home' && site.kind !== 'home' ? 'At home' : 'On site'}</Cell>
              <Cell>{s.used ? 'Used' : 'New'}</Cell>
              <Cell>{s.warrantyUntil ? `until ${dateOnly(s.warrantyUntil)}` : '-'}</Cell>
              <Cell right>{usd(s.unitCostCents)}</Cell>
              <Cell right>{s.quantity}</Cell>
              <Cell right>
                <span className='inline-flex gap-1.5'>
                  {(s.kind === 'server' || s.kind === 'gpu') && (
                    <Button
                      small
                      tone='primary'
                      disabled={site.status !== 'active'}
                      onClick={() => setInstalling(s)}
                    >
                      Install
                    </Button>
                  )}
                  <Button small onClick={() => setSelling(s)}>
                    Sell
                  </Button>
                </span>
              </Cell>
            </tr>
          ))}
        </Table>
      ) : (
        <Empty>Nothing in storage. Cards bought in a shop arrive at your home and show up here too.</Empty>
      )}
      {installing && <InstallDialog site={site} item={installing} onClose={() => setInstalling(null)} />}
      {selling && <SellDialog item={selling} onClose={() => setSelling(null)} />}
      {buying && <SparesDialog site={site} onClose={() => setBuying(false)} />}
    </Panel>
  );
}

export function Hardware({ site }: { site: Site }): React.JSX.Element {
  const now = useNow(MINUTE);
  const quotes = useQuotes().filter((q) => q.siteId === site.id && q.status !== 'ordered');
  const orders = useHardwareOrders().filter((o) => o.siteId === site.id);
  const [ordering, setOrdering] = useState<HardwareQuote | null>(null);
  const summary = (lines: HardwareQuote['lines']): string =>
    lines.map((l) => `${l.quantity}x ${l.name}`).join(', ');
  return (
    <div className='grid grid-cols-1 gap-2'>
      <Stock site={site} />
      {quotes.length > 0 && (
        <Panel title='Quotes' flush>
          <Table head={['Number', 'Items', 'Status', 'Lead time', 'Total', '']} right={[4, 5]}>
            {quotes.map((q) => {
              const expired = q.status === 'expired' || now > q.validUntil;
              return (
                <tr key={q.id}>
                  <Cell>{q.number}</Cell>
                  <Cell className='max-w-72 truncate'>{summary(q.lines)}</Cell>
                  <Cell>
                    {q.status === 'requested'
                      ? `Answer expected ${dateTime(q.readyAt)}`
                      : expired
                        ? 'Expired'
                        : `Valid until ${dateOnly(q.validUntil)}`}
                  </Cell>
                  <Cell>{q.status === 'requested' ? '-' : `${q.leadDays} days`}</Cell>
                  <Cell right>{q.status === 'requested' ? '-' : usd(q.totalCents)}</Cell>
                  <Cell right>
                    {q.status === 'open' && !expired && (
                      <Button small tone='primary' onClick={() => setOrdering(q)}>
                        Review
                      </Button>
                    )}
                  </Cell>
                </tr>
              );
            })}
          </Table>
        </Panel>
      )}
      {orders.length > 0 && (
        <Panel title='Orders' flush>
          <Table head={['Number', 'Items', 'Status', 'Ships', 'Arrives', 'Paid', 'Total']} right={[5, 6]}>
            {orders.map((o) => (
              <tr key={o.id}>
                <Cell>{o.number}</Cell>
                <Cell className='max-w-72 truncate'>{summary(o.lines)}</Cell>
                <Cell>
                  <Badge colour={ORDER[o.status].colour}>{ORDER[o.status].label}</Badge>
                </Cell>
                <Cell>{dateOnly(o.shipsAt)}</Cell>
                <Cell>{dateOnly(o.arrivesAt)}</Cell>
                <Cell right>{usd(o.paidCents)}</Cell>
                <Cell right>{usd(o.totalCents)}</Cell>
              </tr>
            ))}
          </Table>
          {orders.some((o) => o.status === 'awaiting_payment') && (
            <div className='p-3'>
              <Note tone='error'>
                The balance of an order could not be collected. The vendor tries again every three days; make
                sure the method used for the order is funded.
              </Note>
            </div>
          )}
        </Panel>
      )}
      <Catalogue site={site} />
      {ordering && <OrderDialog quote={ordering} onClose={() => setOrdering(null)} />}
    </div>
  );
}
