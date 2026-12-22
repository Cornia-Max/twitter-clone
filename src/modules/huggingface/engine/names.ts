import type { RepoType } from '@/contracts/hub';

/** Rules and wording of the real Hub. Every function returns null when all is well. */

const RESERVED = new Set(
  'about admin api blog brand chat collections datasets docs enterprise join learn login logout models new notifications organizations papers playground posts pricing privacy pro search settings spaces storage support tasks terms-of-service'.split(
    ' '
  )
);

/** Namespaces that belong to somebody on the real Hub, whether or not the mirror can be reached. */
const TAKEN = new Set(
  'anthropic apple black-forest-labs bigscience cohere deepseek-ai diffusers facebook gemma-team google google-bert huggingface huggingfaceh4 huggingfacefw huggingfacetb ibm-granite lmstudio-community meta-llama microsoft mistralai mlx-community moonshotai nvidia openai openai-community qwen stabilityai thebloke tiiuae unsloth xai-org zai-org'.split(
    ' '
  )
);

export function usernameProblem(name: string): string | null {
  if (!name) return 'Username is required';
  if (name.length < 2) return 'Username must be at least 2 characters long';
  if (name.length > 42) return 'Username must be at most 42 characters long';
  if (!/^[A-Za-z0-9-]+$/.test(name)) return 'Username may only contain letters, numbers and dashes (-)';
  if (/^-|-$|--/.test(name)) return 'Username cannot start or end with a dash, or have two dashes in a row';
  if (/^\d+$/.test(name)) return 'Username cannot be a number';
  if (/^[0-9a-f]{24}$/i.test(name)) return 'Username cannot look like an identifier';
  if (RESERVED.has(name.toLowerCase())) return 'This username is reserved';
  if (TAKEN.has(name.toLowerCase())) return 'Username is already taken';
  return null;
}

export function repoNameProblem(name: string): string | null {
  if (!name) return 'Name is required';
  if (name.length > 96) return 'Name must be at most 96 characters long';
  if (!/^[\w.-]+$/.test(name))
    return 'Name can only contain letters, numbers, dashes (-), underscores (_) and dots (.)';
  if (/^[-.]|[-.]$/.test(name)) return 'Name cannot start or end with "-" or "."';
  if (/--|\.\./.test(name)) return 'Name cannot contain "--" or ".."';
  if (/\.git$|\.ipynb$/.test(name)) return 'Name cannot end with ".git" or ".ipynb"';
  return null;
}

/** What huggingface_hub raises before it even sends a request. */
export function repoIdProblem(id: string): string | null {
  const parts = id.split('/');
  if (parts.length !== 2 || !parts[0] || !parts[1])
    return `Repo id must be in the form 'repo_name' or 'namespace/repo_name': '${id}'. Use \`repo_type\` argument if needed.`;
  const problem = repoNameProblem(parts[1]);
  return problem && `Repo id must use alphanumeric chars, '-', '_' or '.'. ${problem}: '${id}'.`;
}

export function filePathProblem(path: string): string | null {
  if (!path.trim()) return 'Name your file';
  if (path.startsWith('/') || path.endsWith('/') || /\/\/|(^|\/)\.\.?(\/|$)/.test(path))
    return 'Invalid path';
  if (/[\\:*?"<>|\n]/.test(path)) return 'Path contains characters that are not allowed';
  if (/^\.git(\/|$)/.test(path)) return 'Cannot write to the .git folder';
  if (path.length > 250) return 'Path is too long';
  return null;
}

/** 'What a Name!' -> 'What-a-Name', the way the forms correct themselves while typing. */
export const tidyName = (text: string): string =>
  text
    .normalize('NFKD')
    .replace(/\s+/g, '-')
    .replace(/[^\w.-]/g, '')
    .replace(/-{2,}/g, '-')
    .slice(0, 96);

export const nounOf = (type: RepoType): string =>
  ({ model: 'model', dataset: 'dataset', space: 'Space' })[type];
