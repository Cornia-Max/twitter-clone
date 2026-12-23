import { mirror } from '@/mirror';
import { tryService } from '@/kernel/services';
import { NotebookDocument, keepDocument, openDocument } from './document';
import { newCell, parseNotebook, serializeNotebook } from './nbformat';
import type { NotebookFile } from './nbformat';
import type { HubRepo } from '@/contracts/hub';

/** "Use this model" > Google Colab on huggingface.co. The Hub writes such a notebook for every model: /owner/name.ipynb. */
const ADDRESS = /^https:\/\/huggingface\.co\/([\w.-]+\/[\w.-]+)\.ipynb$/;
const page = (id: string): string => `https://huggingface.co/${id}.ipynb`;

/** 'owner/name' from the address Colab was opened with. */
export function hubModelOf(path: string): string | null {
  const [, value] = /[#&]fileId=([^&]+)/.exec(path) ?? [];
  if (!value) return null;
  try {
    return ADDRESS.exec(decodeURIComponent(value))?.[1] ?? null;
  } catch {
    return null;
  }
}

export class HubError extends Error {}

/** What the Hub puts into the notebook of a model of this world. */
export function notebookFor(
  repo: Pick<HubRepo, 'id' | 'private' | 'pipeline' | 'tags' | 'files'>
): NotebookFile {
  const task = repo.pipeline ?? 'text-generation';
  const has = (name: string): boolean => repo.files.some(({ path }) => path === name);
  const chat = has('chat_template.jinja') || repo.tags.includes('conversational');
  const adapter = has('adapter_config.json');
  const login = repo.private
    ? [
        newCell('markdown', 'This repository is private. Log in with a token that may read it.'),
        newCell('code', 'from huggingface_hub import login\nlogin()')
      ]
    : [];
  const call =
    task !== 'text-generation'
      ? ''
      : chat
        ? '\nmessages = [\n    {"role": "user", "content": "Who are you?"},\n]\npipe(messages, max_new_tokens=60)'
        : '\nprint(pipe("Once upon a time", max_new_tokens=60)[0]["generated_text"])';
  return {
    cells: [
      newCell('code', `!pip install -U transformers${adapter ? ' peft' : ''}`),
      newCell('markdown', `## Local Inference on GPU\nModel page: https://huggingface.co/${repo.id}`),
      ...login,
      newCell(
        'code',
        `# Use a pipeline as a high-level helper\nfrom transformers import pipeline\n\npipe = pipeline("${task}", model="${repo.id}"${repo.tags.includes('custom_code') ? ', trust_remote_code=True' : ''})${call}`
      )
    ],
    metadata: {
      colab: { provenance: [] },
      kernelspec: { name: 'python3', display_name: 'Python 3' },
      language_info: { name: 'python' },
      accelerator: 'GPU'
    }
  };
}

export async function openFromHub(id: string): Promise<NotebookDocument> {
  const key = `hf:${id}`;
  const ready = openDocument(key);
  if (ready) return ready;
  const title = `${id.split('/')[1]}.ipynb`;
  const repo = await tryService('hub')?.repo(id, 'model');
  if (repo?.volume) {
    const file = notebookFor(repo);
    return keepDocument(new NotebookDocument(key, title, file, serializeNotebook(file), null));
  }
  const answer = await mirror.raw(page(id));
  if (!answer) throw new HubError('huggingface.co could not be reached. Check the connection and try again.');
  if (answer.status !== 200) throw new HubError(`There is no notebook for ${id} on huggingface.co.`);
  return keepDocument(new NotebookDocument(key, title, parseNotebook(answer.body), answer.body, null));
}
