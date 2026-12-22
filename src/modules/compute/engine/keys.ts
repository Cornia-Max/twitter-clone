import { newId } from '@/kernel/ids';
import { machineById, patchMachine } from './machines';
import { core } from './state';
import { simNow } from './sim';
import type { CloudProvider, SshKey } from '@/contracts/compute';
import type { Id } from '@/contracts/common';

const TYPES = [
  'ssh-ed25519',
  'ssh-rsa',
  'ecdsa-sha2-nistp256',
  'ecdsa-sha2-nistp384',
  'ecdsa-sha2-nistp521',
  'sk-ssh-ed25519@openssh.com'
];

/** The part of a key line that identifies it: type and body, without the comment. */
export const keyBody = (line: string): string => line.trim().split(/\s+/).slice(0, 2).join(' ');

/** A key copied from a narrow terminal comes in pieces: they belong on one line. */
export function wholeKey(text: string): string {
  const pieces = text.trim().split(/\s*[\r\n]+\s*/);
  if (pieces.length < 2 || !TYPES.includes(pieces[0].split(/\s+/)[0])) return text.trim();
  return [pieces.join(''), pieces.join(' ')].find((line) => !keyProblem(line)) ?? text.trim();
}

/** Null when the text is a usable public key, otherwise what is wrong with it. */
export function keyProblem(text: string): string | null {
  const line = text.trim();
  if (/PRIVATE KEY/.test(line))
    return 'This is a private key. Paste the contents of the .pub file and never share the private key.';
  if (/\b(SHA256|MD5):/.test(line))
    return 'This is the fingerprint of your key, not the key. Run cat ~/.ssh/id_ed25519.pub and paste the whole line it prints. It starts with ssh-ed25519.';
  if (/[\r\n]/.test(line)) return 'A public key is a single line.';
  const [type, body] = line.split(/\s+/);
  if (!TYPES.includes(type))
    return 'Invalid SSH public key. It has to start with ssh-ed25519, ssh-rsa or ecdsa-sha2-….';
  try {
    // The body repeats its type, length-prefixed; anything cut off while copying fails here.
    const bytes = Uint8Array.from(atob(body ?? ''), (c) => c.charCodeAt(0));
    const view = new DataView(bytes.buffer);
    const parts: number[] = [];
    let at = 0;
    while (at + 4 <= bytes.length) {
      const size = view.getUint32(at);
      if (at + 4 + size > bytes.length) return 'The public key is incomplete.';
      parts.push(size);
      at += 4 + size;
    }
    const inner = new TextDecoder().decode(bytes.subarray(4, 4 + (parts[0] ?? 0)));
    if (inner !== type || parts.length < 2 || at !== bytes.length) return 'The public key is incomplete.';
    return null;
  } catch {
    return 'Invalid SSH public key.';
  }
}

export const sshKeys = (provider: CloudProvider = 'runpod'): SshKey[] =>
  Object.values(core.get().sshKeys).filter((key) => key.provider === provider);

export function addSshKey(
  input: { name: string; publicKey: string },
  provider: CloudProvider = 'runpod'
): { ok: true; key: SshKey } | { ok: false; message: string } {
  const publicKey = wholeKey(input.publicKey);
  const problem = keyProblem(publicKey);
  if (problem) return { ok: false, message: problem };
  if (sshKeys(provider).some((key) => keyBody(key.publicKey) === keyBody(publicKey)))
    return { ok: false, message: 'This key is already saved.' };
  const key: SshKey = {
    id: newId('key'),
    provider,
    name: input.name.trim() || publicKey.split(/\s+/)[2] || 'SSH key',
    publicKey,
    createdAt: simNow()
  };
  core.set((s) => void (s.sshKeys[key.id] = key));
  return { ok: true, key };
}
/** All public keys the player ever saved anywhere, once each: what they put on their own servers. */
export const everyKey = (): string[] => [
  ...new Map(Object.values(core.get().sshKeys).map((key) => [keyBody(key.publicKey), key.publicKey])).values()
];

export const acceptsKey = (machineId: Id, publicKey: string): boolean =>
  !!machineById(machineId)?.authorizedKeys?.some((line) => keyBody(line) === keyBody(publicKey));
export const setAuthorizedKeys = (machineId: Id, publicKeys: string[]): void =>
  patchMachine(machineId, (m) => void (m.authorizedKeys = publicKeys.map((k) => k.trim()).filter(Boolean)));

/** Machines keep the keys they were deployed with. */
export const removeSshKey = (id: Id): void => core.set((s) => void delete s.sshKeys[id]);
