import { useState } from 'react';
import { DAY, MINUTE, useNow } from '@/kernel/clock';
import { tryService } from '@/kernel/services';
import { openUrl, toast } from '@/os/api';
import { usd } from '@/world/money';
import { datacenter } from '../../engine';
import { equipmentValue, premiumRate } from '../../engine/datacenter/sites';
import { dateOnly } from '../shared/labels';
import { holdingOfSite, useBook } from './building/use';
import { Button, Empty, Modal, Note, Panel } from './kit';
import { Pay } from './pay';
import type { ReactNode } from 'react';
import type { OwnedNode, Site, SiteUpgradeKind } from '@/contracts/compute';
import type { PaySource } from '@/contracts/money';

type Option = ReturnType<typeof datacenter.upgradeOptions>[number];

function UpgradeDialog({
  site,
  option,
  onClose
}: {
  site: Site;
  option: Option;
  onClose: () => void;
}): React.JSX.Element {
  const [source, setSource] = useState<PaySource | null>(site.payWith);
  const [error, setError] = useState<string | null>(null);
  const buy = (): void => {
    if (!source) return setError('Choose how to pay.');
    const result = datacenter.upgrade(site.id, option.kind, source);
    if (!result.ok) return setError(result.message ?? 'The order did not go through.');
    toast(`Ordered. Ready in ${option.leadDays} days.`);
    onClose();
  };
  return (
    <Modal
      open
      onClose={onClose}
      title={option.title}
      footer={
        <>
          <Button onClick={onClose}>Cancel</Button>
          <Button tone='primary' onClick={buy}>
            Order for {usd(option.costCents)}
          </Button>
        </>
      }
    >
      <div className='grid grid-cols-1 gap-4 text-[13px]'>
        <p>
          {option.effect}. In service {option.leadDays} days after the order.
        </p>
        <Pay value={source} onChange={(next) => (setSource(next), setError(null))} />
        {error && <Note tone='error'>{error}</Note>}
      </div>
    </Modal>
  );
}

function CloseDialog({
  site,
  onClose,
  go
}: {
  site: Site;
  onClose: () => void;
  go: (to: string) => void;
}): React.JSX.Element {
  const now = useNow(MINUTE);
  const [error, setError] = useState<string | null>(null);
  const months = Math.min(12, Math.max(0, (site.termEndsAt - now) / (30.4 * DAY)));
  const fee = Math.round(site.monthlyCents * months);
  const close = (): void => {
    const result = datacenter.close(site.id);
    if (!result.ok) return setError(result.message ?? 'The site cannot be closed.');
    toast(`${site.name} is closed`);
    go('/');
  };
  return (
    <Modal
      open
      onClose={onClose}
      title={`Give up ${site.name}`}
      footer={
        <>
          <Button onClick={onClose}>Keep the site</Button>
          <Button tone='danger' onClick={close}>
            {fee ? `Pay ${usd(fee)} and close` : 'Close the site'}
          </Button>
        </>
      }
    >
      <div className='grid grid-cols-1 gap-3 text-[13px]'>
        <Note tone='warning'>
          {fee
            ? `The agreement runs until ${dateOnly(site.termEndsAt)}. Leaving now costs ${usd(fee)}.`
            : 'What you paid for the site is not refunded.'}
        </Note>
        {error && <Note tone='error'>{error}</Note>}
      </div>
    </Modal>
  );
}

const Row = ({
  title,
  children,
  action
}: {
  title: string;
  children: ReactNode;
  action: ReactNode;
}): React.JSX.Element => (
  <li className='flex flex-wrap items-center justify-between gap-x-6 gap-y-2 border-t border-[#25272d] px-3 py-2.5'>
    <div className='min-w-0 flex-1 basis-64 text-[13px]'>
      <p className='text-[#e6e6f0]'>{title}</p>
      <p className='text-xs leading-5 text-[#8e8f9a]'>{children}</p>
    </div>
    {action}
  </li>
);

