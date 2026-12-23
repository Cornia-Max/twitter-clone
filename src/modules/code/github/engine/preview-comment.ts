import { bus } from '@/kernel/bus';
import { tryService } from '@/kernel/services';
import type { Unsubscribe } from '@/contracts/common';
import type {} from '@/contracts/events';
import type { Deployment, HostingProject } from '@/contracts/web';
import { patchThread, threads } from './state';
import { addEvent } from './threads';
import type { Person, Thread } from './types';

/* Under a pull request of a project that Vercel builds, Vercel's bot says where the preview of the branch opens. */

const BOT: Person = {
  login: 'vercel[bot]',
  avatarUrl: 'https://avatars.githubusercontent.com/in/8329?s=80&v=4',
  provenance: 'simulated'
};

const words = (project: HostingProject, { id, host }: Deployment): string =>
  `The latest updates on your projects.

| Name | Status | Preview |
| :--- | :----- | :------ |
| ${project.name} | Ready ([Inspect](https://vercel.com/project/${project.id}/${id})) | [Visit Preview](https://${host}) |`;

/** One comment for each project. The next push to the branch changes it, as the bot does. */
function say(thread: Thread, project: HostingProject, deployment: Deployment): void {
  const text = words(project, deployment);
  const before = thread.events.find(
    (e) => e.author.login === BOT.login && e.text?.includes(`/project/${project.id}/`)
  );
  if (before)
    patchThread(thread.id, (t) => {
      const event = t.events.find(({ id }) => id === before.id);
      if (event) event.text = text;
    });
  else addEvent(thread.id, { kind: 'comment', author: BOT, text });
}

const shows = ({ target, status, host }: Deployment): boolean =>
  target === 'preview' && status === 'ready' && !!host;

/** The branch was pushed, and built, before anybody opened the pull request. */
export function commentPreview(thread: Thread): void {
  for (const project of tryService('web')?.projects() ?? []) {
    const built = project.deployments.find((d) => d.commit === thread.pull?.sha && shows(d));
    if (built) say(thread, project, built);
  }
}

export const startPreviewComments = (): Unsubscribe =>
  bus.on('site.deployed', ({ project, deployment }) => {
    if (!deployment.commit || !shows(deployment)) return;
    for (const thread of Object.values(threads.get().byId))
      if (thread.state === 'open' && thread.pull?.sha === deployment.commit) say(thread, project, deployment);
  });
