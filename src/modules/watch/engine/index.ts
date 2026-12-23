import { Megaphone } from 'lucide-react';
import { oneLine } from '@/brain/quote';
import { bus } from '@/kernel/bus';
import { clock, DAY, HOUR, MINUTE, SECOND } from '@/kernel/clock';
import { onTask, schedule } from '@/kernel/scheduler';
import { tryService } from '@/kernel/services';
import { openApp } from '@/os/api';
import { contributeBrief } from '@/world/brief';
import { offerDoors } from '@/world/console-sections';
import { headlines } from '@/world/headlines';
import { playerName } from '@/world/player';
import { grantPowers } from '@/world/powers';
import { startActs } from './act';
import { lookAround, outageLines, startOutages } from './outage';
import { companyAnnounced, companyChanged, visitOwn } from './pages';
import { publish, startReading } from './read';
import { calmDown, startWaves } from './wave';
import { editMatter, saidById, watch } from './state';
import { isOurs, nameOf, PLAYER } from './subjects';
import type {} from '@/contracts/events';
import type { ModuleDef } from '@/contracts/module';
import type { Id, Unsubscribe } from '@/contracts/common';

declare module '@/kernel/scheduler' {
  interface TaskMap {
    /** Somebody opens a site of the player after it was changed. */
    'watch.visit': { projectId: Id };
  }
}

const lookAt = (projectId: Id, delay: number): void =>
  void schedule('watch.visit', { projectId }, { in: delay, key: `watch.visit:${projectId}` });

function startListening(): Unsubscribe[] {
  return [
    bus.on('site.deployed', ({ project, deployment }) => {
      if (deployment.target === 'preview') return;
      lookAt(project.id, 25 * SECOND);
    }),
    onTask('watch.visit', async ({ projectId }) => {
      const project = tryService('web')?.project(projectId);
      const live = project?.deployments.find(({ id }) => id === project.productionId);
      if (project && live) await visitOwn(project, live);
    }),
    bus.on('site.changed', ({ host, change, page }) => {
      if (change) companyChanged(host, change);
      else if (page) void companyAnnounced(host, page).catch(() => undefined);
    }),
    bus.on('public.rewritten', ({ by, name, host, before, now: text, at }) =>
      publish({
        by,
        name,
        place: 'terms',
        where: host,
        url: `https://${host}`,
        at,
        text: text.slice(0, 3600) || '(no rules any more)',
        before: before.slice(0, 3600) || '(no written rules)'
      })
    ),
    bus.on('x.posted', (post) => {
      const social = tryService('social');
      const account = social?.account(post.authorId);
      const by = account?.companyId ?? PLAYER;
      if (post.replyToId && post.text.length < 25) return;
      publish({
        by,
        name: account?.name ?? nameOf(by),
        place: 'post',
        where: 'X',
        url: `https://x.com/${account?.handle ?? 'i'}/status/${post.id}`,
        at: post.createdAt,
        text: `${post.text}${post.article ? `\n${post.article.title}\n${post.article.body}` : ''}`.slice(
          0,
          3000
        )
      });
    }),
    bus.on('press.published', (article) => {
      const event = headlines.get().items.find(({ id }) => id === article.headlineId);
      const by = event?.actorId && isOurs(event.actorId) ? event.actorId : PLAYER;
      // Only an article that lets the player speak can hold a promise of theirs.
      if (
        !article.body.includes(playerName().split(' ').at(-1) ?? ' ') ||
        !/["“][^"”]{12,}["”]/.test(article.body)
      )
        return;
      publish({
        by,
        name: nameOf(by),
        place: 'press',
        where: article.outlet,
        url: article.url,
        at: article.publishedAt,
        text: article.body.slice(0, 3000)
      });
    }),
    bus.on('mail.sent', ({ to, cc = [], subject, text, at }) => {
      const readers = to.length + cc.length;
      if (readers < 3) return;
      publish({
        by: PLAYER,
        name: playerName(),
        place: 'mail',
        where: `a mail to ${readers} people`,
        url: '',
        at,
        text: `${subject}\n${text}`.slice(0, 3000)
      });
    })
  ];
}

/** Whoever talks to the player about it can call it settled, and nobody else can do that for them. */
const startPowers = (): Unsubscribe =>
  grantPowers('watch', (actor) => {
    const matter = watch
      .get()
      .matters.find(
        ({ status, by, voices }) =>
          status === 'open' &&
          isOurs(by) &&
          voices.some(({ actorId, settledAt, at }) => actorId === actor.id && !settledAt && at <= clock.now())
      );
    return matter
      ? [
          {
            id: 'let_it_rest',
            what: `Let the matter "${oneLine(matter.title)}" rest, because the answer, the correction or the money the player gave really satisfies them. Nobody has to.`,
            when: 'talk',
            weight: 0.3,
            run: (_, moment) => {
              const at = moment?.at ?? clock.now();
              editMatter(matter.id, (m) => {
                for (const voice of m.voices) if (voice.actorId === actor.id) voice.settledAt ??= at;
              });
              return `${actor.name} let the matter "${matter.title}" with ${nameOf(matter.by)} rest.`;
            }
          }
        ]
      : [];
  });

export function startWatch(): Unsubscribe[] {
  contributeBrief('watch', () => [
    ...outageLines(clock.now()),
    ...watch
      .get()
      .matters.filter(({ status, by, at }) => status === 'open' && isOurs(by) && clock.now() - at < 14 * DAY)
      .slice(0, 2)
      .map(({ name, title, saidIds }) => {
        const said = saidById(saidIds[0] ?? '');
        return `People publicly hold this against ${name}: ${title}${said ? ` (it had said "${said.words}")` : ''}.`;
      })
  ]);
  offerDoors('watch', (companyId) => [
    {
      id: 'in-public',
      label: 'In public',
      icon: Megaphone,
      group: 'Risk',
      open: () => openApp('inpublic', `/of/${encodeURIComponent(companyId)}`)
    }
  ]);
  // Sites that were online before anybody kept their words.
  const { pages } = watch.get();
  for (const project of tryService('web')?.projects() ?? [])
    if (
      project.productionId &&
      ![...project.domains.map(({ name }) => name), project.defaultHost].some((host) => pages[`${host}/`])
    )
      lookAt(project.id, 2 * MINUTE);
  return [
    startReading(),
    ...startWaves(),
    ...startActs(),
    ...startOutages(),
    ...startListening(),
    startPowers()
  ];
}

export const watchTicks: ModuleDef['ticks'] = [
  { everyMs: MINUTE, run: lookAround },
  { everyMs: 6 * HOUR, run: calmDown }
];
export const watchCatchUp = (_: number, to: number): void => lookAround(to);
