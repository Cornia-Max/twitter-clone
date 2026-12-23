import { tryService } from '@/kernel/services';
import { hasHandler } from '../../handlers';
import { keyMeant } from '../keys';
import { orStop } from './types';
import type { Action } from './types';

const MOST = 1800;

/** An address of this world, asked once: whoever writes code for it has to know what really comes back. */
const callAddress: Action = {
  name: 'call-address',
  args: 'method="POST" url="https://…" key="hf_…Qx9d"',
  about:
    'calls an API or an endpoint once and shows its answer. key: a key they gave, in its short form, or the name of a variable of the project; left out: without a key. What is sent stands inside the tag instead of the slash at its end: <do action="call-address" method="POST" url="https://…">{"inputs":"Hello"}</do>. Use it before you write code for an address, so that you know the exact shape of its answer.',
  kind: 'look',
  icon: 'look',
  free: true,
  begin: ({ url = '' }) => `Asking ${hostOf(url)}`,
  async run({ method = '', url = '', key = '', body = '' }, { chatId, project, signal }) {
    const host = hostOf(url);
    if (!URL.canParse(url) || !hasHandler(host))
      return { ok: false, say: `Nothing answers at ${host}. Check the address with the person.` };
    const secret = key && (keyMeant(chatId, key)?.secret ?? project?.env[key]);
    if (key && !secret)
      return { ok: false, say: `They gave no key ${key}, and the project has no variable of that name.` };
    const answer = await orStop(
      tryService('net')!.fetch({
        url,
        method: (method || (body ? 'POST' : 'GET')).toUpperCase(),
        headers: {
          ...(body && { 'content-type': 'application/json' }),
          ...(secret && { authorization: `Bearer ${secret}` })
        },
        body,
        origin: 'function'
      }),
      signal
    );
    const type = answer.headers['content-type'] ?? 'no type';
    const text = answer.encoding === 'base64' ? '(not text)' : answer.body;
    return {
      ok: answer.status < 400,
      say: `${host} answered ${answer.status}, ${type}:\n${text.slice(0, MOST)}${text.length > MOST ? ' …' : ''}`,
      label: `${host} answered ${answer.status}`
    };
  }
};

const hostOf = (url: string): string => (URL.canParse(url) ? new URL(url).host : url.slice(0, 80));

export const addressActions = [callAddress];
