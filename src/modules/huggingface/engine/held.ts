import { layOver } from '@/mirror/layers';
import { heldUp } from '@/world/levers';
import { domainOf } from './me';
import type { MirrorApi } from '@/contracts/mirror';
import type { Hold } from '@/world/levers';

/* An organisation Hugging Face has locked: its page says so, and nothing of it can be downloaded. */

export const holdOn = (namespace: string): Hold | undefined => {
  const domain = domainOf(namespace);
  return domain ? heldUp('repo', `huggingface.co/${domain}`) : undefined;
};

const OWNER =
  /^https:\/\/(?:www\.)?(?:huggingface\.co|hf\.co)\/(?:api\/(?:models|datasets|spaces)\/|datasets\/|spaces\/)?([\w.-]+)\/[\w.-]+/;
const ownerIn = (id: string): string => id.split('/')[0];

const raw =
  (real: MirrorApi['raw']): MirrorApi['raw'] =>
  async (url, options) =>
    holdOn(OWNER.exec(url)?.[1] ?? '')
      ? {
          status: 403,
          contentType: 'application/json; charset=utf-8',
          body: '{"error":"Access to this resource is disabled."}'
        }
      : real(url, options);

export const startHeld = (): (() => void) =>
  layOver('huggingface-held', {
    raw,
    hfRepo: (real) => async (type, id) => (holdOn(ownerIn(id)) ? null : real(type, id)),
    hfReadme: (real) => async (type, id) => (holdOn(ownerIn(id)) ? null : real(type, id)),
    hfRows: (real) => async (id, limit) => (holdOn(ownerIn(id)) ? null : real(id, limit)),
    hfList: (real) => async (type, params) =>
      (await real(type, params)).filter(({ id }) => !holdOn(ownerIn(id)))
  });
