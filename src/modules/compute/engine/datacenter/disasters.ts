import { bus } from '@/kernel/bus';
import { clock, DAY, HOUR, MINUTE } from '@/kernel/clock';
import { clamp, hash, rng } from '@/kernel/rng';
import { tryService } from '@/kernel/services';
import { vfs } from '@/kernel/vfs';
import { rememberActor } from '@/world/actors';
import { currentCompany } from '@/world/company';
import { publishHeadline } from '@/world/headlines';
import { credit, resolveSource, usd } from '@/world/money';
import { persona } from '@/world/personas';
import { getPlayer } from '@/world/player';
import { handleSiteStrike, wipeVolume } from '../hazards/engine';
import { LEVEL } from '../hazards/impact';
import { alert, mails, span, when } from '../mail';
import { ownedNodes, setStatus } from '../machines';
import { dc, isOwned } from '../state';
import { onPlan, plan, simNow } from '../sim';
import { operatorOf, reinsure, siteById, UNPAID } from './sites';
import { nodeById, cancelWork } from './work-orders';
import { settleHealth } from './health';
import type { Hazard, Site } from '@/contracts/compute';
import type { Impact } from '../hazards/impact';
import type { Cents, Id, Ms } from '@/contracts/common';

declare module '../sim' {
  interface Plans {
    'insurance.pay': { siteId: Id; amountCents: Cents };
  }
}

const localHour = (at: Ms): number =>
  Number(
    new Intl.DateTimeFormat('en-US', {
      hour: 'numeric',
      hourCycle: 'h23',
      timeZone: getPlayer()?.home.timezone
    }).format(at)
  );

/** The night shift rings when it is bad; only while the player is actually there to hear it. */
function callOwner(site: Site, hazard: Hazard, impact: Impact, machineIds: Id[]): void {
  const at = simNow();
  if (clock.now() - at > 10 * MINUTE || site.kind === 'home') return;
  const hour = localHour(at);
  const night = hour >= 22 || hour < 7;
  if (!rng(`${hazard.id}:call`).chance(night ? 0.85 : 0.4)) return;
  const calls = tryService('calls');
  if (!calls) return;
  const base = persona(`noc:${site.id}`);
  const operator = operatorOf(site);
  const technician = rememberActor({
    ...base,
    id: `noc_${site.id}`,
    occupation: `night shift technician at ${operator}`,
    headline: `NOC technician, ${operator}`,
    interests: ['data centers', 'generators', 'coffee'],
    voice: 'calm, short sentences, facts first, a bit tired',
    traits: { ...base.traits, techSavvy: 0.9, temper: 0.2 }
  });
  calls.ring({
    actorId: technician.id,
    situation: `You call the owner of the equipment at ${site.name} because of trouble on site. ${hazard.title}: ${impact.reason}. ${machineIds.length} of their servers are ${impact.status}. Expected to last about ${span(impact.durationMs)}. You can explain what happened, what your crew is doing, and take instructions (shut down gracefully, send remote hands, wait). You cannot promise compensation.`,
    opening: `Hi, this is ${technician.name.split(' ')[0]} from the ${operator} operations center. Sorry to call ${night ? 'at this hour' : 'unannounced'}. We have a problem at your site.`
  });
}

