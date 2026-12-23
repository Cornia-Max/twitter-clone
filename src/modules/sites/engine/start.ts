import { bus } from '@/kernel/bus';
import { DAY, HOUR, MINUTE } from '@/kernel/clock';
import { chaos } from '@/kernel/rng';
import { cancelTask, onTask, schedule, waitedFor } from '@/kernel/scheduler';
import { provide, tryService } from '@/kernel/services';
import { getActor } from '@/world/actors';
import { currentCompany } from '@/world/company';
import { controls, holdingOf } from '@/world/holdings';
import { findOrg, orgActor } from '@/world/orgs';
import { grantPowers } from '@/world/powers';
import {
  mayChange,
  pagesOn,
  placeOf,
  removePage,
  siteOf,
  sites,
  undoForAgreement,
  undoSiteChange
} from '@/world/sites';
import { standIn } from './front';
import { look } from './look';
import { drawLogo, openSite } from './invented/identity';
import { submitForm, visit } from './invented/visit';
import { announce, change, changeBroke, putOnFront, redo, whileAwake } from './orders';
import { websitePowers } from './powers';
import type { Id, Ms, Unsubscribe } from '@/contracts/common';
import type { LabModel, OpenLicense } from '@/contracts/race';
import type { Headline } from '@/world/headlines';

declare module '@/kernel/scheduler' {
  interface TaskMap {
    'sites.release': { model: LabModel };
    /** The page with the models and prices of a lab gets a new line. */
    'sites.prices': { model: LabModel };
    'sites.owner': { companyId: Id };
  }
}

/** What happens to an organisation and would be on its own website the same day. */
const OWN_NEWS: Headline['kind'][] = [
  'outage',
  'incident',
  'product_launch',
  'model_release',
  'legal',
  'layoff',
  'funding'
];
const RETRY = 20 * MINUTE;

const LICENCES: Record<OpenLicense, string> = {
  'apache-2.0': 'Apache 2.0',
  mit: 'MIT licence',
  own: 'under its own licence',
  research: 'for research only'
};

/** The lab behind a model of this world, as somebody with a website. */
function labOf({ labId }: LabModel): { id: Id; host: string } | undefined {
  const lab = tryService('race')
    ?.labs()
    .find(({ id }) => id === labId);
  const org = lab && ((lab.xHandle && findOrg(lab.xHandle)) || findOrg(lab.name));
  if (!org) return undefined;
  const { id } = orgActor(org);
  return mayChange(id, org.domain) === true ? { id, host: org.domain } : undefined;
}

async function announceModel(model: LabModel, at: Ms): Promise<void> {
  const lab = labOf(model);
  if (!lab) return;
  // Whoever decided on the release may have written the page already.
  const told = pagesOn(lab.host).some(
    ({ title, body, publishedAt }) =>
      publishedAt > model.releasedAt - DAY &&
      `${title}\n${body}`.toLowerCase().includes(model.name.toLowerCase())
  );
  if (told) return;
  const facts = [
    `${model.name} is available today.`,
    model.blurb,
    `Context window: ${model.contextLength.toLocaleString('en-US')} tokens.`,
    model.params &&
      `${(model.params / 1e9).toLocaleString('en-US', { maximumFractionDigits: 1 })} billion parameters.`,
    `API price: $${model.inputPerMUsd} per million input tokens, $${model.outputPerMUsd} per million output tokens.`,
    model.openWeights
      ? `The weights are open${model.license ? ` (${LICENCES[model.license]})` : ''}.`
      : 'Available through the API; no weights are published.'
  ];
  await announce({
    host: lab.host,
    byId: lab.id,
    brief: `Announce the model.\n${facts.filter(Boolean).join('\n')}`,
    kind: 'product',
    // A visitor looks here first, also after weeks that went by in a minute.
    lane: 'react',
    at
  });
}

/** Where the labs keep their list of models and prices, as pages that can be shown here. */
const PRICES: Record<Id, string> = {
  anthropic: 'platform.claude.com/docs/en/about-claude/pricing',
  deepseek: 'api-docs.deepseek.com/quick_start/pricing',
  google: 'aistudio.google.com/docs/pricing',
  mistral: 'docs.mistral.ai/getting-started/models',
  moonshot: 'platform.moonshot.ai/docs/pricing/chat',
  openai: 'platform.openai.com/docs/pricing',
  xai: 'docs.x.ai/docs/models',
  zai: 'docs.z.ai/guides/overview/pricing'
};
const pricesBrief = (name: string): string => `${name} is out. This page lists`;

async function addToPrices(model: LabModel): Promise<void> {
  const page = PRICES[model.labId];
  if (!page || !tryService('race')?.model(model.id)) return;
  const { host, path } = placeOf(page);
  const org = findOrg(host);
  const byId = org && orgActor(org).id;
  if (!byId || mayChange(byId, host, path) !== true) return;
  await change({
    host,
    path,
    byId,
    brief: `${pricesBrief(model.name)} our models with their prices: put it first there, as an entry of its own in the form the others have (a column or a row of the table, or a section), and leave the other models as they are.\nName: ${model.name}. Name in the API: ${model.id.split('/').pop()}. Context length: ${model.contextLength.toLocaleString('en-US')} tokens. Price per million tokens: input $${model.inputPerMUsd}, output $${model.outputPerMUsd}, the same at every hour. In a table that has a column for each model, give it a cell in every row. Whatever else the table asks for and is not said here gets a dash.`,
    lane: 'ambient',
    thereOnly: true,
    quiet: true
  });
}

