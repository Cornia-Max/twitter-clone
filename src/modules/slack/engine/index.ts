import { MINUTE } from '@/kernel/clock';
import { provide } from '@/kernel/services';
import { startActs } from './acts';
import { look, reportTo, startBots } from './bots';
import { startDms, writeAlone } from './dm';
import { startHandsRoom } from './hands';
import { startHuddles } from './huddle';
import { userOf } from './people';
import { startPlans } from './plan';
import { startPlayer } from './player';
import { startSetup, sync } from './setup';
import { lookAround, startTalk } from './talk';
import { open, slack, wsOf } from './state';
import type { ModuleDef } from '@/contracts/module';
import type { Unsubscribe } from '@/contracts/common';

export function startSlack(): Unsubscribe[] {
  provide('slack', {
    has: (id) => wsOf(id)?.stage === 'ready' && open(id),
    path: (id) => {
      const ws = wsOf(id);
      return ws ? `/client/${ws.key}` : '/';
    },
    dm: ({ companyId, actorId, text, at }) => {
      const ws = wsOf(companyId);
      if (ws?.stage !== 'ready' || !open(companyId) || !userOf(ws, actorId).active) return false;
      writeAlone(ws, actorId, text, at);
      return true;
    },
    post: reportTo
  });
  startActs();
  return [
    ...startPlans(),
    ...startSetup(),
    ...startTalk(),
    ...startDms(),
    ...startHandsRoom(),
    ...startBots(),
    ...startPlayer(),
    ...startHuddles()
  ];
}

export const slackTicks: ModuleDef['ticks'] = [
  {
    everyMs: MINUTE,
    run: (now) => {
      sync();
      if (!Object.keys(slack.get().byId).length) return;
      look();
      lookAround(now);
    }
  }
];
