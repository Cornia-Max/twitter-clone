import { siteHost } from './resolve';
import type { Deployment, EnvTarget, HostingProject } from '@/contracts/web';

type Variables = Record<string, string>;
type Own = Pick<HostingProject, 'env' | 'envBy'>;

export const TARGETS: EnvTarget[] = ['production', 'preview', 'development'];

/** The player's own variables of one environment. */
export function envFor({ env, envBy }: Own, target: EnvTarget = 'production'): Variables {
  if (target === 'production') return { ...env };
  return Object.fromEntries(
    Object.entries({ ...env, ...envBy?.[target] }).filter(
      (entry): entry is [string, string] => entry[1] !== null
    )
  );
}

export interface Variable {
  key: string;
  value: string;
  targets: EnvTarget[];
}

/** One line per name and value, with the environments that share it. */
export function variablesOf(project: Own): Variable[] {
  const out: Variable[] = [];
  for (const target of TARGETS)
    for (const [key, value] of Object.entries(envFor(project, target))) {
      const known = out.find((line) => line.key === key && line.value === value);
      if (known) known.targets.push(target);
      else out.push({ key, value, targets: [target] });
    }
  return out;
}

/** The project's variables after one was set in some environments, or removed there. */
export function changedEnv(
  project: Own,
  { key, value, targets = TARGETS }: { key: string; value?: string; targets?: EnvTarget[] }
): Required<Own> {
  const [production, preview, development] = TARGETS.map((target) => {
    const all = envFor(project, target);
    if (!targets.includes(target)) return all;
    const { [key]: _, ...others } = all;
    return value === undefined ? others : { ...others, [key]: value };
  });
  const against = (own: Variables): Record<string, string | null> =>
    Object.fromEntries(
      Object.keys({ ...production, ...own })
        .filter((name) => production[name] !== own[name])
        .map((name) => [name, own[name] ?? null])
    );
  return { env: production, envBy: { preview: against(preview), development: against(development) } };
}

/** What the host itself tells every deployment. */
export const systemEnv = (project: HostingProject, deployment: Deployment): Variables => ({
  VERCEL_ENV: deployment.target ?? 'production',
  VERCEL_URL: deployment.host ?? project.defaultHost,
  VERCEL_PROJECT_PRODUCTION_URL: siteHost(project),
  ...(deployment.branch && { VERCEL_GIT_COMMIT_REF: deployment.branch }),
  ...(deployment.commit && {
    VERCEL_GIT_COMMIT_SHA: deployment.commit,
    VERCEL_GIT_COMMIT_MESSAGE: deployment.message
  })
});
