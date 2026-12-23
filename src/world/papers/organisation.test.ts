import 'fake-indexeddb/auto';
import { beforeEach, expect, it, vi } from 'vitest';
import { vfs } from '@/kernel/vfs';
import { parseVfsUrl } from '@/ui/media-url';
import { companies } from '@/world/company';
import { clock } from '@/kernel/clock';
import { getActor, rememberActor } from '@/world/actors';
import { holdings } from '@/world/holdings';
import { player } from '@/world/player';
import { factsOf, signerOf } from './facts';
import { kindsFor } from './kinds';
import { dropCabinet, folderOf, makePaper, orderPaper } from './make';
import { abroadIn, isOrganisation, officeOf, organisationOf } from './organisation';
import { GAME, MARK } from './print';
import { checkFiles, wordsIn } from './read';
import { cabinet } from './state';
import type { Company } from '@/contracts/company';
import type { Actor } from '@/contracts/actors';
import type { Paper } from './state';

vi.mock('@/brain', async (real) => ({
  ...(await real<object>()),
  brainAvailable: () => true,
  brain: {
    json: async ({ task }: { task: string }) =>
      task === 'papers.issue'
        ? {
            issued: true,
            why: '',
            title: 'Audit report',
            department: 'Audits',
            blocks: [{ heading: null, text: 'All in order.', rows: null, table: null }],
            validMonths: null
          }
        : {
            question: null,
            title: 'A long paper',
            file: 'A long paper',
            reference: null,
            recipient: null,
            // Long enough for several pages.
            blocks: [
              { heading: 'Terms', text: 'We agree on this and that. '.repeat(700), rows: null, table: null }
            ],
            signed: true,
            countersigned: null
          }
  }
}));

const ORG = 'org:real-lab';
const own: Company = {
  id: 'co',
  name: 'Larkfield',
  legalName: 'Larkfield LLC',
  type: 'LLC',
  state: 'Delaware',
  status: 'active',
  sector: '',
  description: 'Trains language models',
  address: 'Kingston, Jamaica',
  filedAt: 1,
  fileNumber: '7654321',
  ein: '88-1234567',
  sharesAuthorized: 100,
  holders: [{ name: 'Alex Rivera', shares: 100, class: 'common' }]
};

beforeEach(() => {
  for (const slice of [companies, cabinet, holdings, player]) slice.reset();
  player.set((s) => {
    s.me = {
      firstName: 'Alex',
      lastName: 'Rivera',
      name: 'Alex Rivera',
      phone: '+1 876 555 0100',
      home: {
        city: 'Kingston',
        region: 'Kingston',
        country: 'Jamaica',
        countryCode: 'JM',
        timezone: 'America/Jamaica',
        lat: 18,
        lon: -76.8
      }
    } as never;
  });
  companies.set((s) => {
    s.items.co = structuredClone(own);
    s.currentId = 'co';
  });
  rememberActor({
    id: ORG,
    kind: 'org',
    name: 'Real Lab',
    real: true,
    simulatable: true,
    handles: {},
    website: 'https://reallab.com',
    reach: 0
  } as unknown as Actor);
  holdings.set((s) => {
    s.items[ORG] = {
      companyId: ORG,
      name: 'Real Lab',
      domain: 'reallab.com',
      share: 0,
      costCents: 0,
      since: Date.UTC(2026, 11, 1),
      control: true,
      seat: { title: 'Chief Executive Officer', since: Date.UTC(2026, 11, 1) }
    };
  });
});

const latin = (bytes: Uint8Array): string => Array.from(bytes, (b) => String.fromCharCode(b)).join('');
/** What is drawn on each page. */
async function pagesOf(paper: Pick<Paper, 'url'>): Promise<string[]> {
  const place = parseVfsUrl(paper.url)!;
  const file = latin((await vfs.read(place.volume, place.path))!);
  const count = Number(/\/Type \/Pages \/Count (\d+)/.exec(file)![1]);
  const pages = [...file.matchAll(/<< \/Length \d+ >>\nstream\n([\s\S]*?)\nendstream/g)].map(
    ([, page]) => page
  );
  expect(pages).toHaveLength(count);
  return pages;
}

