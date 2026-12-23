import { oneLine, quoted } from '@/brain/quote';
import { clock, DAY, HOUR } from '@/kernel/clock';
import { tryService } from '@/kernel/services';
import { addSource, payer } from '@/world/autopilot';
import { inHomeTime } from '@/world/brief';
import { companies } from '@/world/company';
import type { Unsubscribe } from '@/contracts/common';
import type { HostingProject, WebService } from '@/contracts/web';
import type { Act, Matter } from '@/world/autopilot';

/* The player's websites, for the deputy of their company: what is broken gets repaired, what runs out is kept. */

const when = (at: number): string =>
  inHomeTime(at, { month: 'short', day: 'numeric', hour: 'numeric', minute: '2-digit' });

/** The newest version the visitors do not see because it failed, or one they see that throws errors. */
function broken(web: WebService, project: HostingProject): Matter[] {
  const live = project.deployments.find(({ id }) => id === project.productionId);
  const newest = project.deployments.find(({ target }) => target !== 'preview');
  const failed = newest?.status === 'error' ? newest : undefined;
  const errors = web
    .runtimeLogs(project.id)
    .filter((l) => l.level === 'error' && clock.now() - l.at < 6 * HOUR && l.deploymentId === live?.id);
  if (!failed && errors.length < 3) return [];
  const before = project.deployments.find(
    (d) => d.status === 'ready' && d.target !== 'preview' && d.id !== live?.id && d.id !== newest?.id
  );
  const acts: Act[] = [];
  const again = failed ?? live;
  if (again)
    acts.push({
      id: 'again',
      area: 'website',
      what: 'builds and publishes the same version once more. Helps when the trouble was in passing',
      run: async (_, on) => {
        if (!on()) throw new Error('Called off.');
        const done = await web.deploy(project.id, `Again: ${again.message}`.slice(0, 80), {
          target: 'production',
          redeployOf: again.id
        });
        if (done.status === 'error') throw new Error(done.error ?? 'It failed again.');
        return { text: 'It is online again.' };
      }
    });
  if (!failed && before)
    acts.push({
      id: 'back',
      area: 'website',
      what: `goes back to the version of ${when(before.createdAt)} ("${oneLine(before.message)}"), which worked`,
      run: (_, on) => {
        if (!on()) throw new Error('Called off.');
        web.promote(project.id, before.id);
        return { text: 'Visitors see the earlier version again.' };
      }
    });
  if (!acts.length) return [];
  return [
    {
      id: `site:broken:${project.id}`,
      area: 'website',
      title: `${project.domains[0]?.name ?? project.defaultHost} has a problem`,
      at: failed?.createdAt ?? errors[0].at,
      stamp: failed ? `build:${failed.id}` : `errors:${live?.id}`,
      facts: `${oneLine(
        failed
          ? `The newest version of ${project.name} could not be built: ${failed.error ?? 'no reason given'}. ${live ? 'Visitors still see the one before.' : 'Visitors see nothing.'}`
          : `${project.name} threw ${errors.length} errors in the last six hours.`
      )}\n<log>\n${quoted((failed ? failed.log.slice(-8).map(({ line }) => line) : errors.slice(0, 5).map((l) => `${l.path} ${l.status ?? ''} ${l.message}`)).join('\n').slice(0, 1500))}\n</log>`,
      theirs: '',
      app: 'vercel',
      path: `/project/${project.id}`,
      acts
    }
  ];
}

const running = (web: WebService): Matter[] =>
  web
    .domains()
    .filter((d) => !d.autoRenew && d.expiresAt > clock.now() && d.expiresAt - clock.now() < 21 * DAY)
    .map((d): Matter => ({
      id: `site:domain:${d.id}`,
      area: 'website',
      title: `${d.name} runs out on ${when(d.expiresAt).split(',')[0]}`,
      at: clock.now(),
      dueAt: d.expiresAt,
      stamp: String(d.expiresAt),
      facts: oneLine(
        `The address ${d.name} runs out on ${when(d.expiresAt)} and is not renewed by itself. Without it the website and the mail there stop.`
      ),
      theirs: '',
      app: 'browser',
      path: `https://ap.www.namecheap.com/domains/domaincontrolpanel/${d.name}/domain`,
      acts: [
        {
          id: 'keep',
          area: 'website',
          // What a year of an ordinary name costs at most.
          cents: () => 2000,
          what: 'turns on that it renews itself every year, about $15 a year',
          run: (_, on) => {
            if (!on()) throw new Error('Called off.');
            const source = payer(2000)?.source;
            const result = web.updateDomain(d.id, { autoRenew: true }, source);
            if (!result.ok) throw new Error(result.message ?? 'The registrar did not take it.');
            return { cents: 0 };
          }
        }
      ]
    }));

/** What visitors read there: prices, delivery times, what is on offer. By version, so it is read once. */
const texts = new Map<string, string>();
function saysOf(web: WebService, { productionId, domains, defaultHost }: HostingProject): string {
  if (!productionId) return '';
  const known = texts.get(productionId);
  if (known !== undefined) return known;
  texts.set(productionId, '');
  void web
    .read(`https://${domains[0]?.name ?? defaultHost}/`)
    .then(
      (text) =>
        void texts.set(
          productionId,
          oneLine((text ?? '').split('Text of the front page:').at(-1)!).slice(0, 1900)
        )
    )
    // Not there yet, or behind a sign-in: the next look tries again.
    .catch(() => void texts.delete(productionId));
  return '';
}
/** In pieces, because one line of facts is short. */
const pieces = (text: string): string[] => text.match(/.{1,440}(?:\s|$)/g)?.map((part) => part.trim()) ?? [];

export const startAutopilotSites = (): Unsubscribe =>
  addSource({
    id: 'site',
    facts: ({ companyId }) => {
      const web = tryService('web');
      if (!web || !companies.get().items[companyId]) return [];
      return web
        .projects()
        .slice(0, 4)
        .flatMap((p, i) => {
          const live = p.deployments.find(({ id }) => id === p.productionId);
          const name = p.domains[0]?.name ?? p.defaultHost;
          // Only the first one: that is the shop window, the others are tools.
          const says = i ? '' : saysOf(web, p);
          return [
            `Website ${name}: ${live ? `online, last changed ${when(live.createdAt)}` : 'not online'}`,
            ...(says
              ? [
                  `What ${name} says, your own words to customers. You name these prices and times when somebody asks. They are for one piece and for everybody: for a larger order you may go lower, within your limits:`,
                  ...pieces(says).map((part) => `| ${part}`)
                ]
              : [])
          ];
        });
    },
    list: ({ companyId }) => {
      const web = tryService('web');
      if (!web || !companies.get().items[companyId]) return [];
      return [...web.projects().flatMap((p) => broken(web, p)), ...running(web)].slice(0, 4);
    }
  });
