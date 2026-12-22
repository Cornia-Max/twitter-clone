import { BuildError } from './source';
import type { HostingConfig } from './output';

/** Seconds a function may run when nobody says otherwise, and the most each plan allows. */
export const DEFAULT_SECONDS = 300;
export const LONGEST = { hobby: 300, pro: 800 };

const matches = (glob: string, path: string): boolean =>
  new RegExp(
    `^${glob
      .replace(/[.+^${}()|[\]\\]/g, '\\$&')
      .replace(/\*\*\/|\*+/g, (stars) => (stars === '**/' ? '(.*/)?' : stars.length > 1 ? '.*' : '[^/]*'))}$`
  ).test(path);

/** The time limit the player gave a function, in its own code or in vercel.json. */
export function durationOf(
  path: string,
  source: string,
  config: HostingConfig,
  plan: keyof typeof LONGEST
): number | undefined {
  const file = path.replace(/^\//, '');
  const inCode =
    /export\s+const\s+maxDuration\s*=\s*(-?[\d.]+)/.exec(source) ??
    /export\s+const\s+config\b[^;]*?\bmaxDuration\s*:\s*(-?[\d.]+)/.exec(source);
  const seconds = inCode
    ? Number(inCode[1])
    : Object.entries(config.functions ?? {}).find(([glob]) => matches(glob.replace(/^\//, ''), file))?.[1]
        .maxDuration;
  if (seconds === undefined) return undefined;
  if (!Number.isInteger(seconds) || seconds < 1 || seconds > LONGEST[plan])
    throw new BuildError(`Invalid maxDuration for ${file}`, [
      `Error: Builder returned invalid maxDuration value for Serverless Function "${file}". Serverless Functions must have a maxDuration between 1 and ${LONGEST[plan]} for plan ${plan}. : https://vercel.com/docs/concepts/limits/overview#serverless-function-execution-timeout`
    ]);
  return seconds;
}
