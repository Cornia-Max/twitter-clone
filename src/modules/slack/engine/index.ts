import { startPageTalk } from './about-pages';
import { MINUTE } from '@/kernel/clock';
import { provide } from '@/kernel/services';
import { startActs } from './acts';
import { look, reportTo, startBots } from './bots';
import { startDms, writeAlone } from './dm';
import { startHandsRoom } from './hands';
import { startHuddles } from './huddle';
import { userOf } from './people';
import { startPlans } from './plan';
import { send, startPlayer } from './player';
import { dmWith, startSetup, sync } from './setup';
import { startHelping } from './helper';
import { lookAround, startTalk } from './talk';
import { editWs, open, pathOf, slack, wsOf } from './state';
import type { ModuleDef } from '@/contracts/module';
import type { Unsubscribe } from '@/contracts/common';

export function startSlack(): Unsubscribe[] {
  provide('slack', {
    has: (id) => wsOf(id)?.stage === 'ready' && open(id),
    path: (id, actorId) => {
      const ws = wsOf(id);
      if (!ws) return '/';
      return actorId && ws.stage === 'ready' && userOf(ws, actorId).active
        ? pathOf(dmWith(ws, actorId))
        : `/client/${ws.key}`;
    },
    write: ({ companyId, actorId, text }) => {
      const ws = wsOf(companyId);
      if (ws?.stage !== 'ready' || !open(companyId) || !userOf(ws, actorId).active) return false;
      // Whoever wrote from the console is in the middle of a talk and is not welcomed at the door.
      editWs(ws.id, (w) => void (w.entered = true));
      return !!send(dmWith(ws, actorId).id, { text });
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
    startPageTalk(),
    ...startPlans(),
    ...startSetup(),
    ...startTalk(),
    ...startDms(),
    ...startHandsRoom(),
    ...startBots(),
    ...startPlayer(),
    startHelping(),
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