it('names no empty line, and gives the form of the country it sits in', async () => {
  const child = (parent?: { companyId: string; name: string; share: number }) =>
    holdings.set((s) => {
      s.items['org:small'] = {
        companyId: 'org:small',
        name: 'Small',
        share: 0,
        costCents: 0,
        since: 1,
        control: true,
        ...(parent && { parent })
      };
    });
  holdings.set((s) => void (s.items[ORG].domain = 'reallab.com'));
  rememberActor({ ...getActor(ORG)!, location: 'Paris, France' });
  child({ companyId: ORG, name: 'Real Lab', share: 1 });
  expect(officeOf('org:small')).toBe('c/o Real Lab, Paris, France');
  expect(abroadIn(ORG)).toBe('France');
  const form = kindsFor(organisationOf(ORG)!).find(({ id }) => id === 'tax')!;
  expect(form.title(organisationOf(ORG)!)).toBe('Tax form W-8BEN-E');
  rememberActor({ ...getActor(ORG)!, location: 'Atlanta, Georgia' });
  expect(abroadIn(ORG)).toBeUndefined();
  child();
  const alone = organisationOf('org:small')!;
  for (const kind of kindsFor(alone)) {
    if (!kind.print) continue;
    const { blocks } = kind.print(alone, clock.now());
    for (const { rows } of blocks as { rows?: [string, string][] }[])
      if (kind.id !== 'formation') expect(rows?.filter(([, value]) => !value) ?? [], kind.id).toEqual([]);
  }
});

it('writes across every page of every paper of a real organisation that it is simulated', async () => {
  const company = organisationOf(ORG)!;
  expect(isOrganisation(company)).toBe(true);
  let pages = 0;
  for (const kind of kindsFor(company)) {
    const paper = await makePaper(ORG, { kind: kind.id, answers: [], mustWrite: true });
    for (const page of await pagesOf(paper)) {
      pages++;
      const marks = [...page.matchAll(new RegExp(`Tm \\(${MARK}\\) Tj`, 'g'))];
      expect(marks.length, kind.id).toBe(3);
      // Large, and the last thing drawn, so that nothing covers it.
      expect(page.trim().endsWith('ET Q'), kind.id).toBe(true);
      expect(page.split(GAME).length, kind.id).toBeGreaterThanOrEqual(3);
      expect(page, kind.id).not.toMatch(/ Do Q/);
    }
  }
  expect(pages).toBeGreaterThan(kindsFor(company).length);
});

it('marks what somebody else issues for it as well', async () => {
  const ordered = await orderPaper(
    ORG,
    { kind: 'other', title: 'Audit report', issuer: 'An auditor', brief: '', costCents: 0, waits: 0 },
    null
  );
  expect(ordered.ok).toBe(true);
});

it('uses numbers that cannot exist and nothing of the life of the player', () => {
  const company = organisationOf(ORG)!;
  expect(company.ein).toMatch(/^00-\d{7}$/);
  expect(company.fileNumber).toMatch(/^MW-GAME-[A-Z]{4}-\d\d$/);
  const all = factsOf(company)
    .map(({ label, value }) => `${label}: ${value}`)
    .join('\n');
  expect(all).not.toMatch(/Kingston|876|Larkfield|7654321|88-1234567/);
  expect(signerOf(company)).toEqual({ name: 'Alex Rivera', title: 'Chief Executive Officer' });
});

it('is a paper like any other for whoever receives it in this world', async () => {
  const paper = await makePaper(ORG, { kind: 'formation' });
  const file = {
    name: 'Formation papers.pdf',
    mime: 'application/pdf',
    sizeBytes: paper.sizeBytes,
    url: paper.url
  };
  const words = await wordsIn(file);
  expect(words).toMatch(/Real Lab/);
  expect(words).not.toMatch(/simulated|mirrorworld|game\b.*outside|not a document/i);
  expect(await checkFiles([file])).toMatch(/Real Lab is on file and active/);
});

it('leaves the papers of the own firm as they are', async () => {
  const paper = await makePaper('co', { kind: 'owners' });
  for (const page of await pagesOf(paper)) expect(page).not.toContain(MARK);
});

it('goes with the job', async () => {
  const paper = await makePaper(ORG, { kind: 'formation' });
  const kept = await makePaper('co', { kind: 'owners' });
  const place = parseVfsUrl(paper.url)!;
  expect(place.path).toContain(folderOf(organisationOf(ORG)!));
  holdings.reset();
  await dropCabinet({ id: ORG, name: 'Real Lab' });
  expect(Object.values(cabinet.get().items).map(({ id }) => id)).toEqual([kept.id]);
  expect(await vfs.stat(place.volume, place.path)).toBeFalsy();
});