/** The story of this model was taken back: nothing of it stays on the site of its maker. */
function withdraw(model: LabModel): void {
  const lab = labOf(model);
  cancelTask(`sites.release:${model.id}`);
  cancelTask(`sites.prices:${model.id}`);
  for (const { id, endedAt, brief } of sites.get().changes)
    if (!endedAt && brief?.startsWith(pricesBrief(model.name))) undoSiteChange(id);
  if (!lab) return;
  for (const { url, title, publishedAt } of pagesOn(lab.host)) {
    if (publishedAt < model.releasedAt || !title.toLowerCase().includes(model.name.toLowerCase())) continue;
    for (const change of sites.get().changes)
      if (change.pageUrl === url && !change.endedAt) undoSiteChange(change.id);
    cancelTask(`sites.front:${url}`);
    removePage(url);
  }
}

async function newOwner(companyId: Id): Promise<void> {
  const host = siteOf(companyId);
  const holding = holdingOf(companyId);
  if (!host || !holding || !controls(companyId)) return;
  const buyer = currentCompany();
  if (!buyer || mayChange(companyId, host) !== true) return;
  await change({
    host,
    byId: companyId,
    brief: `${holding.name} now belongs to ${buyer.name}. Say so quietly where this site names itself: "Part of ${buyer.name}" or "A ${buyer.name} company" next to the logo, in the line above the header or in the footer, whichever suits the site.${buyer.domain ? ` Link: https://${buyer.domain}` : ''}`,
    images: buyer.logoUrl ? [{ url: buyer.logoUrl, alt: buyer.name }] : undefined,
    lane: 'ambient'
  });
}

export function start(): Unsubscribe[] {
  provide('sites', { change, standIn, look, announce, visit, submitForm, drawLogo, openSite });
  return [
    grantPowers('sites', websitePowers),
    onTask('sites.front', async ({ url, teaser }) => {
      const result = await whileAwake(() => putOnFront(url, teaser), RETRY);
      if (result) return result;
    }),
    onTask('sites.redo', async ({ id }) => {
      const result = await whileAwake(() => redo(id), HOUR);
      if (result) return result;
    }),
    onTask('sites.release', async ({ model }, task) => {
      // Several weeks can go by within one skip, and the page still belongs on the site.
      if (waitedFor(task) > 60 * DAY) return;
      const at = Math.min(task.at, model.releasedAt + HOUR);
      const result = await whileAwake(() => announceModel(model, at), RETRY);
      if (result) return result;
    }),
    onTask('sites.prices', async ({ model }, task) => {
      if (waitedFor(task) > 60 * DAY) return;
      const result = await whileAwake(() => addToPrices(model), HOUR);
      if (result) return result;
    }),
    onTask('sites.owner', async ({ companyId }) => {
      const result = await whileAwake(() => newOwner(companyId), RETRY);
      if (result) return result;
    }),
    bus.on('site.outdated', ({ changeId }) => changeBroke(changeId)),
    bus.on('race.release', (model) => {
      if (model.provenance !== 'simulated' || model.labId === 'player') return;
      schedule(
        'sites.release',
        { model },
        { in: chaos.float(2, 12) * MINUTE, key: `sites.release:${model.id}` }
      );
      if (PRICES[model.labId])
        schedule(
          'sites.prices',
          { model },
          { in: chaos.float(12, 40) * MINUTE, key: `sites.prices:${model.id}` }
        );
    }),
    bus.on('race.unsaid', withdraw),
    bus.on('holding.changed', ({ holding, previousShare }) => {
      if (holding.control && !holding.seat && previousShare < 0.5)
        schedule(
          'sites.owner',
          { companyId: holding.companyId },
          { in: chaos.float(1, 20) * HOUR, key: `sites.owner:${holding.companyId}` }
        );
    }),
    // A contract that is over takes down what it had put up, whoever was party to it.
    bus.on('agreement.changed', ({ agreement }) => {
      if (/^(terminated|expired|completed|breached)$/.test(agreement.status)) undoForAgreement(agreement.id);
    }),
    bus.on('headline', ({ id, actorId, kind, about, title, facts, importance }) => {
      const actor = actorId ? getActor(actorId) : undefined;
      const host = actor && siteOf(actor.id);
      if (!actor?.simulatable || !host || about === 'player' || importance < 0.2) return;
      if (!OWN_NEWS.includes(kind) || mayChange(actor.id, host) !== true) return;
      tryService('agency')?.stir({
        actorIds: [actor.id],
        about: `${facts.includes(title) ? facts : `${title}. ${facts}`} Your own website ${host} says nothing about it yet.`,
        within: 6 * HOUR,
        because: id
      });
    })
  ];
}
