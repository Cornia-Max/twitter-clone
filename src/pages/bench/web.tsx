import chrome from '@/modules/chrome/module';
import google from '@/modules/google/module';
import runtime from '@/modules/runtime/module';
import web from '@/modules/web/module';
import { trafficSlice } from '@/modules/web/engine';
import { importTemplate } from '@/modules/web/ui/vercel/engine/sources';
import { vercel } from '@/modules/web/ui/vercel/engine/state';
import { TEMPLATES, templateById } from '@/modules/web/ui/vercel/templates';
import { enterAs } from '@/modules/web/ui/shared/sign-in';
import { clock, HOUR, MINUTE } from '@/kernel/clock';
import { service } from '@/kernel/services';
import { fastForward } from '@/kernel/world';
import { Bench, devHandle } from '@/os/bench';
import { restrictAccount } from '@/world/accounts';
import { money } from '@/world/money';
import type { HostingProject } from '@/contracts/web';

const PERSON = { name: 'Alex Rivera', email: 'alex.rivera.sim@gmail.com' };
const SERVICES = ['vercel', 'namecheap', 'cloudflare', 'openrouter'];

const card = (): { cardId: string } => ({ cardId: Object.values(money.get().cards)[0].id });

async function project(templateId: string, name: string): Promise<HostingProject> {
  const template = templateById(templateId) ?? TEMPLATES[0];
  const source = await importTemplate(template, name);
  const made = service('web').createProject({ name, volume: source.volume, root: '/', framework: 'auto' });
  await service('web').deploy(made.id, 'Initial commit');
  return made;
}

/** Projects, deployments, a working domain and one that still needs records. */
async function hosting(): Promise<void> {
  const host = service('web');
  const [site] = await Promise.all([
    project('saas-landing', 'northwind-landing'),
    project('blog-starter', 'field-notes')
  ]);
  // The first visitors come once the running site has been looked at.
  for (let i = 0; i < 60 && !trafficSlice.get().byProject[site.id]?.facts; i++) {
    await fastForward(MINUTE);
    await new Promise((done) => setTimeout(done, 500));
  }
  const domain = await host.registerDomain('northwind-labs-sim.com', {
    registrar: 'Namecheap',
    years: 1,
    autoRenew: true,
    privacy: true,
    source: card()
  });
  for (const { id } of domain.dns) host.removeDns(domain.id, id);
  host.setDns(domain.id, { type: 'A', name: '@', value: '76.76.21.21', ttl: 1800 });
  host.addDomain(site.id, domain.name);
  host.addDomain(site.id, `www.${domain.name}`, domain.name);
  await fastForward(HOUR);
  host.sendVisitors(`https://${domain.name}/`, {
    source: 'news.ycombinator.com',
    visitors: 640,
    overMs: 5 * HOUR
  });
  host.sendVisitors(`https://${domain.name}/`, { source: 'google.com', visitors: 260, overMs: 6 * HOUR });
  await fastForward(5 * HOUR);
  await host.deploy(site.id, 'Shorter headline, new pricing', { target: 'production' });
  await fastForward(20 * MINUTE);
}

/**
 * ?seed=new somebody without accounts · ?seed=customer empty accounts · ?seed=hosting projects, domains and visitors.
 * World time is real time again after a reload, so what a seed has skipped is skipped once more.
 */
async function seed(): Promise<void> {
  Object.assign(devHandle, {
    card,
    project,
    vercel,
    suspend: (id: string) =>
      restrictAccount(id, { kind: 'suspended', reason: 'Two payments were reversed.', label: 'Vercel' })
  });
  const wanted = new URLSearchParams(location.search).get('seed') ?? 'hosting';
  const skipped = Number(localStorage.getItem('bench-web-skipped'));
  if (skipped) clock.advance(skipped);
  if (wanted === 'new' || localStorage.getItem('bench-web') === wanted) return;
  localStorage.setItem('bench-web', wanted);
  for (const id of SERVICES) await enterAs(id, PERSON, 'google');
  if (wanted === 'hosting') await hosting();
  localStorage.setItem('bench-web-skipped', String(clock.now() - Date.now()));
}

const Page = (): React.JSX.Element => <Bench modules={[runtime, web, google, chrome]} seed={seed} />;
export default Page;