export function SiteSettings({
  site,
  nodes,
  go
}: {
  site: Site;
  nodes: OwnedNode[];
  go: (to: string) => void;
}): React.JSX.Element {
  const now = useNow(MINUTE);
  const [buying, setBuying] = useState<Option | null>(null);
  const holding = holdingOfSite(useBook(), site.id);
  const [closing, setClosing] = useState(false);
  // What stands at home belongs to the contents policy of the home, with an insurer of that country.
  const household = site.kind === 'home' && !site.insurance ? tryService('local')?.insurer?.() : undefined;
  const options = datacenter.upgradeOptions(site.id);
  const pending = (kind: SiteUpgradeKind): number | undefined =>
    site.upgrades.find((u) => u.kind === kind && u.readyAt > now)?.readyAt;
  const value = equipmentValue(site.id);
  const premium = Math.max(4500, Math.round((value * premiumRate(site.regionId)) / 12));
  return (
    <div className='grid grid-cols-1 gap-2'>
      <div className='grid grid-cols-1 items-start gap-2 @3xl:grid-cols-2'>
        <Panel title='Payment method for invoices'>
          <Pay value={site.payWith} onChange={(source) => source && datacenter.setPayment(site.id, source)} />
        </Panel>
        <Panel title='Protection' flush>
          <ul>
            {household ? (
              <Row
                title={`Contents insurance, ${household.name}`}
                action={
                  <Button
                    small
                    onClick={() =>
                      openUrl(`${household.website}/account/${household.insured ? 'support' : 'policy'}`)
                    }
                  >
                    {household.insured ? 'Claim' : 'Insure'}
                  </Button>
                }
              >
                {household.insured
                  ? 'Servers at home are covered by your contents policy, up to its limit.'
                  : nodes.length
                    ? `Not insured. Storm, fire, theft and flood damage to ${usd(value)} of servers would be yours.`
                    : 'Your home has no contents policy yet.'}
              </Row>
            ) : (
              <Row
                title='Equipment insurance'
                action={
                  <Button
                    small
                    disabled={!site.insurance && !nodes.length}
                    onClick={() => datacenter.setInsurance(site.id, !site.insurance)}
                  >
                    {site.insurance ? 'Cancel' : 'Insure'}
                  </Button>
                }
              >
                {site.insurance
                  ? `${usd(site.insurance.insuredCents)} insured for ${usd(site.insurance.monthlyCents)} a month, ${usd(site.insurance.deductibleCents)} deductible, since ${dateOnly(site.insurance.since)}.`
                  : nodes.length
                    ? `Not insured. Storm, fire and flood damage to ${usd(value)} of servers would be yours. ${usd(premium)} a month here.`
                    : 'There are no servers to insure yet.'}
              </Row>
            )}
            <Row
              title='Preventive maintenance'
              action={
                <Button
                  small
                  disabled={site.status === 'building'}
                  onClick={() => datacenter.setPreventive(site.id, !site.preventive)}
                >
                  {site.preventive ? 'Stop' : 'Start'}
                </Button>
              }
            >
              {site.preventive
                ? `Every quarter. Next inspection planned around ${dateOnly(site.preventive.nextAt)}, ${site.preventive.hours} hours of downtime.`
                : 'A quarterly inspection for $145 per server means fewer failures and two hours of planned downtime.'}
            </Row>
          </ul>
        </Panel>
      </div>
      <Panel title='Upgrades' flush>
        {options.length || site.upgrades.length ? (
          <ul>
            {options.map((o) => {
              const readyAt = pending(o.kind);
              return (
                <Row
                  key={o.kind}
                  title={o.title}
                  action={
                    <Button
                      small
                      disabled={!!readyAt || site.status === 'building'}
                      onClick={() => setBuying(o)}
                    >
                      {readyAt ? `Ready ${dateOnly(readyAt)}` : usd(o.costCents)}
                    </Button>
                  }
                >
                  {o.effect}, {o.leadDays} days
                </Row>
              );
            })}
            {site.upgrades
              .filter((u) => u.readyAt <= now)
              .map((u) => (
                <li key={u.id} className='border-t border-[#25272d] px-3 py-2 text-xs text-[#8e8f9a]'>
                  {{ ups: 'UPS', generator: 'Generator', cooling: 'Cooling', fibre: 'Uplink' }[u.kind]} added{' '}
                  {dateOnly(u.readyAt)} for {usd(u.costCents)}
                </li>
              ))}
          </ul>
        ) : (
          <Empty>The operator runs power and cooling here. There is nothing left to add.</Empty>
        )}
      </Panel>
      <Panel title='Agreement' flush>
        <ul>
          <Row
            title={site.operator ?? site.name}
            action={
              holding ? (
                <Button small onClick={() => go(`/property/hall/${holding.id}`)}>
                  Building
                </Button>
              ) : (
                <Button small tone='danger' onClick={() => setClosing(true)}>
                  Close site
                </Button>
              )
            }
          >
            {holding
              ? `The hall stands in your own building. ${usd(site.monthlyCents)} a month for technicians, tests and spare parts. It ends when you sell the building or leave it.`
              : `Since ${dateOnly(site.createdAt)}${
                  site.monthlyCents
                    ? `, ${usd(site.monthlyCents)} a month, term ends ${dateOnly(site.termEndsAt)}`
                    : ', no monthly rent'
                }`}
          </Row>
        </ul>
      </Panel>
      {buying && <UpgradeDialog site={site} option={buying} onClose={() => setBuying(null)} />}
      {closing && <CloseDialog site={site} onClose={() => setClosing(false)} go={go} />}
    </div>
  );
}
