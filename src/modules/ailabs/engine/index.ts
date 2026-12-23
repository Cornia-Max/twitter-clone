import { bus } from '@/kernel/bus';
import { clock, DAY, MINUTE } from '@/kernel/clock';
import { provide, tryService } from '@/kernel/services';
import { contributeBrief } from '@/world/brief';
import { startPlans } from './chat/plans';
import { startDesks } from './desks';
import { anthropicApi } from './dev/anthropic-api';
import { geminiApi } from './dev/gemini-api';
import { openaiApi } from './dev/openai-api';
import { startGrants } from './grants';
import { startBuilding } from './inside/build';
import { startDoors } from './inside/doors';
import { carryOutAll, startSiteWork } from './inside/change';
import { startOpening } from './inside/open';
import { startLaunches } from './inside/launch';
import { startLeaks } from './inside/leak';
import { startWanted } from './inside/wanted';
import { startWays } from './inside/ways';
import { startTrials } from './inside/behaviour';
import { startPeople } from './people';
import { startAnswers } from './race/answer-back';
import { indexOf } from './race/capability';
import { catchUpWithLabs } from './race/doings';
import { startKnowledge } from './race/known';
import { labEntry } from './race/labs';
import { lookAtReality } from './race/reality';
import { watchNewcomers } from './race/newcomer';
import { planAll, startReleases } from './race/releases';
import { raceService } from './race/service';
import { liveModels } from './race/state';
import { startHeld } from './held';
import { announceTrouble, incidentsAt, outagesSince, PAGES, startStatus, troubleAt } from './status';
import { startTests, tidyLists } from './tests';
import { startOpened } from './tests/opened';
import type { ModuleDef } from '@/contracts/module';
import type { Unsubscribe } from '@/contracts/common';

/** The network belongs to a module that may start after this one. */
function startApis(): Unsubscribe {
  const stops: Unsubscribe[] = [];
  const serve = (): void => {
    const net = tryService('net');
    if (!net || stops.length > 1) return;
    stops.push(
      net.handle('api.anthropic.com', anthropicApi),
      net.handle('api.openai.com', openaiApi),
      net.handle('generativelanguage.googleapis.com', geminiApi)
    );
  };
  stops.push(bus.on('world.booted', serve));
  serve();
  return () => stops.splice(0).forEach((stop) => stop());
}

/** Who leads, what came out lately, what is down. */
function brief(): string[] {
  const now = clock.now();
  const models = liveModels();
  if (!models.length) return [];
  const best = models
    .filter(({ unmeasured }) => !unmeasured)
    .sort((a, b) => indexOf(b.capability) - indexOf(a.capability))
    .slice(0, 4);
  const fresh = models
    .filter((model) => now - model.releasedAt < 21 * DAY && (labEntry(model.labId)?.fame ?? 0) > 0.4)
    .slice(0, 6);
  const down = PAGES.flatMap(({ labId }) => troubleAt(labId) ?? []).filter(
    ({ impact }) => impact !== 'minor'
  );
  return [
    `Strongest AI models right now: ${best.map(({ name, labId }) => `${name} (${labEntry(labId)?.name})`).join(', ')}.`,
    ...(fresh.length
      ? [
          `Released in the last three weeks: ${fresh.map(({ name, labId }) => `${name} (${labEntry(labId)?.name})`).join(', ')}.`
        ]
      : []),
    ...down.map(({ title, from }) => `${title} since ${new Date(from).toUTCString()}.`)
  ];
}

export function start(): () => void {
  provide('race', raceService);
  provide('status', { incidents: incidentsAt, outages: outagesSince });
  contributeBrief('ai_race', brief);
  startKnowledge();
  startStatus();
  startDoors();
  startWays();
  const stops = [
    startReleases(),
    watchNewcomers(),
    ...startTests(),
    ...startOpened(),
    startPlans(),
    startLaunches(),
    startLeaks(),
    ...startWanted(),
    startTrials(),
    ...startAnswers(),
    startSiteWork(),
    startOpening(carryOutAll),
    ...startBuilding(),
    startApis(),
    ...startDesks(),
    ...startGrants(),
    ...startHeld(),
    ...startPeople()
  ];
  return () => stops.forEach((stop) => stop());
}

export const ticks: ModuleDef['ticks'] = [
  {
    everyMs: MINUTE,
    run: () => {
      void lookAtReality().then(planAll);
      void catchUpWithLabs();
      announceTrouble();
      tidyLists();
    }
  }
];
export const catchUp: ModuleDef['catchUp'] = () => {
  void lookAtReality().then(planAll);
  announceTrouble();
  tidyLists();
};