handleSiteStrike((hazard, siteId, machineIds, impact) => {
  const site = siteById(siteId);
  if (!site) return;
  const at = simNow();
  if (hazard.kind === 'maintenance') {
    alert({
      from: 'datacenter',
      title: `Maintenance started at ${site.name}`,
      body: `${machineIds.length} servers are down for ${span(impact.durationMs)}.`,
      path: `/site/${siteId}`,
      group: `dc:${siteId}`
    });
    return;
  }
  const count = `${machineIds.length} ${machineIds.length === 1 ? 'server' : 'servers'}`;
  alert({
    from: 'datacenter',
    title: `${site.name}: ${impact.reason}`,
    body: `${count} ${impact.status}. ${hazard.title}.`,
    path: `/site/${siteId}`,
    group: `dc:${siteId}`
  });
  if (site.kind !== 'home')
    mails.site(
      operatorOf(site),
      `Incident at ${site.name}: ${impact.reason}`,
      [
        `${hazard.title}. ${impact.reason}. This affects ${count} of yours.`,
        [
          ['Began', when(at)],
          ['Estimated duration', span(impact.durationMs)],
          [
            'Status',
            impact.status === 'degraded'
              ? 'Running with reduced performance'
              : 'No power or network to the equipment'
          ]
        ],
        'We will keep you posted.'
      ],
      true
    );
  if (LEVEL[hazard.severity] >= 1 || impact.damaged) callOwner(site, hazard, impact, machineIds);

  let lost: Cents = 0;
  if (impact.damaged) {
    const destroyed = machineIds.filter((id) =>
      rng(`${hazard.id}:destroyed:${id}`).chance(LEVEL[hazard.severity] >= 3 ? 0.7 : 0.3)
    );
    for (const id of machineIds) {
      const node = nodeById(id);
      if (!node) continue;
      if (destroyed.includes(id)) {
        lost += node.costCents;
        setStatus(id, 'terminated', 'Destroyed');
        void vfs.removeVolume(node.volume).catch(() => undefined);
      } else if (rng(`${hazard.id}:disk:${id}`).chance(0.4)) wipeVolume(node);
    }
    const cover = site.insurance;
    if (lost && cover) {
      const payout = Math.max(0, Math.min(lost, cover.insuredCents) - cover.deductibleCents);
      plan(
        'insurance.pay',
        { siteId, amountCents: payout },
        at + (12 + (hash(hazard.id) % 14)) * DAY,
        `claim:${hazard.id}:${siteId}`
      );
      mails.site('Commercial Property Insurance', `Claim opened: ${site.name}`, [
        `We received a report of damage at ${site.name}. An adjuster will visit the site.`,
        [
          ['Equipment lost', `${destroyed.length} servers, ${usd(lost)}`],
          ['Deductible', usd(cover.deductibleCents)]
        ],
        'Most claims are settled within two to four weeks.'
      ]);
    } else if (lost)
      mails.site(
        operatorOf(site),
        `Damage report: ${site.name}`,
        [
          `${destroyed.length} of your servers were destroyed. Our records show no insurance for your equipment; the building policy does not cover it.`
        ],
        true
      );
    reinsure(siteId);
  }

  const company = currentCompany();
  const importance = clamp(0.015 + Math.log10(1 + machineIds.length) * 0.05 + (lost ? 0.05 : 0), 0, 0.3);
  if (company && (impact.durationMs > 2 * HOUR || lost))
    publishHeadline({
      title: `Servers of ${company.name} go down in ${site.name}`,
      facts: `${hazard.title}. ${impact.reason}. ${count} affected, expected for ${span(impact.durationMs)}.${lost ? ` Equipment worth ${usd(lost)} was destroyed.` : ''}`,
      kind: 'outage',
      about: 'player',
      importance,
      tags: ['outage', 'data center', company.name],
      at
    });
});

onPlan('insurance.pay', ({ siteId, amountCents }, at) => {
  const site = siteById(siteId);
  const source = site?.payWith;
  if (!site || !source || amountCents <= 0) return;
  const accountId = 'accountId' in source ? source.accountId : resolveSource(source).account?.id;
  if (!accountId) return;
  credit({
    accountId,
    amountCents,
    merchant: 'Commercial Property Insurance',
    memo: `Claim ${site.name}`,
    category: 'income',
    ref: `site:${siteId}`,
    at
  });
  mails.site('Commercial Property Insurance', `Claim settled: ${site.name}`, [
    `We have paid ${usd(amountCents)} to your account ending the claim for ${site.name}.`
  ]);
});

/** Nodes that left for good drop their open work; cabinets that get their power back boot what is healthy. */
export const watchSites = (): (() => void)[] => [
  bus.on('datacenter.site', ({ site, event }) => {
    if (event === 'restored')
      for (const node of ownedNodes(site.id)) if (node.statusReason === UNPAID) settleHealth(node.id);
  }),
  bus.on('machine.status', ({ machine }) => {
    if (!isOwned(machine) || machine.status !== 'terminated') return;
    for (const order of Object.values(dc.get().work))
      if (order.machineId === machine.id && !['done', 'canceled'].includes(order.status))
        cancelWork(order.id);
  })
];
