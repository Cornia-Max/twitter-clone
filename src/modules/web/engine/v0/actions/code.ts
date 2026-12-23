import { tryService } from '@/kernel/services';
import { web } from '../../state';
import { importPublic, ownRepos, readRepoUrl } from '../../../ui/vercel/engine/sources';
import { deployNow, linkRepo, saveToGitHub } from '../../../ui/vercel/engine/git';
import { siteUrl } from '../../probe';
import { openPage } from '../look';
import { orStop, stopped } from './types';
import { whyFailed } from './site';
import { currentAccount } from '@/world/accounts';
import { githubAsk } from '../../../ui/vercel/nav';
import type { HostingProject } from '@/contracts/web';
import type { Action } from './types';

export const projectNamed = (word = ''): HostingProject | undefined => {
  const wanted = word.trim().toLowerCase();
  const all = Object.values(web.get().projects);
  return (
    all.find(({ id, name }) => id === word || name === wanted) ??
    all.find(
      ({ defaultHost, domains }) =>
        defaultHost === wanted || domains.some(({ name }) => name === wanted || name === `www.${wanted}`)
    )
  );
};

const workOn: Action = {
  name: 'work-on',
  args: 'project="tidewell"',
  about:
    'says which of their projects this conversation is about. Needed once, before anything else, when there is no project yet and the request is about one of the projects listed. Not for a new site: just write its files.',
  kind: 'look',
  icon: 'code',
  free: true,
  begin: ({ project }) => `Opening the project ${project}`,
  run({ project }) {
    const found = projectNamed(project);
    return Promise.resolve(
      found
        ? {
            ok: true,
            say: `This is about ${found.name} now.`,
            label: `Project: ${found.name}`,
            movedTo: found.id
          }
        : {
            ok: false,
            say: `There is no project ${project}. There are: ${
              Object.values(web.get().projects)
                .map(({ name }) => name)
                .join(', ') || 'none'
            }.`
          }
    );
  }
};

const save: Action = {
  name: 'save-to-github',
  args: 'name="tidewell" visibility="private"',
  about:
    'puts the code of this project into a new GitHub repository of theirs, private unless they want it public. Only when they ask for it. From then on publishing commits there, and their own pushes are built.',
  kind: 'do',
  icon: 'code',
  begin: () => 'Putting the code on GitHub',
  button: () => 'Put the code on GitHub',
  async run({ name, visibility }, { project }) {
    if (!project) return { ok: false, say: 'There is no code yet.' };
    if (!currentAccount('github'))
      return {
        ok: false,
        say: 'They are not signed in to GitHub. They see a button that leads there.',
        label: 'No GitHub account yet',
        open: { url: githubAsk('vercel', `/new`, true), label: 'Continue with GitHub' }
      };
    const made = await saveToGitHub(project.id, {
      name: name?.trim() || undefined,
      open: visibility === 'public'
    });
    return 'error' in made
      ? { ok: false, say: made.error, label: made.error }
      : {
          ok: true,
          say: `The code is in https://github.com/${made.fullName}. Every push is built and published.`,
          label: `Code saved to ${made.fullName}`
        };
  }
};

const bring: Action = {
  name: 'import-repository',
  args: 'repository="owner/name"',
  about:
    'makes a project from a GitHub repository, builds and publishes it. Their own repositories keep building on every push.',
  kind: 'do',
  icon: 'code',
  free: true,
  begin: ({ repository }) => `Importing ${repository}`,
  button: ({ repository }) => `Import ${repository}`,
  async run({ repository = '' }, { signal, tell }) {
    const service = tryService('web')!;
    const mine = ownRepos().find(({ fullName, name }) => [fullName, name].includes(repository.trim()));
    const source = mine
      ? {
          volume: mine.volume,
          root: '/',
          name: mine.name,
          repo: { fullName: mine.fullName, branch: mine.branch }
        }
      : readRepoUrl(`github.com/${repository.replace(/^(https?:\/\/)?(www\.)?github\.com\//, '')}`)
        ? await importPublic(
            `https://github.com/${repository.replace(/^(https?:\/\/)?(www\.)?github\.com\//, '')}`
          )
        : null;
    if (!source)
      return {
        ok: false,
        say: `There is no repository ${repository}. Theirs: ${
          ownRepos()
            .map(({ fullName }) => fullName)
            .join(', ') || 'none'
        }.`
      };
    stopped(signal);
    const there =
      source.repo && Object.values(web.get().projects).find(({ volume }) => volume === source.volume);
    if (there)
      return {
        ok: true,
        say: `It is the project ${there.name} already.`,
        label: `Project: ${there.name}`,
        movedTo: there.id
      };
    const project = service.createProject({ name: source.name, volume: source.volume, root: source.root });
    if (source.repo) await linkRepo(project.id, source.repo.fullName);
    tell(`Building ${project.name}`);
    const built = await orStop(deployNow(project.id, 'Initial commit'), signal);
    if (built.status !== 'ready')
      return {
        ok: false,
        say: `Imported as the project ${project.name}, but the build failed:\n${whyFailed(built)}`,
        label: `Imported ${project.name}, its build fails`,
        movedTo: project.id
      };
    const now = web.get().projects[project.id];
    const seen = await openPage(now, siteUrl(now));
    return {
      ok: seen.ok,
      say: `Imported as the project ${project.name}, online at ${siteUrl(now)}. ${seen.text}`,
      label: `Imported ${project.name}`,
      changed: true,
      movedTo: project.id
    };
  }
};

export const codeActions = [workOn, bring, save];
