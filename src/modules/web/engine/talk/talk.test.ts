import { describe, expect, it } from 'vitest';
import { serveComments } from './serve';
import { BOX_SCRIPT } from './script';
import { editThread, siteTalk, threadAt, threadKey } from './state';
import { commentForm } from './visitors';
import type { HostingProject, SimRequest } from '@/contracts/web';
import type { PageMeasure } from '../shim';

const project = { id: 'p1', defaultHost: 'tidewell.vercel.app', domains: [] } as unknown as HostingProject;
const ask = async (what: string, body: object, origin: SimRequest['origin'] = 'site') =>
  JSON.parse(
    String(
      (
        await serveComments(project, {
          method: 'POST',
          url: `https://tidewell.vercel.app/_comments/${what}`,
          headers: {},
          body: JSON.stringify({
            path: '/updates',
            name: 'a',
            title: 'Trial',
            about: 'The trial is now 7 days.',
            ...body
          }),
          origin
        } as SimRequest)
      ).body
    )
  ) as { comments: { id: string; text: string; hidden?: boolean }[]; off: boolean; owner: boolean };

describe('comments of a site', () => {
  const key = threadKey('p1', '/updates', 'a');
  it('is a script that a browser can read', () => {
    expect(() => new Function(BOX_SCRIPT)).not.toThrow();
  });
  it('keeps what the owner writes, and what they hide from everybody else', async () => {
    await ask('thread', {});
    editThread(
      key,
      (t) => void t.comments.push({ id: 'c1', actorId: 'x', name: 'Mia', text: 'Why 7?', at: 1, smiles: {} })
    );
    const said = await ask('say', { text: 'Because of cost', to: 'c1' });
    expect(said.comments).toHaveLength(2);
    expect((await ask('moderate', { on: 'c1', change: 'hide' })).comments).toHaveLength(2);
    expect((await ask('thread', {}, 'visitor')).comments).toHaveLength(0);
    expect(threadAt(key)?.comments[0].hidden).toBe(true);
  });
  it('lets nobody but the owner change anything', async () => {
    const seen = await ask('moderate', { on: 'c1', change: 'show' }, 'visitor');
    expect(seen.owner).toBe(false);
    expect(threadAt(key)?.comments[0].hidden).toBe(true);
  });
  it('can be switched off and on again', async () => {
    await ask('moderate', { change: 'off' });
    expect(siteTalk.get().off.p1).toBe(true);
    expect((await ask('moderate', { change: 'on' })).off).toBe(false);
  });
});

const measured = (over: Partial<PageMeasure>): PageMeasure =>
  ({ forms: [], buttons: [], headings: [], text: '', ...over }) as PageMeasure;
describe('a comment form of the site itself', () => {
  const form = {
    action: '',
    method: 'POST',
    fields: [{ name: 'message', type: 'textarea', required: true }]
  };
  it('is told from a contact form', () => {
    expect(commentForm(measured({ forms: [form], buttons: ['Post comment'] }))).toBe(true);
    expect(commentForm(measured({ forms: [form], headings: ['Contact us'], buttons: ['Send'] }))).toBe(false);
    expect(commentForm(measured({ headings: ['Comments'] }))).toBe(false);
  });
});
